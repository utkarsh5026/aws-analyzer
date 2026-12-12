"""
What a list of state machines says about each one, from what has been read so far: the findings its line can know
(its numbers, its logging and its definition), its health as one tone (the dot in front of its name), the warning its
line leads with, its executions a day for a trend, and where it goes in a "problems first" order. Pure: the web page's
state machine list draws from it, as Lambda's function list draws from lambda_functions/analysis/listing.py.
"""

from __future__ import annotations

from ..models import MachineNumbers, StateMachine
from .findings import (
    FAILURE_RATE_WARN, Finding, definition_findings, idle_findings, logging_findings, numbers_findings,
)
from .trend import daily_counts

_TONE_RANKS = {"bad": 3, "warn": 2}


def listed_findings(machine: StateMachine, numbers: MachineNumbers | None) -> list[Finding]:
    """
    What a state machine's line knows to say from its description and its CloudWatch numbers (None before they're
    read), the warnings first: what the numbers say, that it wasn't started, its logging and its definition. How its
    states' limits meet the Lambda functions they call takes reading those functions, so it's left to its page.
    """
    found = (numbers_findings(machine, numbers) + idle_findings(machine, numbers) + logging_findings(machine)
             + definition_findings(machine))
    return sorted(found, key=lambda finding: finding[0] != "warn")


def is_failing(numbers: MachineNumbers | None) -> bool:
    """
    Whether its executions fail often enough to act on: at least FAILURE_RATE_WARN of them didn't succeed, or one
    timed out (the level numbers_findings warns at).
    """
    if numbers is None or not numbers.unsuccessful:
        return False
    return numbers.failure_rate >= FAILURE_RATE_WARN or bool(numbers.timed_out)


def machine_tone(machine: StateMachine, numbers: MachineNumbers | None, found: list[Finding]) -> str:
    """
    A state machine's health as one tone: 'bad' (its executions fail often enough to act on, or it couldn't be
    described), 'warn' (a warning), 'ok', 'idle' (not started in the window) or '' (CloudWatch's numbers not read
    yet).
    """
    if is_failing(numbers) or "describe" in machine.errors:
        return "bad"
    if any(level == "warn" for level, _ in found):
        return "warn"
    if numbers is None:
        return ""
    return "ok" if numbers.started else "idle"


def leading_warning(found: list[Finding]) -> str:
    """
    The warning a state machine's line leads with: its first, or '' when it has none (listed_findings puts what its
    numbers say first, so a failing one's line says why its dot is red).
    """
    return next((message for level, message in found if level == "warn"), "")


def trend_days(numbers: MachineNumbers | None) -> list[tuple[int, int]]:
    """
    (executions started, executions that didn't succeed) for each UTC day of the window, oldest first; [] before
    CloudWatch's numbers are read.
    """
    return [(day.started, day.unsuccessful) for day in daily_counts(numbers)]


def problem_rank(tone: str, warnings: int, numbers: MachineNumbers | None) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a state machine: failing, then warned, then the most warnings,
    executions that didn't succeed and executions started (one whose numbers aren't read yet last among its tone).
    """
    started = float(numbers.started) if numbers is not None else -1.0
    unsuccessful = float(numbers.unsuccessful) if numbers is not None else 0.0
    return (_TONE_RANKS.get(tone, 0), warnings, unsuccessful, started)
