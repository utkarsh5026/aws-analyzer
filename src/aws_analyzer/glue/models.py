"""
What GlueAnalyzer hands back: jobs, the triggers that start them, their runs, a run's Spark metrics and its log lines.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .helpers import KIND_WORDS, PYTHON_SHELL, RAY, STREAMING, version_number

STARTING, RUNNING, STOPPING, STOPPED = "STARTING", "RUNNING", "STOPPING", "STOPPED"
SUCCEEDED, FAILED, TIMED_OUT, ERROR = "SUCCEEDED", "FAILED", "TIMEOUT", "ERROR"
WAITING, EXPIRED = "WAITING", "EXPIRED"
FAILED_STATES = (FAILED, TIMED_OUT, ERROR, EXPIRED)
GOING_STATES = (STARTING, RUNNING, STOPPING, WAITING)
SCHEDULED, CONDITIONAL, ON_DEMAND, EVENT = "SCHEDULED", "CONDITIONAL", "ON_DEMAND", "EVENT"
FLEX = "FLEX"
_V6 = 6.0
_V5 = 5.0
_OLD_TIMEOUT, _NEW_TIMEOUT = 2880, 480


@dataclass
class Capacity:
    """
    What a job, or one run of it, runs on: its Glue version, `workers` of `worker_type`, or `max_capacity` DPUs for a job
    without workers, and its execution class ('STANDARD' or 'FLEX').
    """

    version: str = ""
    worker_type: str = ""
    workers: int | None = None
    max_capacity: float | None = None
    execution_class: str = "STANDARD"

    @property
    def is_flex(self) -> bool:
        return self.execution_class == FLEX

    @property
    def is_v6(self) -> bool:
        return (version_number(self.version) or 0) >= _V6

    @property
    def words(self) -> str:
        """
        '10 × G.2X', or '0.0625 DPU' for a job without workers.
        """
        if self.workers and self.worker_type:
            return f"{self.workers} × {self.worker_type}"
        return f"{self.max_capacity:g} DPU" if self.max_capacity else ""


@dataclass
class GlueTrigger:
    """
    One trigger: what starts it (a schedule, other jobs ending, an event, or a person), whether it's switched on, the
    jobs it starts and the jobs and crawlers it waits for.
    """

    name: str
    kind: str
    state: str
    schedule: str = ""
    workflow: str = ""
    jobs: list[str] = field(default_factory=list)
    waits_for: list[str] = field(default_factory=list)

    @property
    def is_on(self) -> bool:
        """
        Whether it can start its jobs by itself (an on-demand trigger is never switched on).
        """
        return self.state in ("ACTIVATED", "ACTIVATING")

    @property
    def is_off(self) -> bool:
        return self.kind != ON_DEMAND and self.state in ("CREATED", "DEACTIVATED", "DEACTIVATING")


@dataclass
class GlueJob:
    """
    One job as it's set up now. `settings` are Glue's own arguments with their values; the user's own are in
    `argument_names`, by name only. `timeout` is in minutes (None when it isn't set).
    """

    name: str
    kind: str
    script: str = ""
    python: str = ""
    capacity: Capacity = field(default_factory=Capacity)
    timeout: int | None = None
    max_retries: int = 0
    most_at_once: int = 1
    role: str = ""
    connections: list[str] = field(default_factory=list)
    settings: dict[str, str] = field(default_factory=dict)
    argument_names: list[str] = field(default_factory=list)
    security_configuration: str = ""
    description: str = ""
    created: datetime | None = None
    changed: datetime | None = None

    @property
    def is_streaming(self) -> bool:
        return self.kind == STREAMING

    @property
    def is_spark(self) -> bool:
        return self.kind not in (PYTHON_SHELL, RAY)

    @property
    def kind_words(self) -> str:
        return KIND_WORDS.get(self.kind, self.kind)

    def is_set(self, argument: str) -> bool:
        """
        Whether one of Glue's on/off arguments is on: present, and not 'false'.
        """
        return self.settings.get(argument, "false").strip().lower() != "false"

    @property
    def scales(self) -> bool:
        return self.is_set("--enable-auto-scaling") or "--scaling-profile" in self.settings

    @property
    def timeout_in_use(self) -> int:
        """
        The timeout it runs with, in minutes: its own, else Glue's (8 hours from version 5.0, 48 hours before it).
        """
        if self.timeout:
            return self.timeout
        return _NEW_TIMEOUT if (version_number(self.capacity.version) or 0) >= _V5 else _OLD_TIMEOUT


@dataclass
class GlueRun:
    """
    One run of a job. `seconds` is what it's billed for (0 before it starts); `attempt` counts Glue's own retries, and
    `previous` is the run it retried. `settings` / `argument_names` are the arguments given for this run alone.
    """

    id: str
    job: str
    state: str
    started: datetime | None = None
    ended: datetime | None = None
    seconds: float = 0.0
    dpu_seconds: float | None = None
    capacity: Capacity = field(default_factory=Capacity)
    attempt: int = 0
    previous: str = ""
    trigger: str = ""
    error: str = ""
    detail: str = ""
    timeout: int | None = None
    log_group: str = ""
    settings: dict[str, str] = field(default_factory=dict)
    argument_names: list[str] = field(default_factory=list)

    @property
    def is_failed(self) -> bool:
        return self.state in FAILED_STATES

    @property
    def is_going(self) -> bool:
        return self.state in GOING_STATES

    @property
    def is_good(self) -> bool:
        return self.state == SUCCEEDED

    @property
    def moment(self) -> float:
        """
        When it started, for putting runs in order.
        """
        return self.started.timestamp() if self.started else 0.0


@dataclass
class MetricPoint:
    """
    A run's Spark metrics at one moment: the heap in use as a share of what there is (0 to 1), the workers running and
    the most the work could have used.
    """

    at: datetime
    driver_heap: float | None = None
    executor_heap: float | None = None
    cpu: float | None = None
    executors: float | None = None
    needed: float | None = None


@dataclass
class JobFacts:
    """
    A job with the triggers that start it and its runs since `since`, newest first. `is_cut` is True when it had more
    runs than were read. `measured` is the run whose Spark metrics are in `points` ('' for none). `errors` holds what
    couldn't be read, by section, with the refusal's code.
    """

    job: GlueJob
    region: str
    triggers: list[GlueTrigger] = field(default_factory=list)
    runs: list[GlueRun] = field(default_factory=list)
    since: datetime | None = None
    until: datetime | None = None
    has_runs_read: bool = False
    is_cut: bool = False
    measured: str = ""
    points: list[MetricPoint] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)

    @property
    def days(self) -> float:
        """
        How long the window read is, in days.
        """
        if self.since is None or self.until is None:
            return 0.0
        return (self.until - self.since).total_seconds() / 86400


@dataclass
class RunFacts:
    """
    One run beside the job's other runs: `around` are the runs before and after it, newest first, itself among them.
    """

    run: GlueRun
    facts: JobFacts
    points: list[MetricPoint] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class RegionJobs:
    """
    The region's jobs, and what couldn't be read.
    """

    region: str
    jobs: list[JobFacts] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class LogStream:
    """
    One stream a run wrote: `key` picks it, `label` says what's in it.
    """

    key: str
    label: str
    group: str
    name: str


@dataclass
class LogLine:
    """
    One line of a run's log.
    """

    at: datetime
    text: str


@dataclass
class RunLog:
    """
    The last lines of one of a run's streams, oldest first, and the streams it has. `missing` says why there are none.
    """

    streams: list[LogStream] = field(default_factory=list)
    picked: str = ""
    lines: list[LogLine] = field(default_factory=list)
    missing: str = ""
