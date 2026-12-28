"""
Step Functions' state machine list for the web page (GET /api/stepfunctions/machines), read in two steps as Lambda's
function list is (lambda_list.py), so the list shows at once and fills in:

    list     every state machine in the region, described side by side: its type, logging, tracing and definition
             (ListStateMachines, DescribeStateMachine; StepFunctionsAnalyzer.state_machines())
    numbers  CloudWatch's AWS/States executions over the last DAYS whole UTC days (numbers())

Each step answers the whole list as far as it's read, each state machine's facts worked out again by the pure
analysis in stepfunctions/analysis/listing.py (listed_findings, machine_tone, leading_warning, trend_days,
problem_rank) and cost.py (monthly_cost), so the page only draws, sorts and filters. What's read is kept for LIST_KEPT
seconds, so the second step reads only what's new and another tab reads nothing; asking the numbers first lists the
state machines first. The list is the analyzer's region's, the one a state machine's page reads (sfn_pages.py).
"""

from __future__ import annotations

import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.blockjson import _prose_parts
from .._kit.datasets import json_value
from .._kit.errors import _error_code, _why
from .._kit.fmt import _plural, _utcnow
from .._kit.render import _split_lead
from ..stepfunctions.analysis import (
    leading_warning, listed_findings, machine_tone, monthly_cost, problem_rank, trend_days,
)
from ..stepfunctions.helpers import machine_name
from ..stepfunctions.models import MachineNumbers, StateMachine
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "numbers")
DAYS = 7
LONGEST_DAYS = 30
LIST_KEPT = 60.0
_MOST_NAMED = 3


@dataclass
class ListedMachine:
    """
    One state machine's line in the list: who it is and how it's set up, then what's read so far. `tone` is its dot
    ('bad', 'warn', 'ok', 'idle', '' before CloudWatch is read) and `headline` the lead of the warning its line says;
    the numbers are the last `days` days' (None until read), `trend` (executions started, ones that didn't succeed) a
    UTC day, oldest first, and `rank` its place in a "problems first" order (higher first). `keeps_history` says
    whether its executions can be read (a Standard workflow, or an Express one that logs).
    """

    name: str
    arn: str
    type: str
    status: str
    description: str
    created: datetime | None
    log_level: str
    tracing: bool
    states: int
    functions: list[str]
    children: list[str]
    keeps_history: bool
    tone: str
    headline: str
    warnings: int
    findings: list[PageFinding]
    started: int | None
    succeeded: int | None
    unsuccessful: int | None
    failed: int | None
    timed_out: int | None
    aborted: int | None
    throttled: int | None
    failure_rate: float | None
    avg_ms: float | None
    monthly_cost: float | None
    trend: list[tuple[int, int]]
    rank: list[float]
    describe_error: str = ""


@dataclass
class ListNote:
    """
    A note above the list (state machines that couldn't be described, CloudWatch's numbers that couldn't be read), its
    level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class MachineList:
    """
    The state machines in `region` as far as `steps` have read them, the notes above them, how many CloudWatch metrics
    the numbers took and what that cost (USD, at the analyzer's prices), and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    machines: list[ListedMachine]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime
    from_memory: bool = False


def _note(level: str, message: str) -> ListNote:
    return ListNote(level, message, _prose_parts(message))


def _headline(warning: str) -> str:
    lead, _, _ = _split_lead(warning)
    return lead or warning


def listed_machine(machine: StateMachine, numbers: MachineNumbers | None, prices: dict[str, float]
                   ) -> ListedMachine:
    """
    What the list says about one state machine from its description and its numbers (None before they're read).
    """
    found = listed_findings(machine, numbers)
    tone = machine_tone(machine, numbers, found)
    warnings = sum(1 for level, _ in found if level == "warn")
    is_read = numbers is not None
    has_runs = is_read and bool(numbers.started)
    return ListedMachine(
        name=machine.name, arn=machine.arn, type=machine.type, status=machine.status, description=machine.description,
        created=machine.created, log_level=machine.log_level, tracing=machine.tracing,
        states=len(machine.states), functions=machine.functions,
        children=[machine_name(child) for child in machine.child_machines], keeps_history=machine.has_executions,
        tone=tone, headline=_headline(leading_warning(found)), warnings=warnings, findings=page_findings(found),
        started=numbers.started if is_read else None, succeeded=numbers.succeeded if is_read else None,
        unsuccessful=numbers.unsuccessful if is_read else None, failed=numbers.failed if is_read else None,
        timed_out=numbers.timed_out if is_read else None, aborted=numbers.aborted if is_read else None,
        throttled=numbers.throttled if is_read else None,
        failure_rate=numbers.failure_rate if has_runs else None, avg_ms=numbers.avg_ms if has_runs else None,
        monthly_cost=monthly_cost(machine, numbers, prices), trend=trend_days(numbers),
        rank=list(problem_rank(tone, warnings, numbers)), describe_error=machine.errors.get("describe", ""),
    )


def _named(names: list[str]) -> str:
    shown = ", ".join(names[:_MOST_NAMED])
    rest = len(names) - _MOST_NAMED
    return f"{shown} and {rest} more" if rest > 0 else shown


def list_notes(region: str, errors: dict[str, str]) -> list[ListNote]:
    """
    The notes above the list: state machines that couldn't be described (named, with what's missing), and CloudWatch's
    numbers that couldn't be read.
    """
    notes = []
    undescribed = sorted(name for name in errors if name != "metrics")
    if undescribed:
        code = errors[undescribed[0]]
        notes.append(_note("warn", f"Couldn't describe {_plural(len(undescribed), 'state machine')} in {region} "
                                   f"({_named(undescribed)}: {_why(code, 'states:DescribeStateMachine')}), so the "
                                   "list says less about them."))
    if "metrics" in errors:
        notes.append(_note("warn", f"Couldn't read CloudWatch's numbers in {region} "
                                   f"({_why(errors['metrics'], 'cloudwatch:GetMetricData')}), so executions and costs "
                                   "are unknown."))
    return notes


@dataclass
class _Kept:
    """
    The region's list as far as it's read: the state machines described, their numbers once read, what couldn't be
    read, the steps done and when the first was.
    """

    machines: list[StateMachine]
    errors: dict[str, str]
    steps: list[str]
    seconds_at: float
    read_at: datetime
    numbers: dict[str, MachineNumbers] = field(default_factory=dict)
    metrics_read: int = 0


class MachineLister:
    """
    The state machine list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once
    read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = DAYS,
             until: date | None = None) -> MachineList:
        """
        The region's state machines read up to `step` ('list' or 'numbers'), the list made first when it wasn't;
        refresh=True reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        wanted = list(STEPS[: STEPS.index(step) + 1])
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            is_stale = kept is None
            if kept is None:
                machines, errors = core.state_machines()
                kept = self._reads.keep(window, _Kept(machines, dict(errors), ["list"], time.monotonic(), _utcnow()))
            missing = [name for name in wanted if name not in kept.steps]
            for name in missing:
                self._add(core, kept, name, window)
            from_memory = not is_stale and not missing
        return self._answer(core, kept, window, from_memory=from_memory)

    @staticmethod
    def _add(core: Any, kept: _Kept, step: str, window: ListWindow) -> None:
        if step == "numbers" and kept.machines:
            try:
                kept.numbers, kept.metrics_read = core.numbers(kept.machines, days=window.days, until=window.until)
            except ClientError as exc:
                kept.errors["metrics"] = _error_code(exc)
            except BotoCoreError as exc:
                kept.errors["metrics"] = type(exc).__name__
        kept.steps.append(step)

    @staticmethod
    def _answer(core: Any, kept: _Kept, window: ListWindow, *, from_memory: bool) -> MachineList:
        has_numbers = "numbers" in kept.steps and "metrics" not in kept.errors
        machines = [listed_machine(machine, kept.numbers.get(machine.arn) if has_numbers else None, core.prices)
                    for machine in kept.machines]
        return MachineList(
            region=core.region, steps=list(kept.steps), days=window.days, until=window.until, machines=machines,
            notes=list_notes(core.region, kept.errors), metrics_read=kept.metrics_read,
            read_cost=kept.metrics_read * core.prices["metric_read"], read_at=kept.read_at, from_memory=from_memory,
        )


def list_json(listing: MachineList) -> dict[str, Any]:
    """
    The list as the API answers it: its dataclass as JSON, times ISO UTC.
    """
    return json_value(asdict(listing))
