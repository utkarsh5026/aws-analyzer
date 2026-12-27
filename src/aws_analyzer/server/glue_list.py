"""
The region's Glue jobs for the web page (GET /api/glue/jobs), read in two steps as the ECS list is (ecs_list.py), so the
list shows at once and fills in:

    list  every job with its settings and the triggers that start it (jobs())
    runs  each job's runs over the last LIST_DAYS days (add_runs())

Each step answers the whole list as far as it's read, each line worked out by the same pure analysis the job's page draws
(job_overview), so a line and its page say the same. What's read is kept for LIST_KEPT seconds.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..glue.analysis import job_overview, problem_rank, starts_words, version_words
from ..glue.analyzer import LIST_DAYS, LONGEST_DAYS, PERMISSIONS
from ..glue.models import JobFacts, RegionJobs
from .list_windows import WindowReads, list_window
from .glue_parts import PageRun, page_run
from .page_parts import PageFinding, page_findings

STEPS = ("list", "runs")
LIST_KEPT = 120.0
RECENT_RUNS = 24
_PART_WORDS = {"triggers": "triggers", "runs": "runs"}


@dataclass
class ListedJob:
    """
    One job's line in the list. `status` / `tone` / `why` are its pill and the few words under it, `starts` what starts
    it ('' for nothing in Glue), `recent` its newest runs, oldest first. `cost` is what the window's runs cost, `monthly`
    that pace over a month (None until the runs are read). `rank` is its place in a "problems first" order (higher first).
    """

    name: str
    kind: str
    version: str
    size: str
    starts: str
    status: str
    tone: str
    why: str
    findings: list[PageFinding]
    runs: int
    failed: int
    typical_seconds: float | None
    recent: list[PageRun]
    cost: float
    failed_cost: float
    monthly: float | None
    rank: list[float]


@dataclass
class ListNote:
    """
    A note above the list (a part that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class JobListing:
    """
    The jobs in `region` as far as `steps` have read them, over how many `days`, the notes above them and when they were
    read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    jobs: list[ListedJob]
    notes: list[ListNote]
    read_at: datetime


def listed_job(facts: JobFacts, prices: dict[str, float]) -> ListedJob:
    """
    What the list says about one job.
    """
    overview, job = job_overview(facts, prices), facts.job
    status, numbers = overview.status, overview.numbers
    recent = [page_run(run, job.kind, prices) for run in reversed(facts.runs[:RECENT_RUNS])]
    return ListedJob(
        name=job.name, kind=job.kind_words, version=version_words(job), size=job.capacity.words,
        starts=starts_words(facts), status=status.label, tone=status.tone, why=status.why,
        findings=page_findings(overview.findings), runs=numbers.runs, failed=numbers.failed,
        typical_seconds=numbers.typical_seconds, recent=recent, cost=numbers.cost, failed_cost=numbers.failed_cost,
        monthly=numbers.monthly, rank=list(problem_rank(status, facts, prices)),
    )


def list_notes(found: RegionJobs) -> list[ListNote]:
    """
    A note above the list for each part that couldn't be read, with the permission it needs.
    """
    errors = dict(found.errors)
    for facts in found.jobs:
        errors.update(facts.errors)
    notes = []
    for section, code in errors.items():
        message = (f"Couldn't read the jobs' {_PART_WORDS.get(section, section)} in {found.region} "
                   f"({_why(code, PERMISSIONS[section])}), so the list says less about each job.")
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's jobs as far as they're read, the steps done and when.
    """

    found: RegionJobs
    steps: list[str]
    seconds_at: float
    read_at: datetime


class JobLister:
    """
    The job list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = LIST_DAYS,
             until: date | None = None) -> JobListing:
        """
        The region's jobs read up to `step` ('list' or 'runs'), the list made first when it wasn't; refresh=True reads
        them again. They're the runs of the last `days`, or of those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            if kept is None:
                found = core.jobs(days=days, until=until)
                kept = self._reads.keep(window, _Kept(found, ["list"], time.monotonic(), _utcnow()))
            if step == "runs" and step not in kept.steps:
                core.add_runs(kept.found.jobs)
                kept.steps.append(step)
            return JobListing(
                region=kept.found.region, steps=list(kept.steps), days=days, until=until,
                jobs=[listed_job(facts, core.prices) for facts in kept.found.jobs], notes=list_notes(kept.found),
                read_at=kept.read_at,
            )
