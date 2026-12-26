"""
A Glue job's page and a run's as data, read with GlueAnalyzer and turned into what the pages draw with the pure analysis
in glue/analysis/.

A job's (GET /api/glue/job?name=&since=&until=):

    verdict    one sentence on whether it works, and if not why, with its tone
    numbers    the strip: runs, failures, how long one takes, what they cost
    runs       every run in the window, newest first, with how it went
    causes     its failed runs grouped by why, with what that means and what to do
    findings   job_findings, worst first; `passing`, the checks it passed
    triggers   what starts it, in words, and whether it's switched on
    settings   Glue's own arguments with their values; the user's own by name, never a value

A run's (GET /api/glue/run?job=&run=): the same kind of verdict and findings, the tries it's one of, the last run that
worked before it with what changed since, and its Spark metrics. Its log is read on its own (GET /api/glue/run-log). A job's
page is kept for PAGE_KEPT seconds per window. Nothing here writes to AWS: every fix is a command to copy or a setting to
change.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from .._kit.errors import _why
from .._kit.fmt import _utcnow, parse_time
from ..glue.analysis import (
    CostPart, FailureCause, JobNumbers, Verdict, WorkerUse, error_text, failing_streak, job_overview, run_story,
    runs_cost, telling_lines, trigger_words, version_words, worker_use,
)
from ..glue.analysis.answers import serious_answer, why_answer
from ..glue.analyzer import LIST_DAYS, LONGEST_DAYS, PERMISSIONS
from ..glue.models import ON_DEMAND, GlueJob, GlueTrigger, JobFacts, LogLine, LogStream, MetricPoint, RunFacts, RunLog
from .glue_parts import PageRun, page_run
from .log_lines import WrittenLine, written_line
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "glue"
PAGE_KEPT = 60
_PART_WORDS = {"triggers": "What starts it", "runs": "Its runs", "metrics": "Its Spark metrics"}


@dataclass
class PageJob:
    """
    Which job the page is about, and how it's set up. `timeout` is the minutes it runs with, `has_timeout` whether that's
    its own rather than Glue's default.
    """

    name: str
    region: str
    kind: str
    version: str
    size: str
    description: str
    script: str
    python: str
    is_flex: bool
    timeout: int
    has_timeout: bool
    max_retries: int
    most_at_once: int
    role: str
    connections: list[str]
    security_configuration: str
    settings: dict[str, str]
    argument_names: list[str]
    created: datetime | None
    changed: datetime | None


@dataclass
class PageTrigger:
    """
    One thing that starts the job: `starts` in words ('every day at 02:15 UTC'), and whether it's switched on in words,
    with a tone.
    """

    name: str
    starts: str
    status: str
    tone: str
    workflow: str


@dataclass
class PageCause:
    """
    The runs that failed the same way: why, what it means and what to do, Glue's own words, how many, what they cost, and
    the newest one. `is_now` is whether none has worked since.
    """

    kind: str
    title: str
    means: str
    fix: str
    said: str
    line: int | None
    runs: int
    cost: float
    newest: PageRun
    is_now: bool


@dataclass
class JobPage:
    """
    The page (see the module's docstring). `is_cut` is True when it had more runs than were read. `answers` are why it
    fails and whether that's serious (glue/analysis/answers.py), none when its newest run worked.
    """

    job: PageJob
    since: datetime | None
    until: datetime | None
    read_at: datetime
    verdict: Verdict
    numbers: JobNumbers
    runs: list[PageRun]
    is_cut: bool
    causes: list[PageCause]
    findings: list[PageFinding]
    passing: list[str]
    triggers: list[PageTrigger]
    cost: list[CostPart]
    cost_note: str
    notes: list[str]
    answers: list[PageAnswer] = field(default_factory=list)


@dataclass
class RunPage:
    """
    A run's page: `said` is Glue's own error and `line` the script's line it names, `typical` how long the job's runs that
    work usually take, `before` the last that worked before it, `changes` what's different since.
    """

    job: PageJob
    run: PageRun
    read_at: datetime
    verdict: Verdict
    findings: list[PageFinding]
    said: str
    line: int | None
    typical: float | None
    attempts: list[PageRun]
    before: PageRun | None
    changes: list[str]
    points: list[MetricPoint]
    use: WorkerUse | None
    is_measured: bool
    timeout: int
    argument_names: list[str]
    notes: list[str]


@dataclass
class PageLine(WrittenLine):
    """
    One line of a log, and whether it's among those that say what went wrong.
    """

    is_telling: bool


@dataclass
class RunLogPage:
    """
    A run's log: the streams it has, the one read, its last lines, the script's line they name, or why there are none.
    """

    streams: list[LogStream]
    picked: str
    group: str
    lines: list[PageLine]
    script_line: int | None
    missing: str


def _page_job(job: GlueJob, region: str) -> PageJob:
    return PageJob(
        name=job.name, region=region, kind=job.kind_words, version=version_words(job), size=job.capacity.words,
        description=job.description, script=job.script, python=job.python, is_flex=job.capacity.is_flex,
        timeout=job.timeout_in_use, has_timeout=bool(job.timeout), max_retries=job.max_retries,
        most_at_once=job.most_at_once, role=job.role, connections=job.connections,
        security_configuration=job.security_configuration, settings=job.settings, argument_names=job.argument_names,
        created=job.created, changed=job.changed,
    )


def _page_trigger(trigger: GlueTrigger) -> PageTrigger:
    status, tone = ("On", "ok") if trigger.is_on else ("Off", "warn")
    if trigger.kind == ON_DEMAND:
        status, tone = "By hand", "idle"
    return PageTrigger(trigger.name, trigger_words(trigger), status, tone, trigger.workflow)


def _page_cause(cause: FailureCause, facts: JobFacts, prices: dict[str, float]) -> PageCause:
    failure, newest = cause.failure, cause.runs[0]
    return PageCause(
        kind=failure.kind, title=failure.title, means=failure.means, fix=failure.fix, said=cause.message,
        line=failure.line, runs=len(cause.runs), cost=runs_cost(facts, cause.runs, prices),
        newest=page_run(newest, facts.job.kind, prices),
        is_now=newest.id in {run.id for run in failing_streak(facts)},
    )


def _notes(errors: dict[str, str]) -> list[str]:
    return [f"{_PART_WORDS.get(section, section)} couldn't be read ({_why(code, PERMISSIONS[section])})."
            for section, code in errors.items()]


def _cost_note(job: GlueJob) -> str:
    """
    What the cost is worked out from, and what it leaves out.
    """
    scaling = " A run that adds and removes workers is counted at its most until it ends." if job.scales else ""
    return f"DPU-hours at us-east-1 list prices.{scaling} S3, data transfer and logs aren't in it."


def job_page(facts: JobFacts, prices: dict[str, float], read_at: datetime) -> JobPage:
    """
    The page of one job, from what was read about it.
    """
    overview = job_overview(facts, prices)
    return JobPage(
        job=_page_job(facts.job, facts.region), since=facts.since, until=facts.until, read_at=read_at,
        verdict=overview.verdict, numbers=overview.numbers,
        runs=[page_run(run, facts.job.kind, prices) for run in facts.runs], is_cut=facts.is_cut,
        causes=[_page_cause(cause, facts, prices) for cause in overview.causes],
        findings=page_findings(overview.findings), passing=overview.passing,
        triggers=[_page_trigger(trigger) for trigger in facts.triggers], cost=overview.cost,
        cost_note=_cost_note(facts.job), notes=_notes(facts.errors),
        answers=page_answers([why_answer(facts), serious_answer(facts, prices, read_at)]),
    )


def run_page(found: RunFacts, prices: dict[str, float], read_at: datetime) -> RunPage:
    """
    The page of one run, beside the job's other runs.
    """
    story, job, run = run_story(found, prices), found.facts.job, found.run
    return RunPage(
        job=_page_job(job, found.facts.region), run=page_run(run, job.kind, prices), read_at=read_at,
        verdict=story.verdict, findings=page_findings(story.findings), said=error_text(run.error),
        line=story.failure.line if story.failure else None, typical=story.typical,
        attempts=[page_run(each, job.kind, prices) for each in story.attempts],
        before=page_run(story.before, job.kind, prices) if story.before else None, changes=story.changes,
        points=found.points, use=worker_use(found.points), is_measured=job.is_set("--enable-metrics"),
        timeout=run.timeout or job.timeout_in_use, argument_names=[*run.settings, *run.argument_names],
        notes=_notes(found.errors),
    )


def _page_line(line: LogLine, *, is_telling: bool) -> PageLine:
    written = written_line(line.at, line.text)
    return PageLine(written.at, written.text, written.level, is_telling)


def log_page(log: RunLog) -> RunLogPage:
    """
    A run's log as the page draws it, the lines that say what went wrong marked.
    """
    telling = telling_lines(log.lines)
    marked = range(telling.start, telling.end + 1) if telling else range(0)
    lines = [_page_line(line, is_telling=place in marked) for place, line in enumerate(log.lines)]
    group = next((stream.group for stream in log.streams if stream.key == log.picked), "")
    return RunLogPage(log.streams, log.picked, group, lines, telling.script_line if telling else None, log.missing)


def _window(since: str, until: str) -> tuple[datetime, datetime]:
    """
    The window an address asks for. Raises ValueError for one that ends before it starts, or goes back further than Glue
    remembers.
    """
    now = _utcnow()
    ends = min(parse_time(until, now) or now, now) if until else now
    starts = parse_time(since, now) if since else ends - timedelta(days=LIST_DAYS)
    if starts is None or starts >= ends:
        raise ValueError("since= is a time before until=, such as 7d or 2026-12-01")
    return max(starts, now - timedelta(days=LONGEST_DAYS)), ends


class GluePages:
    """
    The jobs' pages, each kept for PAGE_KEPT seconds, and their runs'.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[str, str, str], tuple[float, JobPage]] = {}
        self._lock = threading.Lock()

    def job(self, name: str, *, since: str = "", until: str = "", refresh: bool = False) -> JobPage:
        """
        The page of the job `name` over a window ('7d', '2026-12-01'; the last 7 days unless given, 90 at most). Raises
        ValueError for a window it can't read, and _Hint when there's no such job.
        """
        starts, ends = _window(since, until)
        key = (name, since, until)
        with self._lock:
            read_before, page = self._kept.get(key, (0.0, None))
            if page is not None and not refresh and time.monotonic() - read_before < PAGE_KEPT:
                return page
            core: Any = self.runner.core(SERVICE)
            page = job_page(core.job(name, since=starts, until=ends), core.prices, _utcnow())
            self._kept[key] = (time.monotonic(), page)
            return page

    def run(self, job: str, run_id: str) -> RunPage:
        """
        The page of one run. Raises _Hint when there's no such job or run.
        """
        core: Any = self.runner.core(SERVICE)
        return run_page(core.run(job, run_id), core.prices, _utcnow())

    def run_log(self, job: str, run_id: str, stream: str) -> RunLogPage:
        """
        The last lines of one of a run's log streams.
        """
        return log_page(self.runner.core(SERVICE).run_log(job, run_id, stream))
