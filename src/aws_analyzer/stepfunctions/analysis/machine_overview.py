"""
One state machine's answer in one place, pure, for its page in the browser: whether its executions are failing (the
verdict, worst first), the checks it passed, its executions day by day, and each state as the page's panel lists it
(what it does, where it goes next, how it handles errors, how it and what it calls limit each other, and its own
Amazon States Language), worked out once from a StateMachine and its MachineNumbers by `machine_overview`.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from ..._kit.days import last_days
from ..._kit.fmt import _duration, _plural
from ..models import Callee, MachineNumbers, StateDef, StateMachine
from .callees import located
from .definition import catch_label, resource_label, retry_label, unbounded_waits, unretried_lambda_states
from .findings import FAILURE_RATE_WARN, machine_findings
from .lambda_limits import StateLimit, state_limits
from .layout import kind_text
from .source_lines import INNER_KEYS, LineSpan, pretty_json, state_spans
from .trend import daily_counts, day_label, failure_jump

Finding = tuple[str, str]

PATH_SEPARATOR = " > "


@dataclass
class MachineVerdict:
    """
    The state machine's answer in one sentence, the facts behind it under it, and its tone ('bad', 'warn', 'ok' or
    '' when nothing ran or nothing could be read).
    """

    headline: str
    detail: str
    tone: str


@dataclass
class NextStep:
    """
    Where a state can go: the state it goes to, what sends it there (a Choice rule, 'Default', a Catch's errors, ''
    for its Next) and how ('next', 'choice', 'catch').
    """

    target: str
    label: str = ""
    kind: str = "next"


@dataclass
class StateLine:
    """
    One state as the page's panel shows it: its type and the console's line for it (`kind`), what it does in a few
    words, the Lambda function or state machine it calls, the state it's drawn in (`parent`, '' at the top), where
    it goes next, whether the workflow can end there, its Retry and Catch rules in words, its time limits, a Map's
    concurrency, how it and what it calls limit each other (`limits`, each a sentence), its tone ('warn' when the
    definition risks something there) and why in a few words, its own Amazon States Language (`source`),
    the lines it takes up in the whole definition's text (`first_line` to `last_line`, 0 when it isn't there) and
    everything it calls (`calls`), whatever the service.
    """

    name: str
    type: str
    kind: str
    does: str
    parent: str = ""
    depth: int = 0
    function: str = ""
    child: str = ""
    next: list[NextStep] = field(default_factory=list)
    ends: bool = False
    retries: list[str] = field(default_factory=list)
    catches: list[str] = field(default_factory=list)
    timeout: int | None = None
    heartbeat: int | None = None
    comment: str = ""
    max_concurrency: int | None = None
    distributed: bool = False
    limits: list[str] = field(default_factory=list)
    tone: str = ""
    why: str = ""
    source: str = ""
    first_line: int = 0
    last_line: int = 0
    calls: list[Callee] = field(default_factory=list)


@dataclass
class MachineDay:
    """
    One UTC day ('2026-12-04'): executions started, and the ones that failed, timed out or were aborted.
    """

    day: str
    started: int
    unsuccessful: int


@dataclass
class MachineOverview:
    """
    Everything the page's Overview says about a state machine, from its definition and its numbers.
    """

    verdict: MachineVerdict
    passing: list[str]
    days: list[MachineDay]
    states: list[StateLine]
    findings: list[Finding]


def _window(numbers: MachineNumbers) -> str:
    return last_days(numbers.days, numbers.until)


def _outcomes(numbers: MachineNumbers) -> str:
    parts = [f"{numbers.failed:,} failed" if numbers.failed else "",
             f"{numbers.timed_out:,} timed out" if numbers.timed_out else "",
             f"{numbers.aborted:,} aborted" if numbers.aborted else ""]
    return ", ".join(part for part in parts if part)


def _jump(numbers: MachineNumbers) -> tuple[str, str]:
    """
    ('most of them since 10 Nov', '9 a day since, up from 2') when failures jumped on one day of the window, else ('', '').
    """
    jump = failure_jump(daily_counts(numbers))
    if jump is None:
        return "", ""
    return (f"most of them since {day_label(jump.day)}",
            f"{jump.per_day_after:.0f} a day since, up from {jump.per_day_before:.0f}")


def _average_words(numbers: MachineNumbers) -> str:
    return f"{_duration(numbers.avg_ms / 1000)} on average" if numbers.avg_ms else ""


def _failing_verdict(machine: StateMachine, numbers: MachineNumbers) -> MachineVerdict:
    rate = numbers.failure_rate
    tone = "bad" if rate >= FAILURE_RATE_WARN or numbers.timed_out else "warn"
    headline = f"{rate:.1%} of its executions didn't succeed in {_window(numbers)}"
    since, pace = _jump(numbers)
    if since:
        headline += f", {since}"
    facts = [f"{numbers.unsuccessful:,} of {numbers.started:,}: {_outcomes(numbers)}"]
    if pace:
        facts.append(pace)
    if not machine.has_executions:
        facts.append("an Express workflow with logging off keeps no record of which state they stopped at")
    return MachineVerdict(headline, " · ".join(facts), tone)


def _warning_count(findings: list[Finding]) -> int:
    return sum(1 for level, _ in findings if level == "warn")


def _quiet_verdict(machine: StateMachine, numbers: MachineNumbers | None,
                   findings: list[Finding]) -> MachineVerdict | None:
    """
    The verdict when its numbers can't say how it's doing: they weren't read, or nothing started.
    """
    warnings = _warning_count(findings)
    tone = "warn" if warnings else ""
    risks = f" Its definition has {_plural(warnings, 'risk')} to fix." if warnings else ""
    if numbers is None:
        return MachineVerdict("Its executions couldn't be counted",
                              "CloudWatch's AWS/States numbers need cloudwatch:GetMetricData; its definition is still "
                              f"checked below.{risks}", tone)
    if not numbers.started:
        return MachineVerdict(f"Not started in {_window(numbers)}",
                              f"Nothing ran, so nothing failed; its definition is still checked below.{risks}", tone)
    return None


def machine_verdict(machine: StateMachine, numbers: MachineNumbers | None, findings: list[Finding]) -> MachineVerdict:
    """
    The verdict, worst first: executions that didn't succeed, starts that were throttled, risks in the definition,
    else every execution succeeded. `findings` are machine_findings(machine, numbers).
    """
    quiet = _quiet_verdict(machine, numbers, findings)
    if quiet is not None or numbers is None:
        return quiet or MachineVerdict("", "", "")
    if numbers.unsuccessful:
        return _failing_verdict(machine, numbers)
    facts = " · ".join(part for part in [f"{numbers.started:,} executions", _average_words(numbers)] if part)
    if numbers.throttled:
        return MachineVerdict(f"Starting it was throttled {numbers.throttled:,} times in {_window(numbers)}",
                              f"{facts}; the throttled starts never ran unless the caller retried", "warn")
    warnings = _warning_count(findings)
    if warnings:
        return MachineVerdict(f"Every execution succeeded, but its definition has {_plural(warnings, 'risk')} "
                              "to fix", facts, "warn")
    return MachineVerdict(f"Every one of its {numbers.started:,} executions succeeded in {_window(numbers)}",
                          facts, "ok")


def _number_checks(numbers: MachineNumbers | None) -> list[str]:
    if numbers is None or not numbers.started:
        return []
    checks = []
    if not numbers.unsuccessful:
        checks.append(f"No execution failed, timed out or was aborted in {_window(numbers)}")
    if not numbers.throttled:
        checks.append("No start was throttled")
    return checks


def _limit_checks(limits: list[StateLimit]) -> list[str]:
    fits = [limit for limit in limits if limit.tone == "ok"]
    clashes = [limit for limit in limits if limit.tone == "warn"]
    if not fits or clashes:
        return []
    return ["Its states wait long enough for the functions and state machines they call"]


def passing_checks(machine: StateMachine, numbers: MachineNumbers | None) -> list[str]:
    """
    The checks it passed, in plain words: its numbers, its retries and timeouts, its logging and tracing, and its
    states' limits against what they call.
    """
    checks = _number_checks(numbers)
    if any(state.function for state in machine.states) and not unretried_lambda_states(machine):
        checks.append("Every Lambda task retries Lambda's own errors")
    if any(state.waits_for_callback for state in machine.states) and not unbounded_waits(machine):
        checks.append("Every wait for a callback has a timeout")
    if machine.log_level != "OFF":
        checks.append(f"Logging is on ({machine.log_level.lower()} events)")
    if machine.tracing:
        checks.append("X-Ray tracing is on")
    return checks + _limit_checks(state_limits(machine))


def machine_days(numbers: MachineNumbers | None) -> list[MachineDay]:
    """
    Each UTC day of the window, oldest first, as CloudWatch's daily numbers count them.
    """
    return [MachineDay(day.day.isoformat(), day.started, day.unsuccessful) for day in daily_counts(numbers)]


def _walk_states(states: dict[str, Any], found: dict[str, dict[str, Any]]) -> None:
    for name, state in states.items():
        if not isinstance(state, dict):
            continue
        found.setdefault(name, state)
        for key in INNER_KEYS:
            inner = state.get(key)
            if isinstance(inner, dict) and isinstance(inner.get("States"), dict):
                _walk_states(inner["States"], found)
        for branch in state.get("Branches") or []:
            if isinstance(branch, dict) and isinstance(branch.get("States"), dict):
                _walk_states(branch["States"], found)


def state_sources(definition: str) -> dict[str, str]:
    """
    Each state's own Amazon States Language, pretty-printed, by name (the states inside a Map or Parallel too, its
    nested States left out of the Map's or Parallel's own); {} for a definition that isn't JSON.
    """
    try:
        parsed = json.loads(definition) if definition else {}
    except ValueError:
        return {}
    found: dict[str, dict[str, Any]] = {}
    if isinstance(parsed, dict) and isinstance(parsed.get("States"), dict):
        _walk_states(parsed["States"], found)
    return {name: pretty_json(_without_inner(state)) for name, state in found.items()}


def _without_inner(state: dict[str, Any]) -> dict[str, Any]:
    """
    A Map's or Parallel's state with the states nested in it shortened to their names (each has a panel of its own).
    """
    shown = dict(state)
    for key in INNER_KEYS:
        inner = shown.get(key)
        if isinstance(inner, dict) and isinstance(inner.get("States"), dict):
            shown[key] = {**inner, "States": sorted(inner["States"])}
    if isinstance(shown.get("Branches"), list):
        shown["Branches"] = [{**branch, "States": sorted(branch.get("States") or {})} if isinstance(branch, dict)
                             else branch for branch in shown["Branches"]]
    return shown


def _next_steps(state: StateDef) -> list[NextStep]:
    caught = {catch.get("Next"): ", ".join(catch.get("ErrorEquals") or ["?"]) for catch in state.catches}
    steps = []
    for target in state.next:
        if target in caught:
            steps.append(NextStep(target, caught[target], "catch"))
        elif state.type == "Choice":
            steps.append(NextStep(target, state.labels.get(target, ""), "choice"))
        else:
            steps.append(NextStep(target, state.labels.get(target, "")))
    return steps


def _risks(machine: StateMachine, limits: list[StateLimit]) -> dict[str, tuple[str, str]]:
    """
    The states the definition risks something at (name -> (tone, why in a few words)).
    """
    risks: dict[str, tuple[str, str]] = {}
    for state in unretried_lambda_states(machine):
        risks[state.name] = ("warn", "No retry for Lambda's own errors")
    for state in unbounded_waits(machine):
        risks[state.name] = ("warn", "Waits for a callback with no timeout")
    for limit in limits:
        if limit.tone == "warn":
            risks[limit.state] = ("warn", f"{limit.rule}, against {limit.setting}")
    return risks


def _parent(state: StateDef) -> str:
    parts = state.path.split(PATH_SEPARATOR) if state.path else []
    return parts[-2] if len(parts) > 1 else ""


def state_lines(machine: StateMachine) -> list[StateLine]:
    """
    Every state as the page's panel shows it, in the order the definition lists them.
    """
    limits = state_limits(machine)
    risks = _risks(machine, limits)
    sources = state_sources(machine.definition)
    spans = state_spans(machine.definition)
    lines = []
    for state in machine.states:
        does = resource_label(state)
        tone, why = risks.get(state.name, ("", ""))
        span = spans.get(state.name, LineSpan(0, 0))
        lines.append(StateLine(
            name=state.name, type=state.type, kind=kind_text(state), does="" if does == state.type else does,
            parent=_parent(state), depth=state.depth, function=state.function, child=state.child,
            next=_next_steps(state), ends=state.end or state.type in ("Succeed", "Fail"),
            retries=[part for part in retry_label(state).split("; ") if part],
            catches=[part for part in catch_label(state).split("; ") if part], timeout=state.timeout,
            heartbeat=state.heartbeat, comment=state.comment, max_concurrency=state.max_concurrency,
            distributed=state.distributed,
            limits=[f"{limit.effect} {limit.fix}".strip() for limit in limits if limit.state == state.name],
            tone=tone, why=why, source=sources.get(state.name, ""),
            first_line=span.first, last_line=span.last,
            calls=located(state.calls, machine.arn),
        ))
    return lines


def machine_overview(machine: StateMachine, numbers: MachineNumbers | None) -> MachineOverview:
    """
    A state machine's page, worked out once: its findings, its verdict from them and its numbers, the checks it
    passed, its days and its states.
    """
    findings = machine_findings(machine, numbers)
    return MachineOverview(
        verdict=machine_verdict(machine, numbers, findings),
        passing=passing_checks(machine, numbers),
        days=machine_days(numbers),
        states=state_lines(machine),
        findings=findings,
    )
