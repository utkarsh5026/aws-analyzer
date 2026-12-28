"""
A Step Functions state machine's Executions tab as data: GET /api/stepfunctions/executions/<machine>?days= lists its
executions over the page's days (executions_with_failures(): the newest LIST_MOST, and every one that didn't succeed
in the window when there are more), with a verdict and their outcomes at a glance; GET
/api/stepfunctions/execution?machine=&ref= reads one execution whole (execution(), its history with each step's input
and output, and the Lambda run behind a failed Lambda step) into what its inspector draws: a verdict, the path it took
on the graph and its waterfall (sfn_pages' execution_marks), each step with its tries, input and output, the
execution's own input and output, its findings and the commands to redrive it or start it again, and its state
machine's graph, which the execution's own page (#/stepfunctions/@execution/<name>) draws without reading the state
machine's. The pure side is stepfunctions/analysis/inspection.py. What was read is kept for KEPT seconds. Nothing here
starts, stops or redrives an execution: every command is to copy, and starting one is the Start tab's (sfn_start.py),
after which the lists kept are forgotten. ExecutionReads also reads one execution beside another (sfn_compare.py), and the event
one of its steps sent its Lambda function (sfn_step_event.py).
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field, replace
from datetime import date, datetime
from typing import Any, Callable

from .._kit.days import listed_window
from .._kit.fmt import _utcnow, parse_time
from ..stepfunctions.analysis import flow_layout
from ..stepfunctions.analysis.inspection import (
    ExecutionCommand, StatusCount, StepDetail, execution_commands, execution_console, execution_notes, execution_verdict,
    executions_summary, executions_verdict, pretty_data, step_details,
)
from ..stepfunctions.analysis.layout import FlowLayout
from ..stepfunctions.analysis.machine_overview import MachineVerdict
from ..stepfunctions.models import ExecutionDetail, ExecutionPage
from .page_parts import PageAnswer, PageFinding, page_findings
from .runner import ReportRunner
from .runs import run_json
from .sfn_compare import ComparisonView, PairAsked, comparison_view, nothing_to_compare
from .sfn_failures import FAILURES_READ, FailuresTab, failures_tab
from .sfn_pages import PageExecution, PageMarks, execution_marks, is_still_running, page_execution
from .sfn_step_event import StepEvent, step_event

SERVICE = "stepfunctions"
KEPT = 30
LIST_MOST = 500
MOST_DAYS = 90
HISTORY_EVENTS = 5_000


@dataclass
class ListedMachine:
    """
    Which state machine the executions are of: its name, ARN, type and whether its executions can be read.
    """

    name: str
    arn: str
    type: str
    keeps_history: bool


@dataclass
class ExecutionsTab:
    """
    The Executions tab (see the module's docstring): the state machine, the days read, when, the verdict, the count
    per outcome, how long they take, the executions newest first, whether there were more than were read, where they
    came from ('history', or 'logs' for an Express workflow) and any note on what couldn't be read.
    """

    machine: ListedMachine
    days: int
    until: date | None
    read_at: datetime
    verdict: MachineVerdict
    counts: list[StatusCount]
    total: int
    unsuccessful: int
    running: int
    median: float | None
    p95: float | None
    longest: float | None
    executions: list[PageExecution]
    truncated: bool
    source: str
    note: str = ""


@dataclass
class ExecutionData:
    """
    An execution's own input or output, as it reads best, and whether it was cut.
    """

    text: str
    cut: bool


@dataclass
class ExecutionView:
    """
    One execution inspected (see the module's docstring): the state machine's name, the execution, its verdict, how
    many steps it took and retries it needed, how many history events were read and whether that was all of them,
    the graph's colouring and its waterfall, each step, how many steps were left out, its input and output, its
    findings worst first, the commands to copy, its console page, the Lambda run behind a failed Lambda step (as the
    Logs tab draws a run), how it was found, and the state machine's flow laid out (None when it couldn't be read).
    """

    machine: str
    execution: PageExecution
    read_at: datetime
    verdict: MachineVerdict
    steps_taken: int
    retries: int
    events: int
    partial: bool
    marks: PageMarks
    steps: list[StepDetail]
    steps_left_out: int
    input: ExecutionData
    output: ExecutionData
    findings: list[PageFinding]
    commands: list[ExecutionCommand]
    console: str
    source: str
    lambda_run: dict[str, Any] | None = None
    lambda_note: str = ""
    errors: dict[str, str] = field(default_factory=dict)
    graph: FlowLayout | None = None


def executions_tab(page: ExecutionPage, *, days: int, until: date | None = None, now: datetime) -> ExecutionsTab:
    """
    The tab from the executions read (pure).
    """
    machine = page.machine
    summary = executions_summary(page.executions, now)
    truncated = page.truncated and not page.with_failures
    ordered = sorted(page.executions, key=lambda execution: execution.start or now, reverse=True)
    return ExecutionsTab(
        machine=ListedMachine(machine.name, machine.arn, machine.type, machine.has_executions), days=days, until=until,
        read_at=now, verdict=executions_verdict(summary, days=days, until=until, truncated=page.truncated, now=now),
        counts=summary.counts, total=summary.total, unsuccessful=summary.unsuccessful, running=summary.running,
        median=summary.median, p95=summary.p95, longest=summary.longest,
        executions=[page_execution(execution) for execution in ordered], truncated=truncated, source=page.source,
        note=page.note,
    )


def _drawn_until_now(detail: ExecutionDetail, now: datetime) -> ExecutionDetail:
    """
    An execution as its waterfall draws it: one still running as though it stopped now, so its axis reaches the
    present and the step it's in is drawn as long as it has been running, not as a sliver.
    """
    if detail.execution.status != "RUNNING" or detail.execution.stop is not None:
        return detail
    return replace(detail, execution=replace(detail.execution, stop=now))


def execution_view(detail: ExecutionDetail, *, machine_arn: str, now: datetime) -> ExecutionView:
    """
    The inspector from one execution read whole (pure but for run_json, which only reshapes the Lambda run).
    """
    machine = detail.machine
    drawn = _drawn_until_now(detail, now)
    graph = flow_layout(machine) if machine is not None else None
    marks = execution_marks(graph, drawn) if graph is not None else PageMarks("execution", "", {}, {}, [])
    steps, left_out = step_details(detail)
    execution = detail.execution
    shown_input, input_cut = pretty_data(execution.input)
    shown_output, output_cut = pretty_data(execution.output)
    return ExecutionView(
        machine=machine.name if machine is not None else execution.machine, execution=page_execution(execution),
        read_at=now, verdict=execution_verdict(detail, now), steps_taken=len(detail.steps),
        retries=sum(step.retries for step in detail.steps), events=detail.events, partial=detail.partial,
        marks=marks, steps=steps, steps_left_out=left_out, input=ExecutionData(shown_input, input_cut),
        output=ExecutionData(shown_output, output_cut), findings=page_findings(execution_notes(detail, now)),
        commands=execution_commands(detail, machine_arn, now), console=execution_console(detail),
        source=detail.source, lambda_run=run_json(detail.lambda_run) if detail.lambda_run is not None else None,
        lambda_note=detail.lambda_note, graph=graph,
    )


@dataclass
class _Kept:
    value: Any
    read_at: float


def _check_days(days: int) -> None:
    if not 1 <= days <= MOST_DAYS:
        raise ValueError(f"days must be from 1 to {MOST_DAYS}, not {days}.")


def _started(text: str) -> datetime | None:
    return parse_time(text) if text else None


def _named_among(listed: list[PageExecution], name: str) -> PageExecution | None:
    return next((execution for execution in listed if name in (execution.name, execution.arn)), None)


class ExecutionReads:
    """
    The tabs' reads, on the service's analyzer (ReportRunner.core): a state machine's executions, one execution, and
    why its executions fail (the Failures tab, sfn_failures.py), each kept for KEPT seconds, one read at a time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[Any, ...], _Kept] = {}
        self._lock = threading.Lock()

    def _kept_or_read(self, key: tuple[Any, ...], refresh: bool, read: Callable[[], Any]) -> Any:
        with self._lock:
            kept = self._kept.get(key)
            if kept is not None and not refresh and time.monotonic() - kept.read_at < KEPT:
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

    def executions(self, name: str, *, days: int = 7, until: date | None = None, refresh: bool = False) -> ExecutionsTab:
        """
        The state machine's executions over the last `days` days (1 to MOST_DAYS), or those up to the day `until`.
        """
        _check_days(days)

        def read() -> ExecutionsTab:
            core = self.runner.core(SERVICE)
            since, before = listed_window(days, until)
            page = core.executions_with_failures(name, since=since, until=before, limit=LIST_MOST)
            return executions_tab(page, days=days, until=until, now=_utcnow())

        return self._kept_or_read(("list", name, days, until), refresh, read)

    def failures(self, name: str, *, days: int = 7, until: date | None = None, refresh: bool = False) -> FailuresTab:
        """
        Why the state machine's executions failed over the last `days` days (1 to MOST_DAYS), or those up to the day
        `until`.
        """
        _check_days(days)

        def read() -> FailuresTab:
            since, before = listed_window(days, until)
            report = self.runner.core(SERVICE).failures(name, since=since, until=before, limit=FAILURES_READ)
            return failures_tab(report, days=days, until=until, now=_utcnow())

        return self._kept_or_read(("failures", name, days, until), refresh, read)

    def why(self, name: str, *, days: int = 7, until: date | None = None, refresh: bool = False) -> PageAnswer:
        """
        Why the state machine's executions fail, as Nim says it: the Failures tab's own read, kept for both.
        """
        return self.failures(name, days=days, until=until, refresh=refresh).answers[0]

    def execution(self, machine: str, ref: str, *, started: str = "", refresh: bool = False) -> ExecutionView:
        """
        One execution of the state machine `machine`, by name or ARN, read whole; `started` (when it started, as the
        list gives it) is where an Express execution's lines are looked for.
        """
        if not ref:
            raise ValueError("Name the execution: ?ref=<name or ARN>.")
        return self._kept_or_read(("one", machine, ref), refresh, lambda: self._read_one(machine, ref, started))

    def step_event(self, machine: str, ref: str, index: int, *, state: str = "", started: str = "") -> StepEvent:
        """
        The event the step at `index` of an execution sent its Lambda function, to run it again with.
        """
        def read() -> StepEvent:
            detail = self.runner.core(SERVICE).execution(ref, machine=machine, max_events=HISTORY_EVENTS, logs=False,
                                                         started=_started(started))
            return step_event(detail, index, state, _utcnow())

        return self._kept_or_read(("event", machine, ref, index, state), False, read)

    def compare(self, machine: str, asked: PairAsked, *, refresh: bool = False) -> ComparisonView:
        """
        One execution of the state machine `machine` beside another, by default the newest that succeeded before it,
        with the executions of the days asked for to pick another from.
        """
        if not asked.ref:
            raise ValueError("Name the execution: ?ref=<name or ARN>.")
        listed = self.executions(machine, days=asked.days, until=asked.until, refresh=refresh).executions
        return self._kept_or_read(("compare", machine, asked), refresh,
                                  lambda: self._read_pair(machine, asked, listed))

    def _read_pair(self, machine: str, asked: PairAsked, listed: list[PageExecution]) -> ComparisonView:
        core, other = self.runner.core(SERVICE), asked.other
        this = core.execution(asked.ref, machine=machine, max_events=HISTORY_EVENTS, logs=False,
                              started=_started(asked.started))
        found = _named_among(listed, other) if other else core.last_success(this)
        if found is None and not other:
            return nothing_to_compare(this, others=listed, now=_utcnow())
        reference, start = (found.arn, found.start) if found is not None else (other, None)
        beside = core.execution(reference, machine=machine, max_events=HISTORY_EVENTS, logs=False, started=start)
        if beside.execution.arn == this.execution.arn:
            raise ValueError("That's the same execution: pick another one to compare it with.")
        return comparison_view(this, beside, others=listed, now=_utcnow())

    def _read_one(self, machine: str, ref: str, started: str) -> ExecutionView:
        core = self.runner.core(SERVICE)
        state_machine = core.state_machine(machine)
        detail = core.execution(ref, machine=state_machine.arn, max_events=HISTORY_EVENTS, logs=True,
                                started=_started(started))
        view = execution_view(detail, machine_arn=state_machine.arn, now=_utcnow())
        if detail.failed_step is not None and detail.failed_step.function and detail.lambda_run is None:
            view.errors["lambda"] = detail.lambda_note or "not read"
        return view

