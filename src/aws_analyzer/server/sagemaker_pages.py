"""
SageMaker's tabs as data (GET /api/sagemaker_env/disk, envs, running, notebook, training, job, endpoints, pipelines,
run and access; web/src/ui/sagemaker/): each read only when its tab is opened and kept for a while, worked out by the
pure sagemaker_env/analysis/*_story.py and answered with its verdict, its numbers and what couldn't be read. The first
two are about the notebook this server runs in, the rest about the whole account in its region. This machine, the live
tab, is machine_pages.py's. Nothing is stopped or deleted: the page shows the commands.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Callable, Hashable

from .._kit.days import listed_window
from .._kit.fmt import _utcnow, parse_time
from ..sagemaker_env.analysis.answers import disk_answers, endpoint_answers, job_answers, stopping_answer, training_answer
from ..sagemaker_env.analysis.access_story import AccessLane, AccessTotals, access_story
from ..sagemaker_env.analysis.billing_story import BilledThing, BillingTotals, StoppedDisk, billing_story
from ..sagemaker_env.analysis.common import TabVerdict, _couldnt_read
from ..sagemaker_env.analysis.disk_story import BigFile, BiggerDisk, DiskTile, disk_story
from ..sagemaker_env.analysis.endpoint_story import EndpointLine, EndpointTotals, endpoint_story
from ..sagemaker_env.analysis.env_story import EnvFix, EnvPair, env_story
from ..sagemaker_env.analysis.pipeline_story import (
    PipelineLine, RunMark, RunStory, pipeline_line, pipelines_verdict, run_mark, run_story,
)
from ..sagemaker_env.analysis.settings import settings_rows
from ..sagemaker_env.analysis.training_story import (
    BrokeAt, HostStory, JobLine, JobPhase, TrainingTotals, job_line, job_story, problems_first, training_totals,
    training_verdict,
)
from ..sagemaker_env.helpers import _tilde, human_runtime
from ..sagemaker_env.models import TrainingJob
from .machine_pages import DISK_FILES, ClearablePart
from .page_parts import PageAnswer, page_answers
from .runner import ReportRunner

SERVICE = "sagemaker_env"
PAGE_KEPT = 120.0
DAYS_MOST = 90
RUNNING_DAYS = 7
JOB_LOG_LINES = 500
RUNS_SHOWN = 20


@dataclass
class DiskPage:
    """
    The Disk tab: the verdict, the disk it's on (None when it couldn't be read), what fills the folder measured, the
    caches safe to clear, the largest files and what a bigger disk costs.
    """

    verdict: TabVerdict
    answers: list[PageAnswer]
    path: str
    home: str
    label: str
    note: str
    total: int | None
    used: int | None
    free: int | None
    is_elastic: bool
    measured: int
    files_counted: int
    truncated: bool
    tiles: list[DiskTile]
    clearable: list[ClearablePart]
    clearable_size: int
    largest: list[BigFile]
    stale: int
    stale_size: int
    stale_here_month: float
    stale_s3_month: float
    bigger: BiggerDisk | None
    read_at: datetime


@dataclass
class EnvsPage:
    """
    The Environments tab: each kernel beside what it starts, on the disk that's kept or the one that's reset, and the
    fixes.
    """

    verdict: TabVerdict
    python: str
    executable: str
    environments: int
    kernels: int
    lost: int
    broken: int
    tools: list[str]
    folder: str
    folder_kept: bool | None
    pairs: list[EnvPair]
    fixes: list[EnvFix]
    kept_disk: str
    reset_disk: str
    reset_when: str
    notes: list[str]
    read_at: datetime


@dataclass
class RunningPage:
    """
    The Running now tab: everything billing by the hour, the stopped notebooks' disks and the totals; `days` is the
    window the endpoints' requests were counted over.
    """

    verdict: TabVerdict
    answers: list[PageAnswer]
    region: str
    days: int
    running: list[BilledThing]
    stopped: list[StoppedDisk]
    totals: BillingTotals | None
    notes: list[str]
    read_at: datetime


@dataclass
class NotebookPage:
    """
    One notebook's settings, (label, value), read when it's picked in Running now.
    """

    name: str
    settings: list[tuple[str, str]]
    notes: list[str]


@dataclass
class TrainingPage:
    """
    The Training jobs tab: the window's jobs, problems first, and the totals.
    """

    verdict: TabVerdict
    answers: list[PageAnswer]
    region: str
    since: datetime | None
    until: datetime
    jobs: list[JobLine]
    totals: TrainingTotals
    cut_short: bool
    limit: int
    notes: list[str]
    read_at: datetime


@dataclass
class JobPage:
    """
    One training job whole: what happened, what it went through, its log and what to change, and how it was set up
    (`facts`, `inputs` as (channel, path), `outputs` as (what, path)).
    """

    name: str
    verdict: TabVerdict
    answers: list[PageAnswer]
    job: JobLine
    phases: list[JobPhase]
    broke: BrokeAt | None
    steps: list[str]
    steps_note: str
    hosts: list[HostStory]
    facts: list[tuple[str, str]]
    inputs: list[tuple[str, str]]
    outputs: list[tuple[str, str]]
    hyperparameters: list[tuple[str, str]]
    failure: str
    notes: list[str]
    read_at: datetime


@dataclass
class EndpointsPage:
    """
    The Endpoints tab: each endpoint with its requests a day over the last `days` days, and the totals.
    """

    verdict: TabVerdict
    answers: list[PageAnswer]
    region: str
    days: int
    until: date | None
    endpoints: list[EndpointLine]
    totals: EndpointTotals | None
    notes: list[str]
    read_at: datetime


@dataclass
class PipelinesPage:
    """
    The Pipelines tab: each pipeline with its latest runs, the failing ones first.
    """

    verdict: TabVerdict
    region: str
    pipelines: list[PipelineLine]
    notes: list[str]
    read_at: datetime


@dataclass
class RunPage:
    """
    One run of a pipeline, drawn, beside the pipeline's other recent runs.
    """

    pipeline: str
    run: RunStory
    runs: list[RunMark]
    notes: list[str]
    read_at: datetime


@dataclass
class AccessPage:
    """
    The Who got in tab: a lane per person over the window, from `since` to `until`.
    """

    verdict: TabVerdict
    region: str
    since: datetime
    until: datetime
    asked_days: int
    last_day: date | None
    lanes: list[AccessLane]
    totals: AccessTotals | None
    cut_short: bool
    limit: int
    lookup_who: str
    lookup: str
    notes: list[str]
    read_at: datetime


def _notes(errors: dict[str, str]) -> list[str]:
    """
    What couldn't be read, in a sentence with the permission each part takes; nothing when everything was.
    """
    return [_couldnt_read(errors)] if errors else []


def _days(days: int) -> int:
    if not 1 <= days <= DAYS_MOST:
        raise ValueError(f"days= has to be between 1 and {DAYS_MOST}.")
    return days


@dataclass
class _Kept:
    """
    One page kept: its lock, so it's read once at a time while others are read beside it, and when it was read.
    """

    lock: threading.Lock = field(default_factory=threading.Lock)
    at: float = 0.0
    page: Any = None

    def is_fresh(self) -> bool:
        return self.page is not None and time.monotonic() - self.at < PAGE_KEPT


class KeptPages:
    """
    Pages kept for PAGE_KEPT seconds, by what was asked for.
    """

    def __init__(self) -> None:
        self._kept: dict[Hashable, _Kept] = {}
        self._lock = threading.Lock()

    def _slot(self, key: Hashable) -> _Kept:
        with self._lock:
            old = [each for each, kept in self._kept.items() if kept.page is not None and not kept.is_fresh()]
            for each in old:
                if each != key:
                    del self._kept[each]
            return self._kept.setdefault(key, _Kept())

    def read(self, key: Hashable, refresh: bool, make: Callable[[], Any]) -> Any:
        """
        The page kept under `key`, made again when it's old or `refresh` is set.
        """
        slot = self._slot(key)
        with slot.lock:
            if refresh or not slot.is_fresh():
                slot.page = make()
                slot.at = time.monotonic()
            return slot.page


def _setup_facts(job: TrainingJob) -> list[tuple[str, str]]:
    """
    How a job was set up, (label, value), without what it doesn't say.
    """
    facts = [
        ("Ran on", job.instance_label),
        ("Capacity", "spot" if job.spot else "on demand"),
        ("Disk", f"{job.volume_gb} GB" if job.volume_gb else ""),
        ("Time limit", human_runtime(job.max_runtime) if job.max_runtime else ""),
        ("Reads its data as", job.input_mode),
        ("Image", job.image.rsplit("/", 1)[-1] or job.algorithm),
        ("Tuning job", job.tuning_job),
        ("ARN", job.arn),
    ]
    return [(label, value) for label, value in facts if value]


def _job_outputs(job: TrainingJob) -> list[tuple[str, str]]:
    outputs = [("Model", job.model_artifact if job.status == "Completed" else ""), ("Output folder", job.output),
               ("Checkpoints", job.checkpoints)]
    return [(label, path) for label, path in outputs if path]


class SageMakerPages:
    """
    The tabs' reads, on the service's analyzer (ReportRunner.core), each kept for PAGE_KEPT seconds.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages = KeptPages()

    @property
    def core(self) -> Any:
        return self.runner.core(SERVICE)

    def disk(self, *, path: str = "", refresh: bool = False) -> DiskPage:
        """
        What fills the disk, or the folder named.
        """
        return self._pages.read(("disk", path), refresh, lambda: self._read_disk(path))

    def _read_disk(self, path: str) -> DiskPage:
        core = self.core
        report = core.disk(path or None, limit=DISK_FILES)
        story = disk_story(report, core.environment(), core.prices)
        volume = report.volume
        return DiskPage(
            verdict=story.verdict, answers=page_answers(disk_answers(report, story)), path=report.path,
            home=core._shown(core.home()),
            label=volume.label if volume else "", note=volume.note if volume else "",
            total=volume.total if volume else None, used=volume.used if volume else None,
            free=volume.free if volume else None, is_elastic=bool(volume and volume.elastic),
            measured=report.total.size, files_counted=report.total.files, truncated=report.truncated, tiles=story.tiles,
            clearable=[ClearablePart(item.what, item.size, item.why, item.command) for item in report.clearable],
            clearable_size=story.clearable, largest=story.files, stale=story.stale, stale_size=story.stale_size,
            stale_here_month=story.stale_here_month, stale_s3_month=story.stale_s3_month, bigger=story.bigger,
            read_at=_utcnow())

    def envs(self, *, refresh: bool = False) -> EnvsPage:
        """
        The Python environments and Jupyter kernels on this machine.
        """
        return self._pages.read("envs", refresh, self._read_envs)

    def _read_envs(self) -> EnvsPage:
        core = self.core
        report, home = core.environments(), core._user_home()
        story = env_story(report, home, core.environment().name)
        return EnvsPage(
            verdict=story.verdict, python=report.python, executable=report.executable, environments=len(report.envs),
            kernels=len(report.kernels), lost=story.lost, broken=story.broken, tools=list(report.tools),
            folder=_tilde(report.folder, home), folder_kept=report.folder_kept, pairs=story.pairs, fixes=story.fixes,
            kept_disk=story.kept_disk, reset_disk=story.reset_disk, reset_when=story.reset_when,
            notes=[f"The {part} couldn't be read ({why})." for part, why in report.errors.items()], read_at=_utcnow())

    def running(self, *, refresh: bool = False) -> RunningPage:
        """
        Everything SageMaker bills by the hour in the region.
        """
        return self._pages.read("running", refresh, self._read_running)

    def _read_running(self) -> RunningPage:
        core = self.core
        report = core.running(days=RUNNING_DAYS)
        story = billing_story(report, core.prices)
        return RunningPage(verdict=story.verdict, answers=page_answers([stopping_answer(story)]),
                           region=report.region, days=report.days, running=story.running,
                           stopped=story.stopped, totals=story.totals, notes=_notes(report.errors), read_at=_utcnow())

    def notebook(self, name: str) -> NotebookPage:
        """
        A notebook's settings, by its name or ARN.
        """
        return self._pages.read(("notebook", name), False, lambda: self._read_notebook(name))

    def _read_notebook(self, name: str) -> NotebookPage:
        report = self.core.instance(name, machine=False)
        rows = [(label, value) for label, value in settings_rows(report) if label != "Signed in as"]
        errors = {part: why for part, why in report.errors.items() if part != "identity"}
        return NotebookPage(name, rows, _notes({**errors, **(report.notebook.errors if report.notebook else {})}))

    def training(self, *, since: str = "7d", until: str = "", refresh: bool = False) -> TrainingPage:
        """
        The training jobs made since `since` (and before `until`).
        """
        start = parse_time(since)
        if start is None or start >= _utcnow():
            raise ValueError("since= has to be in the past, like '7d' or '2024-05-01'.")
        end = parse_time(until) if until else None
        if end is not None and end <= start:
            raise ValueError("until= has to be after since=.")
        return self._pages.read(("training", since, until), refresh, lambda: self._read_training(since, until))

    def _read_training(self, since: str, until: str) -> TrainingPage:
        core, now = self.core, _utcnow()
        report = core.training_jobs(since=since, until=until or None)
        lines = problems_first([job_line(job, None, core.prices, now) for job in report.jobs])
        return TrainingPage(
            verdict=training_verdict(report, now), answers=page_answers([training_answer(lines)]),
            region=report.region, since=report.since, until=report.until or now, jobs=lines,
            totals=training_totals(lines), cut_short=report.cut_short, limit=report.limit, notes=_notes(report.errors),
            read_at=now)

    def job(self, name: str, *, refresh: bool = False) -> JobPage:
        """
        One training job with its log.
        """
        return self._pages.read(("job", name), refresh, lambda: self._read_job(name))

    def _read_job(self, name: str) -> JobPage:
        core = self.core
        detail = core.training_job(name, lines=JOB_LOG_LINES)
        story, job = job_story(detail, core.prices), detail.job
        return JobPage(
            name=job.name, verdict=story.verdict, answers=page_answers(job_answers(job, story)),
            job=story.line, phases=story.phases, broke=story.broke,
            steps=story.steps, steps_note=story.steps_note, hosts=story.hosts, facts=_setup_facts(job),
            inputs=list(job.inputs), outputs=_job_outputs(job), hyperparameters=sorted(job.hyperparameters.items()),
            failure=job.failure, notes=_notes(detail.errors), read_at=_utcnow())

    def endpoints(self, *, days: int = 30, until: date | None = None, refresh: bool = False) -> EndpointsPage:
        """
        Every endpoint with its requests over the last `days` days, or those up to the day `until`.
        """
        _days(days)
        return self._pages.read(("endpoints", days, until), refresh, lambda: self._read_endpoints(days, until))

    def _read_endpoints(self, days: int, until: date | None) -> EndpointsPage:
        core = self.core
        report = core.endpoints(days=days, until=until)
        story = endpoint_story(report, core.prices)
        return EndpointsPage(verdict=story.verdict, answers=page_answers(endpoint_answers(story, days, until)),
                             region=report.region, days=days, until=until, endpoints=story.endpoints,
                             totals=story.totals, notes=_notes(report.errors), read_at=_utcnow())

    def pipelines(self, *, refresh: bool = False) -> PipelinesPage:
        """
        The region's pipelines with their latest runs.
        """
        return self._pages.read("pipelines", refresh, self._read_pipelines)

    def _read_pipelines(self) -> PipelinesPage:
        report = self.core.pipelines(runs=RUNS_SHOWN)
        lines = sorted((pipeline_line(each) for each in report.pipelines), key=lambda line: line.tone != "bad")
        return PipelinesPage(verdict=pipelines_verdict(report, lines), region=report.region, pipelines=lines,
                             notes=_notes(report.errors), read_at=_utcnow())

    def run(self, pipeline: str, run: str = "", *, refresh: bool = False) -> RunPage:
        """
        One run of a pipeline, its newest when `run` is ''.
        """
        return self._pages.read(("run", pipeline, run), refresh, lambda: self._read_run(pipeline, run))

    def _read_run(self, pipeline: str, run: str) -> RunPage:
        picked = int(run) if run.isdecimal() else run or None
        found = self.core.pipeline_run(pipeline, picked)
        return RunPage(pipeline=pipeline, run=run_story(found), notes=_notes(found.errors), read_at=_utcnow(),
                       runs=[run_mark(each) for each in found.runs])

    def access(self, *, days: int = 30, until: date | None = None, refresh: bool = False) -> AccessPage:
        """
        Who opened, started and stopped the region's notebooks in the last `days` days, or those up to the day `until`.
        """
        _days(days)
        return self._pages.read(("access", days, until), refresh, lambda: self._read_access(days, until))

    def _read_access(self, days: int, until: date | None) -> AccessPage:
        report, now = self.core.access(days=days, until=until), _utcnow()
        start, end = listed_window(report.days, until, now)
        story = access_story(report, now)
        return AccessPage(
            verdict=story.verdict, region=report.region, since=start, until=end or now,
            asked_days=report.asked_days, last_day=until, lanes=story.lanes, totals=story.totals, cut_short=report.cut_short,
            limit=report.limit, lookup_who=story.lookup_who, lookup=story.lookup, notes=_notes(report.errors),
            read_at=now)
