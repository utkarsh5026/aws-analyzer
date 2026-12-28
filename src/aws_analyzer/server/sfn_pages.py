"""
A Step Functions state machine's page as data (GET /api/stepfunctions/machines/<machine>?days=), read once with
StepFunctionsAnalyzer.state_machine() (and what its states call: read_connections()), numbers() over the page's days
and executions() for the newest few, and turned into what the page draws with the pure analysis in
stepfunctions/analysis/machine_overview.py:

    verdict   one sentence on whether its executions are failing, the facts behind it and its tone (machine_verdict)
    numbers   the strip: executions started, the share that didn't succeed, throttled starts, the average time, the
              cost a month
    daily     executions started and the ones that didn't succeed a UTC day, for the chart
    graph     the state machine laid out the way the console draws it (flow_layout), for the page to draw
    states    each state as its panel shows it: what it does, where it goes, its retries and catches, its limits, its
              own Amazon States Language and the lines it takes up in the definition
    recent    the newest executions, for the side column and the graph's "one execution" colouring
    answers   whether a failed execution is serious, when some failed (stepfunctions/analysis/answers.py); why they
              fail is read only when it's asked (GET /api/stepfunctions/why/<machine>)
    callees   everything its states call, whatever the service, each once with the states that call it
    findings  machine_findings, worst first; `passing`, the checks it passed

What colours the graph comes separately (GET .../marks?by=failures|timings|execution), since each reads executions'
histories: where executions stopped over the page's days (failures()), where the time goes in the newest succeeded
ones (timings()), or the path one execution took (execution()). What was read is kept for PAGE_KEPT seconds, so moving
between the page's tabs and colourings reads nothing. Nothing here starts, stops or redrives an execution or changes
the state machine: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.days import listed_window
from .._kit.errors import _error_code, _Hint
from .._kit.fmt import _utcnow
from ..stepfunctions.analysis import (
    MachineDay, MachineVerdict, StateLine, failure_marks, flow_layout, machine_overview, mermaid, monthly_cost,
    path_marks, timing_findings, timing_marks, transitions_per_execution, waterfall,
)
from ..stepfunctions.analysis.answers import serious_answer
from ..stepfunctions.analysis.callees import MachineCallee, machine_callees
from ..stepfunctions.analysis.cost import free_tier_note
from ..stepfunctions.analysis.layout import FlowLayout, FlowMarks, inner_failure_marks, inner_path_marks, \
    inner_timing_marks
from ..stepfunctions.analysis.source_lines import pretty_definition
from ..stepfunctions.models import (
    Execution, ExecutionDetail, ExecutionPage, FailureReport, MachineNumbers, StateMachine, TimingReport,
)
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "stepfunctions"
PAGE_KEPT = 30
MOST_DAYS = 30
RECENT_EXECUTIONS = 20
MARKS = ("failures", "timings", "execution")
FAILURES_READ = 50
TIMINGS_READ = 20
HISTORY_EVENTS = 5_000


@dataclass
class PageMachine:
    """
    Which state machine the page is about: its type ('STANDARD' or 'EXPRESS'), status, when it was made, its role,
    its logging and tracing, the state it starts at, how many states it has, the Lambda functions it calls and the
    state machines it starts (by name).
    """

    name: str
    arn: str
    type: str
    status: str
    region: str
    created: datetime | None
    description: str
    role: str
    log_level: str
    tracing: bool
    start_at: str
    states: int
    functions: list[str]
    children: list[str]
    keeps_history: bool


@dataclass
class PageNumbers:
    """
    The strip: what CloudWatch counted over the page's days (AWS/States): executions started, succeeded, failed,
    timed out, aborted and throttled, the share that didn't succeed, and the average execution's time.
    """

    started: int
    succeeded: int
    failed: int
    timed_out: int
    aborted: int
    throttled: int
    unsuccessful: int
    failure_rate: float
    average_ms: float | None


@dataclass
class PageExecution:
    """
    One execution as the page lists it: its name, ARN, status, when it started and stopped, how long it took, and why
    it failed (DescribeExecution's error and cause, when read).
    """

    name: str
    arn: str
    status: str
    start: datetime | None
    stop: datetime | None
    seconds: float | None
    error: str = ""
    cause: str = ""
    redrives: int = 0


@dataclass
class MachinePage:
    """
    The page (see the module's docstring).
    """

    machine: PageMachine
    days: int
    until: date | None
    read_at: datetime
    verdict: MachineVerdict
    numbers: PageNumbers | None
    daily: list[MachineDay]
    graph: FlowLayout
    states: list[StateLine]
    recent: list[PageExecution]
    recent_from: str
    recent_note: str
    findings: list[PageFinding]
    passing: list[str]
    monthly: float | None
    transitions: int
    cost_note: str
    definition: str
    mermaid: str
    callees: list[MachineCallee] = field(default_factory=list)
    answers: list[PageAnswer] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class PageStep:
    """
    The step a failed execution stopped at: its state, error and cause, and for a Lambda task its function and the
    run's request ID (what the function's page reads that run's logs by).
    """

    state: str
    error: str
    cause: str
    function: str = ""
    request_id: str = ""


@dataclass
class PageSegment:
    """
    One stretch of a row of the execution's waterfall, as fractions of the whole execution: where it starts, how wide
    it is, how it went ('ok', 'failed', 'retry', 'wait', 'running', 'sdk', 'choice') and its words.
    """

    start: float
    width: float
    kind: str
    label: str


@dataclass
class PageStepRow:
    """
    One state of the execution's waterfall: its name, depth, type, what it does, its stretches, how many runs it
    stands for (a Map's inner state runs once per item) and how many of them failed.
    """

    name: str
    depth: int
    type: str
    does: str
    segments: list[PageSegment]
    count: int
    failed: int


@dataclass
class PageGroup:
    """
    Failed executions that stopped at the same state with the same error: how many, the cause, the newest one, and
    for a Lambda step its function and the newest run's request ID.
    """

    state: str
    error: str
    cause: str
    count: int
    newest: str
    function: str
    request_id: str


@dataclass
class PageTiming:
    """
    One state's time over the succeeded executions read: how many times it ran, its median and longest run (seconds),
    its share of their time and how many tries a run.
    """

    name: str
    depth: int
    runs: int
    median: float | None
    longest: float | None
    share: float | None
    tries: float | None
    retry_error: str


@dataclass
class PageMarks:
    """
    What colours the page's graph (`by`: 'failures', 'timings' or 'execution'): its legend, each state's mark and note
    (the states inside a Map or Parallel too), the arrows taken (source and target), and what's behind the colouring:
    the execution and its waterfall, the failure groups, or the states' timings. `message` says why nothing could be
    coloured ('' when it was).
    """

    by: str
    legend: str
    states: dict[str, str]
    notes: dict[str, str]
    taken: list[list[str]]
    message: str = ""
    execution: PageExecution | None = None
    failed_step: PageStep | None = None
    steps: list[PageStepRow] = field(default_factory=list)
    seconds: float = 0.0
    groups: list[PageGroup] = field(default_factory=list)
    timings: list[PageTiming] = field(default_factory=list)
    findings: list[PageFinding] = field(default_factory=list)
    read: int = 0
    truncated: bool = False


def _page_machine(machine: StateMachine, region: str) -> PageMachine:
    return PageMachine(
        name=machine.name, arn=machine.arn, type=machine.type, status=machine.status, region=region,
        created=machine.created, description=machine.description, role=machine.role, log_level=machine.log_level,
        tracing=machine.tracing, start_at=machine.start_at, states=len(machine.states),
        functions=list(machine.functions),
        children=[child.rsplit(":", 1)[-1] for child in machine.child_machines], keeps_history=machine.has_executions,
    )


def _page_numbers(numbers: MachineNumbers | None) -> PageNumbers | None:
    if numbers is None:
        return None
    return PageNumbers(numbers.started, numbers.succeeded, numbers.failed, numbers.timed_out, numbers.aborted,
                       numbers.throttled, numbers.unsuccessful, numbers.failure_rate, numbers.avg_ms)


def page_execution(execution: Execution) -> PageExecution:
    """
    An execution as the page lists it.
    """
    return PageExecution(execution.name, execution.arn, execution.status, execution.start, execution.stop,
                         execution.seconds, execution.error, execution.cause, execution.redrive_count)


@dataclass(frozen=True)
class MachineRead:
    """
    What a page is drawn from: the state machine with what its states call, its numbers (None when they couldn't be
    read), its newest executions (None when they couldn't be), how many metrics were read for its numbers and the parts
    that couldn't be read, by part, and the days asked for (up to `until`).
    """
    machine: StateMachine
    numbers: MachineNumbers | None
    recent: ExecutionPage | None
    metrics_read: int = 0
    read_errors: dict[str, str] = field(default_factory=dict)
    days: int = 7
    until: date | None = None


def _metrics_note(metrics_read: int, until: date | None) -> str:
    """
    How many metrics the numbers took, and why they can be behind the executions listed beside them.
    """
    words = f"Read {metrics_read:,} CloudWatch metrics for its numbers."
    if until is not None:
        return words
    return f"{words} CloudWatch counts an execution a few minutes after it ends, so the newest ones may not be in them yet."


def machine_page(read: MachineRead, prices: dict[str, float], read_at: datetime, region: str) -> MachinePage:
    """
    The page, from what was read (pure), the prices, when it was read and its region.
    """
    machine, numbers, recent, metrics_read, read_errors = (read.machine, read.numbers, read.recent, read.metrics_read,
                                                           read.read_errors)
    overview = machine_overview(machine, numbers)
    notes = [_metrics_note(metrics_read, read.until)] if metrics_read else []
    if recent is not None and recent.note:
        notes.append(recent.note)
    return MachinePage(
        machine=_page_machine(machine, region), days=read.days, until=read.until, read_at=read_at,
        verdict=overview.verdict, numbers=_page_numbers(numbers), daily=overview.days, graph=flow_layout(machine),
        states=overview.states,
        recent=[page_execution(execution) for execution in recent.executions] if recent is not None else [],
        recent_from=recent.source if recent is not None else "", recent_note=recent.note if recent is not None else "",
        findings=page_findings(overview.findings), passing=overview.passing,
        monthly=monthly_cost(machine, numbers, prices), transitions=transitions_per_execution(machine),
        cost_note="" if machine.is_express else free_tier_note(), definition=pretty_definition(machine.definition),
        mermaid=mermaid(machine) if machine.states else "", callees=machine_callees(machine),
        answers=page_answers([serious_answer(machine)] if numbers is not None and numbers.unsuccessful else []),
        notes=notes, errors={**machine.errors, **read_errors},
    )


def _with_inner(top: FlowMarks, inner: FlowMarks) -> tuple[dict[str, str], dict[str, str]]:
    return {**inner.states, **top.states}, {**inner.notes, **top.notes}


def _taken(marks: FlowMarks) -> list[list[str]]:
    return [[source, target] for source, target in sorted(marks.taken)]


def execution_marks(layout: FlowLayout, detail: ExecutionDetail) -> PageMarks:
    """
    The path one execution took (pure): each state it entered, the arrows it went along, its waterfall, and the step
    it stopped at when it failed.
    """
    machine = detail.machine
    top = path_marks(layout, detail)
    inner = inner_path_marks(machine, detail) if machine is not None else FlowMarks()
    states, notes = _with_inner(top, inner)
    story = waterfall(detail)
    rows = [PageStepRow(row.name, row.depth, row.type, row.does,
                        [PageSegment(segment.start, segment.width, segment.kind, segment.label)
                         for segment in row.segments], row.count, row.failed) for row in story.rows]
    step = detail.failed_step
    failed = None
    if step is not None:
        failed = PageStep(step.name, step.error, step.cause, step.function, step.request_id or "")
    return PageMarks("execution", top.legend, states, notes, _taken(top), execution=page_execution(detail.execution),
                     failed_step=failed, steps=rows, seconds=story.seconds, read=1, truncated=detail.partial)


def _window_words(report: FailureReport | TimingReport) -> str:
    """
    'since 03 Nov', or 'from 03 Nov to 09 Nov' for a window that's over.
    """
    if report.until is None:
        return f"since {report.since:%d %b}"
    return f"from {report.since:%d %b} to {report.until - timedelta(days=1):%d %b}"


def failures_marks(layout: FlowLayout, report: FailureReport) -> PageMarks:
    """
    Where executions stopped over the report's window (pure): each state shaded by its share of them, and the groups
    they fall in.
    """
    top = failure_marks(layout, report)
    states, notes = _with_inner(top, inner_failure_marks(report.machine, report))
    groups = [PageGroup(group.state, group.error, group.cause, group.count,
                        group.newest.name if group.newest else "", group.function, group.request_id)
              for group in report.groups]
    message = "" if report.failed else f"No execution failed, timed out or was aborted {_window_words(report)}."
    return PageMarks("failures", top.legend, states, notes, _taken(top), message=message, groups=groups,
                     read=report.read, truncated=report.truncated)


def timings_marks(layout: FlowLayout, report: TimingReport, prices: dict[str, float]) -> PageMarks:
    """
    Where the time goes in the succeeded executions read (pure): each state shaded by its share, its numbers,
    and what they say to change (each retry priced at `prices`).
    """
    top = timing_marks(layout, report)
    states, notes = _with_inner(top, inner_timing_marks(report.machine, report))
    timings = [PageTiming(state.name, state.depth, state.runs, state.median, state.longest, state.share,
                          state.tries / state.tried_runs if state.tried_runs else None, state.retry_error)
               for state in report.states]
    message = "" if report.executions else f"No execution succeeded {_window_words(report)} to time."
    if report.note:
        message = " ".join(part for part in (message, report.note) if part)
    return PageMarks("timings", top.legend, states, notes, [], message=message, timings=timings,
                     findings=page_findings(timing_findings(report, prices)), read=len(report.executions), truncated=bool(report.partial))


def _read_error(exc: Exception) -> str:
    return _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__


def is_still_running(read: Any) -> bool:
    """
    Whether what was read is one execution still running, which has moved on by the next look, so it's never kept.
    """
    execution = getattr(read, "execution", None)
    return isinstance(execution, PageExecution) and execution.status == "RUNNING"


@dataclass
class _Kept:
    value: Any
    read_at: float


class MachinePages:
    """
    The page's reads, on the service's analyzer (ReportRunner.core): each state machine's page, and each colouring of
    its graph, kept for PAGE_KEPT seconds, one read at a time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[Any, ...], _Kept] = {}
        self._lock = threading.Lock()

    def _kept_or_read(self, key: tuple[Any, ...], refresh: bool, read: Callable[[], Any]) -> Any:
        with self._lock:
            kept = self._kept.get(key)
            if kept is not None and not refresh and time.monotonic() - kept.read_at < PAGE_KEPT:
                return kept.value
            value = read()
            if not is_still_running(value):
                self._kept[key] = _Kept(value, time.monotonic())
            else:
                self._kept.pop(key, None)
            return value

    def forget(self) -> None:
        """
        Drops what's kept, so the next read has the execution just started.
        """
        with self._lock:
            self._kept.clear()

    def page(self, name: str, *, days: int = 7, until: date | None = None, refresh: bool = False) -> MachinePage:
        """
        One state machine's page over the last `days` days (1 to MOST_DAYS), or those up to the day `until`, from
        what's kept unless it's older than PAGE_KEPT or `refresh`.
        """
        _check_days(days)
        return self._kept_or_read(("page", name, days, until), refresh, lambda: self._read(name, days, until))

    def marks(self, name: str, *, by: str, execution: str = "", days: int = 7,  # noqa: PLR0913
              until: date | None = None, refresh: bool = False) -> PageMarks:
        """
        What colours the state machine's graph: `by` 'failures' (over the last `days` days, or those up to `until`),
        'timings' (the newest TIMINGS_READ succeeded executions in them) or 'execution' (the path the execution named
        took).
        """
        _check_days(days)
        if by not in MARKS:
            raise ValueError(f"by must be one of {', '.join(MARKS)}, not {by!r}.")
        if by == "execution" and not execution:
            raise ValueError("Name the execution to colour the graph by: ?execution=<name or ARN>.")
        key = ("marks", name, by, execution if by == "execution" else "", days, until)
        return self._kept_or_read(key, refresh, lambda: self._read_marks(name, by, execution, listed_window(days, until)))

    def _read(self, name: str, days: int, until: date | None) -> MachinePage:
        core = self.runner.core(SERVICE)
        machine = core.read_connections(core.state_machine(name))
        read_errors: dict[str, str] = {}
        numbers, metrics_read = None, 0
        try:
            found, metrics_read = core.numbers([machine], days=days, until=until)
            numbers = found.get(machine.arn)
        except (ClientError, BotoCoreError) as exc:
            read_errors["metrics"] = _read_error(exc)
        recent = None
        since, before = listed_window(days, until)
        try:
            recent = core.executions(machine.arn, since=since, until=before, limit=RECENT_EXECUTIONS)
        except _Hint as exc:
            read_errors["executions"] = str(exc)
        except (ClientError, BotoCoreError) as exc:
            read_errors["executions"] = _read_error(exc)
        read = MachineRead(machine, numbers, recent, metrics_read, read_errors, days, until)
        return machine_page(read, core.prices, _utcnow(), core.region)

    def _read_marks(self, name: str, by: str, execution: str,
                    window: tuple[datetime, datetime | None]) -> PageMarks:
        core = self.runner.core(SERVICE)
        machine = core.state_machine(name)
        layout = flow_layout(machine)
        if by == "execution":
            detail = core.execution(execution, machine=machine.arn, max_events=HISTORY_EVENTS, logs=False)
            return execution_marks(layout, detail)
        if by == "timings":
            return timings_marks(layout, core.timings(machine.arn, n=TIMINGS_READ, since=window[0], until=window[1]),
                                 core.prices)
        return failures_marks(layout, core.failures(machine.arn, since=window[0], until=window[1], limit=FAILURES_READ))


def _check_days(days: int) -> None:
    if not 1 <= days <= MOST_DAYS:
        raise ValueError(f"days must be from 1 to {MOST_DAYS}, not {days}.")
