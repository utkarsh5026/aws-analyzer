"""
One execution beside another, usually a failed one beside the last that succeeded: state by state (did it run,
did it fail, how many tries, how long) and its input field by field (missing, extra, empty or of another type), and
what the differences say, a missing field named in the error first. Pure: run it on two ExecutionDetails of your own.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from ..._kit.fmt import _duration, _plural
from ..._kit.text import _clip

from ..helpers import STATUS_WORDS
from ..models import ExecutionDetail, StepRun
from .machine_overview import MachineVerdict


Finding = tuple[str, str]

SLOWER_RATIO = 2.0

SLOWER_SECONDS = 1.0

INPUT_DEPTH = 3

_VALUE_CHARS = 40

_FIELDS_NAMED = 3

_EMPTY_VALUES: tuple[Any, ...] = (None, "", [], {})


@dataclass
class StateRuns:
    """
    How one state ran in an execution: how many times, how long in all, how many retries, the error it failed with
    ('' when it didn't), and whether a run of it never finished (the execution is still in it, or ended while it was).
    """

    count: int = 0
    seconds: float = 0.0
    retries: int = 0
    error: str = ""
    unfinished: bool = False

    @property
    def failed(self) -> bool:
        return bool(self.error)

    @property
    def went_through(self) -> bool:
        return not self.failed and not self.unfinished


@dataclass
class StepDifference:
    """
    One state in both executions, and how they differ: kind is 'failed' (only here), 'unfinished' (never finished,
    only here), 'stopped_there' (went through here, failed or never finished in the other), 'retried', 'slower', 'faster',
    'not_reached' (ran only in the other), 'only_here' (ran only in this one), 'after_failure' (ran only in this one,
    after it failed: where a Catch sent the error) or 'same'.
    """

    state: str
    depth: int
    this: StateRuns | None
    other: StateRuns | None
    kind: str
    words: str


@dataclass
class InputDifference:
    """
    One input field that differs: kind is 'missing' (in the other's input, not this one's), 'extra', 'empty' (empty
    here, set there) or 'type'; path is dotted ('customer.email'), the values shown short.
    """

    path: str
    kind: str
    this: str
    other: str


@dataclass
class ExecutionComparison:
    """
    Two executions side by side: this (the one asked about) and other (what it's compared with, other_is_before when
    it started first), their states and input fields that differ.
    """

    this: ExecutionDetail
    other: ExecutionDetail
    steps: list[StepDifference] = field(default_factory=list)
    inputs: list[InputDifference] = field(default_factory=list)
    other_is_before: bool = True

    @property
    def differing_steps(self) -> list[StepDifference]:
        """
        The states that differ, without what only followed from an execution stopping: once this one failed (or while
        it's still going), the states it never reached and where its Catch sent the error are consequences, not
        differences, and so are the states only this one went on to once the other stopped.
        """
        consequences: set[str] = {"same"}
        if self.this.execution.status != "SUCCEEDED" or any(step.kind == "failed" for step in self.steps):
            consequences |= {"not_reached", "after_failure"}
        if self.other_stopped:
            consequences |= {"not_reached", "only_here"}
        return [step for step in self.steps if step.kind not in consequences]

    @property
    def other_stopped(self) -> bool:
        """
        Whether the other execution stopped at a state this one went through.
        """
        return any(step.kind == "stopped_there" for step in self.steps)


def _state_runs(steps: list[StepRun]) -> tuple[dict[str, StateRuns], dict[str, int]]:
    """
    Each state's runs in an execution (a state inside a Map ran once per item), and its depth, in the order the
    execution entered them.
    """
    runs: dict[str, StateRuns] = {}
    depths: dict[str, int] = {}
    for step in steps:
        seen = runs.setdefault(step.name, StateRuns())
        depths.setdefault(step.name, step.depth)
        seen.count += 1
        seen.seconds += step.seconds or 0.0
        seen.retries += step.retries
        if step.status in ("failed", "timed out") and not seen.error:
            seen.error = step.error or step.status
        seen.unfinished = seen.unfinished or step.status == "running"
    return runs, depths


def _runs_text(runs: StateRuns) -> str:
    """
    How a state ran, short: 'failed · 1.73s', '4.00s · 3 tries', '0.21s ×3', 'never finished'.
    """
    if runs.unfinished and not runs.failed:
        return "never finished"
    took = _duration(runs.seconds)
    times = f" ×{runs.count}" if runs.count > 1 else ""
    tries = f" · {runs.retries + runs.count} tries" if runs.retries else ""
    return f"failed · {took}" if runs.failed else f"{took}{times}{tries}"


def _difference(this: StateRuns | None, other: StateRuns | None, other_name: str) -> tuple[str, str]:
    """
    How a state differs between the two executions, as (kind, words).
    """
    if this is None:
        return "not_reached", f"not reached here; ran in {other_name}"
    if other is None:
        return ("failed", f"failed here with {this.error}") if this.failed else ("only_here", "ran only here")
    if this.failed and not other.failed:
        return "failed", f"failed here with {this.error}; went through in {other_name}"
    if this.unfinished and other.went_through:
        return "unfinished", f"never finished here; took {_duration(other.seconds)} in {other_name}"
    if this.went_through and not other.went_through:
        there = f"failed with {other.error}" if other.failed else "never finished"
        return "stopped_there", f"went through here; {there} in {other_name}"
    if not this.went_through:
        return "same", "stopped at it in both"
    if this.retries > other.retries:
        return "retried", f"{this.retries + 1} tries here, {other.retries + 1} there"
    is_slower = this.seconds >= SLOWER_RATIO * other.seconds and this.seconds - other.seconds >= SLOWER_SECONDS
    if is_slower:
        return "slower", f"{_duration(this.seconds)} here, {_duration(other.seconds)} there"
    is_faster = other.seconds >= SLOWER_RATIO * this.seconds and other.seconds - this.seconds >= SLOWER_SECONDS
    if is_faster:
        return "faster", f"{_duration(this.seconds)} here, {_duration(other.seconds)} there"
    return "same", "same"


def compare_steps(this: ExecutionDetail, other: ExecutionDetail) -> list[StepDifference]:
    """
    Every state either execution entered, in the order this one entered them (then the other's), with how it differs.
    """
    mine, depths = _state_runs(this.steps)
    theirs, other_depths = _state_runs(other.steps)
    names = list(mine) + [name for name in theirs if name not in mine]
    found = []
    has_failed = False
    for name in names:
        kind, words = _difference(mine.get(name), theirs.get(name), other.execution.name)
        if kind == "only_here" and has_failed:
            kind, words = "after_failure", "ran only here, after the failure (where its Catch sent the error)"
        has_failed = has_failed or kind == "failed"
        depth = depths.get(name, other_depths.get(name, 0))
        found.append(StepDifference(name, depth, mine.get(name), theirs.get(name), kind, words))
    return found


def _flatten(value: Any, prefix: str = "", depth: int = 0) -> dict[str, Any]:
    """
    A JSON object's fields by dotted path, INPUT_DEPTH deep (an array or a deeper object is one value).
    """
    if not isinstance(value, dict) or depth >= INPUT_DEPTH:
        return {prefix: value} if prefix else {}
    fields: dict[str, Any] = {}
    for key, inner in value.items():
        path = f"{prefix}.{key}" if prefix else str(key)
        if isinstance(inner, dict) and inner:
            fields.update(_flatten(inner, path, depth + 1))
        else:
            fields[path] = inner
    return fields


def _shown(value: Any) -> str:
    return _clip(json.dumps(value, default=str), _VALUE_CHARS)


def _parsed(text: str) -> Any:
    try:
        return json.loads(text or "null")
    except (TypeError, ValueError):
        return None


def compare_inputs(this_input: str, other_input: str) -> list[InputDifference]:
    """
    The input fields that differ between two executions (JSON objects, compared by field, not by value: values
    differ from run to run): missing here, extra here, empty here but set there, or of another type.
    """
    mine, theirs = _flatten(_parsed(this_input)), _flatten(_parsed(other_input))
    found = []
    for path in sorted(set(mine) | set(theirs)):
        if path not in mine:
            found.append(InputDifference(path, "missing", "", _shown(theirs[path])))
        elif path not in theirs:
            found.append(InputDifference(path, "extra", _shown(mine[path]), ""))
        elif mine[path] in _EMPTY_VALUES and theirs[path] not in _EMPTY_VALUES:
            found.append(InputDifference(path, "empty", _shown(mine[path]), _shown(theirs[path])))
        elif theirs[path] not in _EMPTY_VALUES and type(mine[path]) is not type(theirs[path]):
            found.append(InputDifference(path, "type", _shown(mine[path]), _shown(theirs[path])))
    return found


def compare_executions(this: ExecutionDetail, other: ExecutionDetail) -> ExecutionComparison:
    """
    Two executions side by side: their states and their inputs' fields, and whether the other started first.
    """
    is_before = this.execution.start is None or other.execution.start is None or (
        other.execution.start <= this.execution.start)
    return ExecutionComparison(this, other, compare_steps(this, other),
                               compare_inputs(this.execution.input, other.execution.input), is_before)


def _error_text(comparison: ExecutionComparison) -> str:
    """
    Everything this execution said went wrong, to look for a field's name in.
    """
    detail = comparison.this
    step = detail.failed_step
    parts = [detail.execution.error, detail.execution.cause]
    if step is not None:
        parts += [step.error, step.cause]
    return " ".join(part for part in parts if part)


def _named_in_error(comparison: ExecutionComparison) -> list[InputDifference]:
    """
    The fields missing or empty in this execution's input whose name its error mentions: the likely cause.
    """
    said = _error_text(comparison)
    absent = [d for d in comparison.inputs if d.kind in ("missing", "empty")]
    return [d for d in absent if d.path.rsplit(".", 1)[-1] in said]


def _cause_finding(comparison: ExecutionComparison, difference: InputDifference) -> Finding:
    this, other = comparison.this.execution.name, comparison.other.execution.name
    step = comparison.this.failed_step
    where = f"{step.name} failed with {step.error}" if step is not None and step.error else "it failed"
    how = "has no" if difference.kind == "missing" else "has an empty"
    return ("warn", f"{this}'s input {how} {difference.path}, which {other}'s had ({difference.other}): that's the "
                    f"likely cause, since {where}, naming it. Find what sent this input without it, or make the state "
                    f"handle a missing {difference.path.rsplit('.', 1)[-1]}.")


def _failed_finding(comparison: ExecutionComparison, step: StepDifference) -> Finding:
    other = comparison.other
    there = f" in {_duration(step.other.seconds)}" if step.other is not None else ""
    return ("warn", f"{step.state} failed in {comparison.this.execution.name} with {step.this.error}, and went "
                    f"through in {other.execution.name}{there}: compare what each was given there.")


def _ran_differently(comparison: ExecutionComparison, step: StepDifference) -> str:
    """
    A state that took more tries or much longer here, as a sentence naming both executions.
    """
    this, other = comparison.this.execution.name, comparison.other.execution.name
    if step.kind == "retried":
        return (f"{step.state} took {step.this.retries + 1} tries in {this} and {step.other.retries + 1} in {other}: "
                "it was retried more, so its errors were the kind a Retry catches.")
    return (f"{step.state} took {_duration(step.this.seconds)} in {this} and {_duration(step.other.seconds)} in "
            f"{other}: the slowdown may be part of what went wrong.")


def comparison_findings(comparison: ExecutionComparison) -> list[Finding]:
    """
    What the differences say: a missing field the error names (the likely cause), the state that failed only here,
    states only this one went through (another branch), more retries, much slower states, and which execution it was
    compared with.
    """
    found: list[Finding] = [_cause_finding(comparison, d) for d in _named_in_error(comparison)]
    if not found:
        found += [_failed_finding(comparison, step) for step in comparison.steps if step.kind == "failed"]
    only_here = [step.state for step in comparison.differing_steps if step.kind == "only_here"]
    if only_here:
        found.append(("info", f"Only {comparison.this.execution.name} went through {', '.join(only_here)}: the two "
                              "took different branches, so their inputs led somewhere else."))
    for step in comparison.steps:
        if step.kind in ("retried", "slower"):
            found.append(("info", _ran_differently(comparison, step)))
    other = comparison.other.execution
    if not comparison.other_is_before:
        found.append(("info", f"No execution succeeded before {comparison.this.execution.name} in the time read, so "
                              f"it's compared with {other.name}, which started after it."))
    elif not comparison.differing_steps and not comparison.inputs:
        word = STATUS_WORDS.get(other.status, other.status.lower())
        found.append(("info", f"{comparison.this.execution.name} and {other.name} ({word}) ran the same states with "
                              f"the same input fields: the difference is in the values, or in a service they call. "
                              f"{_plural(len(comparison.steps), 'state')} compared."))
    return found


def _input_words(comparison: ExecutionComparison) -> str:
    """
    Which input fields differ, as the end of a verdict's detail.
    """
    if not comparison.inputs:
        return "Their inputs have the same fields."
    named = ", ".join(difference.path for difference in comparison.inputs[:_FIELDS_NAMED])
    more = len(comparison.inputs) - _FIELDS_NAMED
    return f"Their inputs differ in {named}{f' and {more} more' if more > 0 else ''}."


def _cause_verdict(comparison: ExecutionComparison, difference: InputDifference) -> MachineVerdict:
    step = comparison.this.failed_step
    how = "has no" if difference.kind == "missing" else "has an empty"
    where = f"{step.name} failed with {step.error}, naming it" if step is not None and step.error else "Its error names it"
    return MachineVerdict(f"Its input {how} {difference.path}, which {comparison.other.execution.name}'s had",
                          f"{where}: that's the likely cause.", "bad")


def _failed_verdict(comparison: ExecutionComparison, step: StepDifference) -> MachineVerdict:
    went = "went through" if step.other is not None else "wasn't reached"
    return MachineVerdict(f"{step.state} failed here and {went} in {comparison.other.execution.name}",
                          f"It failed with {step.this.error}. {_input_words(comparison)}", "bad")


_STOPPED_WORDS = {"TIMED_OUT": "It ran out of time in", "ABORTED": "It was aborted in", "RUNNING": "It's still in"}


def _unfinished_verdict(comparison: ExecutionComparison, step: StepDifference) -> MachineVerdict:
    status = comparison.this.execution.status
    stopped = _STOPPED_WORDS.get(status, "It never finished")
    took = _duration(step.other.seconds) if step.other is not None else ""
    return MachineVerdict(f"{stopped} {step.state}, which took {took} in {comparison.other.execution.name}",
                          _input_words(comparison), "" if status == "RUNNING" else "bad")


def _stopped_there_verdict(comparison: ExecutionComparison, step: StepDifference) -> MachineVerdict:
    there = "failed" if step.other is not None and step.other.failed else "never finished"
    other = comparison.other.execution.name
    return MachineVerdict(f"{step.state} went through here, and {there} in {other}",
                          f"This one got further than {other}. {_input_words(comparison)}", "")


def _both_failed_verdict(comparison: ExecutionComparison) -> MachineVerdict | None:
    both = next((step for step in comparison.steps
                 if step.this is not None and step.other is not None and step.this.failed and step.other.failed), None)
    if both is None:
        return None
    errors = f"{both.this.error} here, {both.other.error} in {comparison.other.execution.name}"
    return MachineVerdict(f"Both failed at {both.state}", f"{errors}. {_input_words(comparison)}", "warn")


def _differing_verdict(comparison: ExecutionComparison) -> MachineVerdict:
    """
    The verdict when no state stopped only one of them: what ran differently, else the inputs, else nothing.
    """
    other, status = comparison.other.execution.name, comparison.this.execution.status
    differing = comparison.differing_steps
    if differing:
        return MachineVerdict(f"{_plural(len(differing), 'state')} ran differently from {other}",
                              f"{differing[0].state}: {differing[0].words}. {_input_words(comparison)}",
                              "" if status == "SUCCEEDED" else "warn")
    to_come = sum(step.kind == "not_reached" for step in comparison.steps)
    if status == "RUNNING" and to_come:
        return MachineVerdict(f"It's still running, with {_plural(to_come, 'state')} to go if it runs like {other}",
                              _input_words(comparison), "")
    if comparison.inputs:
        return MachineVerdict(f"It ran like {other}, on a different input", _input_words(comparison), "")
    return MachineVerdict(f"Nothing sets it apart from {other}",
                          f"{_plural(len(comparison.steps), 'state')} ran alike, on inputs with the same fields: any "
                          "difference is in the values, or in a service they call.", "")


def comparison_verdict(comparison: ExecutionComparison) -> MachineVerdict:
    """
    What sets the execution apart, in one sentence: the input field its error names, else the state that failed or
    never finished only here, else the one that stopped only the other, else that both failed at the same state, else
    what ran differently.
    """
    causes = _named_in_error(comparison)
    if causes:
        return _cause_verdict(comparison, causes[0])
    said_by_kind = {"failed": _failed_verdict, "unfinished": _unfinished_verdict,
                    "stopped_there": _stopped_there_verdict}
    for kind, verdict in said_by_kind.items():
        steps = [step for step in comparison.steps if step.kind == kind]
        if steps:
            return verdict(comparison, steps[-1])
    return _both_failed_verdict(comparison) or _differing_verdict(comparison)
