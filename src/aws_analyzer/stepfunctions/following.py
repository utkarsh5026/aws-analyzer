"""
Watching one execution while it runs: an ExecutionFollower looks at it again and again, and each look() reads only what's
new: the history's events since the last look, and the log lines of the Lambda functions its tries called since
theirs. Once the execution has ended and its last lines are in, a look reads nothing. Nothing is changed or started.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.fmt import _utcnow

from .analysis import parse_execution
from .analysis.history import fill_detail
from .analysis.live import RunKey, UsualTimes, match_runs, usual_times
from .helpers import EXECUTION_ARN_RE
from .models import ExecutionDetail, StateMachine, StepRun

if TYPE_CHECKING:
    from .analyzer import StepFunctionsAnalyzer


LOG_SECONDS = 4.0

LOG_SETTLES = timedelta(seconds=20)
"""
How long after a run ends its last lines may still be arriving in CloudWatch Logs.
"""

LOG_OVERLAP = timedelta(seconds=30)

BEFORE_TRY = timedelta(seconds=1)

LINES_READ = 5_000

FUNCTIONS_READ = 12

USUAL_SAMPLE = 10


@dataclass
class FunctionLines:
    """
    What a Lambda function logged while the execution's tries of it ran: its lines, up to when they were read, whether
    there were more than are read at once, and why they couldn't be read.
    """

    name: str
    region: str = ""
    events: dict[tuple[str, datetime, str], Any] = field(default_factory=dict)
    read_until: datetime | None = None
    cut: bool = False
    note: str = ""


@dataclass
class ExecutionLook:
    """
    One look at an execution: its steps so far, the Lambda run behind each try whose log was found (runs), its usual
    times (None until they're read), when its history and its logs were last read, the functions whose logs couldn't
    be read or were cut (notes), how many functions were left out, and whether everything is in (settled), so
    looking again would show the same.
    """

    detail: ExecutionDetail
    read_at: datetime
    runs: dict[RunKey, tuple[Any, str]] = field(default_factory=dict)
    usual: UsualTimes | None = None
    logs_read_at: datetime | None = None
    notes: dict[str, str] = field(default_factory=dict)
    functions_left_out: int = 0
    settled: bool = False


def _lines_window(steps: list[StepRun], now: datetime) -> tuple[datetime, datetime]:
    """
    When a function's lines for these steps were written: from its first try to its last one's end, and a while
    after, since lines arrive late.
    """
    tries = [attempt for step in steps for attempt in step.attempts]
    start = min(attempt.scheduled for attempt in tries) - BEFORE_TRY
    is_open = any(attempt.ended is None and step.status == "running" for step in steps for attempt in step.attempts)
    ends = [attempt.ended or attempt.scheduled for attempt in tries]
    return start, now if is_open else min(now, max(ends) + LOG_SETTLES)


class ExecutionFollower:
    """
    Follows one execution, named as execution() names it; `started` finds an Express one's lines, as there. split_runs
    and the log reads are Lambda's (the analyzer's lambda_core).
    """

    def __init__(self, core: StepFunctionsAnalyzer, ref: str, *, machine: str | None = None,
                 started: datetime | None = None, now: Callable[[], datetime] = _utcnow):
        self.core = core
        self.arn = core.execution_arn(ref, machine=machine)
        self.started = started
        self.now = now
        named = EXECUTION_ARN_RE.match(self.arn)
        self.is_express = bool(named) and named.group("kind") == "express"
        self.machine: StateMachine | None = None
        self.events: dict[int, dict[str, Any]] = {}
        self.functions: dict[tuple[str, str], FunctionLines] = {}
        self.logs_read_at: datetime | None = None
        self.last: ExecutionLook | None = None

    def look(self) -> ExecutionLook:
        """
        The execution now. The first look leaves the usual times out, so it's quick; the second reads them.
        """
        if self.last is not None and self.last.settled:
            return self.last
        now = self.now()
        detail = self._read_express() if self.is_express else self._read_standard()
        usual = self.last.usual if self.last is not None else None
        if self.last is not None and usual is None:
            usual = self._read_usual()
        left_out, waiting = self._read_logs(detail, now)
        runs: dict[str, list[Any]] = {}
        for (name, _), lines in self.functions.items():
            runs.setdefault(name, []).extend(self.core.split_log_runs(list(lines.events.values())))
        self.last = ExecutionLook(
            detail, now, match_runs(detail.steps, runs), usual, self.logs_read_at,
            {lines.name: lines.note for lines in self.functions.values() if lines.note}, left_out,
            settled=detail.execution.stop is not None and not waiting and usual is not None,
        )
        return self.last

    def _read_express(self) -> ExecutionDetail:
        """
        An Express execution whole each time: its history is its log lines, which can't be asked for from an event on.
        """
        return self.core.execution(self.arn, logs=False, started=self.started)

    def _read_standard(self) -> ExecutionDetail:
        described = self.core.client.describe_execution(executionArn=self.arn)
        if self.machine is None:
            self.machine = self.core.state_machine(described["stateMachineArn"])
        for event in self.core.history_since(self.arn, max(self.events, default=0)):
            self.events[event["id"]] = event
        detail = ExecutionDetail(parse_execution(described, self.machine.name), machine=self.machine)
        return fill_detail(detail, list(self.events.values()))

    def _read_usual(self) -> UsualTimes:
        """
        How long it usually takes, or no times at all when they can't be read: the execution is what matters here.
        """
        try:
            machine = self.machine.arn if self.machine is not None else self.last.detail.machine.arn
            return usual_times(self.core.timings(machine, n=USUAL_SAMPLE))
        except (ClientError, BotoCoreError, AttributeError):
            return UsualTimes(0)

    def _read_logs(self, detail: ExecutionDetail, now: datetime) -> tuple[int, bool]:
        """
        Reads the new lines of each function its tries called (the FUNCTIONS_READ it called last), side by side, at most
        every LOG_SECONDS. Returns how many functions were left out, and whether any still has lines to come.
        """
        called: dict[tuple[str, str], list[StepRun]] = {}
        for step in detail.steps:
            if step.function and step.attempts:
                key = (step.function, step.function_region)
                called[key] = [*called.pop(key, []), step]
        kept = list(called.items())[-FUNCTIONS_READ:]
        due = []
        for (name, region), steps in kept:
            lines = self.functions.setdefault((name, region), FunctionLines(name, region))
            start, end = _lines_window(steps, now)
            if lines.read_until is None or lines.read_until < end:
                due.append((lines, start, end))
        is_early = self.logs_read_at is not None and (now - self.logs_read_at).total_seconds() < LOG_SECONDS
        if due and not (is_early and detail.execution.stop is None):
            self.core._map(lambda each: self._read_function(*each), due)
            self.logs_read_at = now
        is_waiting = any(end >= now or self.functions[key].read_until != end
                         for key, end in ((key, _lines_window(steps, now)[1]) for key, steps in kept))
        return len(called) - len(kept), is_waiting

    def _read_function(self, lines: FunctionLines, start: datetime, end: datetime) -> None:
        """
        One function's lines since the last read, a little before it again, since a line can arrive after later ones.
        """
        since = start if lines.read_until is None else max(start, lines.read_until - LOG_OVERLAP)
        try:
            page, note = self.core.function_lines(lines.name, since, end, region=lines.region or None,
                                                  limit=LINES_READ)
        except BotoCoreError as exc:
            page, note = None, f"its logs couldn't be read ({type(exc).__name__})"
        lines.note = note
        lines.read_until = end
        if page is None:
            return
        lines.cut = lines.cut or page.truncated
        if lines.cut:
            lines.note = f"it logged more than {LINES_READ:,} lines while this ran, so the oldest aren't here"
        for event in page.events:
            lines.events[event.stream, event.time, event.message] = event
