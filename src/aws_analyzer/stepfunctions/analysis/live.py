"""
An execution as it can be watched, pure: every step it entered with where it sits (inside which Map or Parallel, on
which item or branch), its tries, and the Lambda run behind each try, found by its request ID once Step Functions
says it, and until then by the item its lines name or by when it started; how long each state usually takes; and what its state machine would do
next, so the states not reached yet can be drawn too. Moments are seconds after the execution started.
"""

from __future__ import annotations

import re
import statistics
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from ..helpers import loads
from ..models import Attempt, Callee, ExecutionDetail, StateDef, StateMachine, StepRun, TimingReport
from .callees import execution_callees, service_title, split_integration
from .layout import flow_layout


BY_REQUEST = "request"

BY_ITEM = "item"

BY_TIME = "time"

STOPPED = "stopped"

NAMING_CHARS = 4

USUAL_RUNS = 3
"""
At least how many executions a usual time is worked out from: fewer say little.
"""

CLOCK_SLACK = timedelta(seconds=1)

LABEL_CHARS = 32

_LABEL_KEYS = ("name", "file", "filename", "key", "Key", "image", "path", "id", "Id", "sku")

RunKey = tuple[int, int]
"""
A step's id and which of its tries, from 1.
"""


@dataclass
class LiveTry:
    """
    One try of a task: when it was scheduled and ended (None: still going), how it went, its error, the Lambda run's
    request ID, and how that run was found ('request', 'item', 'time', or '' when it
    wasn't).
    """

    number: int
    offset: float
    end: float | None
    outcome: str
    error: str = ""
    request_id: str = ""
    matched: str = ""


@dataclass
class LiveStep:
    """
    One state an execution entered. parent is the id of the Map or Parallel it ran inside (0: none), iteration its
    Map's item (from 0) and branch its Parallel's branch, label what the item is ('image-07.png', from its input).
    status is 'ok', 'failed', 'running', or 'stopped' for one that was still going when what's around it ended.
    calls says what a step that calls another service than Lambda asked for ('DynamoDB updateItem inventory').
    """

    id: int
    index: int
    name: str
    type: str
    parent: int
    iteration: int | None
    branch: int
    label: str
    offset: float
    end: float | None
    status: str
    function: str = ""
    calls: str = ""
    items: int | None = None
    error: str = ""
    cause: str = ""
    tries: list[LiveTry] = field(default_factory=list)


@dataclass
class PlannedState:
    """
    A state of the definition, for drawing one not reached yet: its type and icon, what it calls, the state it goes
    to next when no choice or error sends it elsewhere ('' when it ends or a Choice decides), and the first state of
    each of its branches (a Map's one). usual is the median seconds its runs take, None when too few were read.
    """

    name: str
    type: str
    icon: str
    does: str
    next: str
    inside: list[str]
    distributed: bool = False
    usual: float | None = None


@dataclass
class UsualTimes:
    """
    How long an execution that succeeds usually takes and how long each state's run does (medians, in seconds), over
    how many executions.
    """

    executions: int
    seconds: float | None = None
    states: dict[str, float] = field(default_factory=dict)


def usual_times(report: TimingReport) -> UsualTimes:
    """
    The usual times in a TimingReport (timings()): none when fewer than USUAL_RUNS executions were read.
    """
    took = [execution.seconds for execution in report.executions if execution.seconds is not None]
    if len(took) < USUAL_RUNS:
        return UsualTimes(len(took))
    states = {timing.name: timing.median for timing in report.states if timing.median is not None}
    return UsualTimes(len(took), statistics.median(took), states)


def _last_part(text: str) -> str:
    return text.rstrip("/").rsplit("/", 1)[-1]


def item_label(data: str) -> str:
    """
    What a Map's item is, in a few characters, from the input its first state got: a file's name, an ID, the first
    short text it holds ({"key": "in/image-07.png", "size": 1} -> 'image-07.png'); '' when nothing says.
    """
    value = loads(data)
    if isinstance(value, dict):
        named = [value[key] for key in _LABEL_KEYS if isinstance(value.get(key), (str, int))]
        texts = [each for each in value.values() if isinstance(each, str)]
        value = next(iter(named or texts), "")
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        return ""
    label = _last_part(str(value)).strip()
    return label if len(label) <= LABEL_CHARS else f"{label[:LABEL_CHARS - 1]}…"


def match_runs(steps: Iterable[StepRun], runs: dict[str, list[Any]]) -> dict[RunKey, tuple[Any, str]]:
    """
    The Lambda run behind each try, from the runs each function logged (function -> LogRuns): the one with the try's
    request ID, else, for a try whose ID isn't known (it's still going, or its history never says), a run no other
    try has that started while it was going: the one whose lines name what the try was given (item_label), else the
    earliest. Two tries that began together and whose lines name nothing can be swapped until their request IDs come.
    """
    tries = [(step, number, attempt) for step in steps if step.function
             for number, attempt in enumerate(step.attempts, 1)]
    by_id = {name: {run.request_id: run for run in found if run.request_id} for name, found in runs.items()}
    known = {attempt.request_id for _, _, attempt in tries if attempt.request_id}
    matched: dict[RunKey, tuple[Any, str]] = {}
    unknown = []
    for step, number, attempt in tries:
        run = by_id.get(step.function, {}).get(attempt.request_id)
        if run is not None:
            matched[step.id, number] = (run, BY_REQUEST)
        elif not attempt.request_id:
            unknown.append((step, number, attempt))
    free = {name: sorted((run for run in found.values() if run.request_id not in known), key=lambda run: run.start)
            for name, found in by_id.items()}
    unknown.sort(key=lambda each: each[2].scheduled)
    for how in (BY_ITEM, BY_TIME):
        for step, number, attempt in unknown:
            if (step.id, number) in matched:
                continue
            during = _started_during(attempt, free.get(step.function, []))
            run = next((each for each in during if how == BY_TIME or _lines_name(each, item_label(step.input))), None)
            if run is not None:
                free[step.function].remove(run)
                matched[step.id, number] = (run, how)
    return matched


def _started_during(attempt: Attempt, runs: list[Any]) -> list[Any]:
    """
    Those of `runs` that started while a try was going. A throttled try started none.
    """
    if "TooManyRequests" in attempt.error:
        return []
    return [run for run in runs if run.start >= attempt.scheduled - CLOCK_SLACK
            and (attempt.ended is None or run.start <= attempt.ended)]


def _lines_name(run: Any, label: str) -> bool:
    """
    Whether a run's lines name what a try was given: a label too short to tell one from another never counts.
    """
    if len(label) < NAMING_CHARS or label.endswith("…"):
        return False
    whole = re.compile(rf"(?<![\w-]){re.escape(label)}(?![\w-])")
    return any(whole.search(event.message) for event in run.events)


def _calls_words(callees: list[Callee], resource: str) -> str:
    """
    What a task that isn't Lambda's asked for: 'DynamoDB updateItem inventory'.
    """
    if callees:
        first = callees[0]
        return " ".join(part for part in (service_title(first.service), first.action, first.name) if part)
    if not resource:
        return ""
    service, action = split_integration(resource) if resource.startswith("arn:") else resource.split(":", 1) \
        if ":" in resource else (resource, "")
    return f"{service_title(service)} {action}".strip()


def _ended(step: StepRun) -> datetime | None:
    if step.exited is not None:
        return step.exited
    has_failed = step.status == "failed" and bool(step.attempts)
    return step.attempts[-1].ended if has_failed else None


def _endings(detail: ExecutionDetail) -> dict[int, datetime | None]:
    """
    When each step ended (None: it's still going). One that never says ended with what's around it: a Map that
    failed when its last item did, an item still going when its Map or the execution ended.
    """
    ends = {step.id: _ended(step) for step in detail.steps}
    for step in reversed(detail.steps):
        inner = [ends[each.id] for each in detail.steps if each.parent == step.id and ends[each.id] is not None] \
            if step.status == "failed" and ends[step.id] is None else []
        if inner:
            ends[step.id] = max(inner)
    for step in detail.steps:
        if ends[step.id] is None:
            ends[step.id] = ends.get(step.parent) or detail.execution.stop
    return ends


@dataclass
class _Seat:
    """
    Where a step sits among the others: its place, its Parallel's branch, what its item is, and when it ended.
    """

    index: int
    branch: int
    label: str
    end: datetime | None


def live_steps(detail: ExecutionDetail, matched: dict[RunKey, tuple[Any, str]]) -> list[LiveStep]:
    """
    Every step an execution entered, in order, with its tries and how each one's Lambda run was found.
    """
    ends = _endings(detail)
    states = {state.name: state for state in detail.machine.states} if detail.machine is not None else {}
    labels: dict[tuple[int, int | None], str] = {}
    shown = []
    for index, step in enumerate(detail.steps):
        state = states.get(step.name)
        item = (step.parent, step.iteration)
        if step.iteration is not None:
            labels.setdefault(item, item_label(step.input))
        seat = _Seat(index, state.branch if state is not None else 0, labels.get(item, ""), ends[step.id])
        shown.append(_live_step(detail, step, seat, matched))
    return shown


def _live_step(detail: ExecutionDetail, step: StepRun, seat: _Seat,
               matched: dict[RunKey, tuple[Any, str]]) -> LiveStep:
    start, end = detail.execution.start or detail.steps[0].entered, seat.end

    def at(moment: datetime | None) -> float | None:
        return None if moment is None else round(max(0.0, (moment - start).total_seconds()), 3)

    is_cut_off = step.status == "running" and end is not None
    tries = []
    for number, attempt in enumerate(step.attempts, 1):
        run, how = matched.get((step.id, number), (None, ""))
        is_open = attempt.ended is None
        tries.append(LiveTry(number, at(attempt.scheduled) or 0.0, at(end if is_open else attempt.ended),
                             STOPPED if is_open and is_cut_off else attempt.outcome, attempt.error,
                             attempt.request_id or (run.request_id if run is not None else ""), how))
    calls = "" if step.function or not step.resource else _calls_words(execution_callees(detail, step), step.resource)
    return LiveStep(
        id=step.id, index=seat.index, name=step.name, type=step.type, parent=step.parent, iteration=step.iteration,
        branch=seat.branch, label=seat.label, offset=at(step.entered) or 0.0, end=at(end),
        status=STOPPED if is_cut_off else ("ok" if step.status == "ended" and step.type != "Fail" else
                                           "failed" if step.type == "Fail" else step.status),
        function=step.function, calls=calls, items=step.items, error=step.error, cause=step.cause, tries=tries,
    )


def _next_of(state: StateDef) -> str:
    """
    The state one goes to when nothing sends it elsewhere: '' when it ends or a Choice decides.
    """
    if state.type == "Choice":
        return ""
    return next((target for target in state.next if not state.labels.get(target)), "")


def planned_states(machine: StateMachine | None, usual: UsualTimes | None) -> list[PlannedState]:
    """
    Every state of a definition as a not-reached one is drawn, in the definition's order.
    """
    if machine is None:
        return []
    nodes = {node.name: node for node in flow_layout(machine).nodes}
    times = usual.states if usual is not None else {}
    planned = []
    for state in machine.states:
        node = nodes.get(state.name)
        planned.append(PlannedState(state.name, state.type, node.icon if node is not None else "service",
                                    state.function or (node.kind if node is not None else state.type),
                                    _next_of(state), list(state.starts), state.distributed, times.get(state.name)))
    return planned
