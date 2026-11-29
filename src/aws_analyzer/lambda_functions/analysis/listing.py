"""
What a list of functions says about each one, from what an Overview has read so far: its health as one tone (the dot
in front of its name), the warning its line leads with, its calls a day for a trend, and where it goes in a "problems
first" order. Pure: the explorer window's Functions tab and the web page's function list both draw from it.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from ..helpers import _midnight
from ..models import Function, FunctionMetrics, RuntimeStatus
from .findings import _errors_level, _runtime_findings

TREND_DAYS = 14
SECONDS_A_DAY = 86400
_TONE_RANKS = {"bad": 3, "warn": 2}


def trend_days(m: FunctionMetrics | None, now: datetime) -> list[tuple[float, float]]:
    """
    (calls, failed calls) for each of the last TREND_DAYS UTC days, oldest first, 0 for a day without calls; [] when
    CloudWatch's numbers aren't daily ones.
    """
    if m is None or m.period < SECONDS_A_DAY:
        return []
    by_day = {usage.start.astimezone(timezone.utc).date(): usage for usage in m.daily}
    today = _midnight(now)
    days = []
    for back in range(TREND_DAYS - 1, -1, -1):
        usage = by_day.get((today - timedelta(days=back)).date())
        days.append((usage.invocations, usage.errors) if usage is not None else (0.0, 0.0))
    return days


def function_tone(fn: Function, m: FunctionMetrics | None, found: list[tuple[str, str]], now: datetime) -> str:
    """
    A function's health as one tone: 'bad' (its calls fail often enough to act on, it can't run, or it may not run
    at all), 'warn' (a warning), 'ok', 'idle' (not called) or '' (CloudWatch's numbers not read yet).
    """
    cannot_run = fn.state == "Failed" or fn.last_update == "Failed" or fn.reserved_concurrency == 0
    if _errors_level(m, now) == "warn" or cannot_run:
        return "bad"
    if any(level == "warn" for level, _ in found):
        return "warn"
    if m is None:
        return ""
    return "ok" if m.invocations else "idle"


def leading_warning(fn: Function, m: FunctionMetrics | None, status: RuntimeStatus, found: list[tuple[str, str]],
                    now: datetime) -> str:
    """
    The warning a function's line in a list leads with: its first, or '' when it has none. When its calls fail often
    enough to act on, that comes before an old runtime, so the line says why its dot is red.
    """
    warnings = [message for level, message in found if level == "warn"]
    if _errors_level(m, now) == "warn":
        about_runtime = {message for _, message in _runtime_findings(fn, status)}
        warnings = [message for message in warnings if message not in about_runtime] or warnings
    return warnings[0] if warnings else ""


def problem_rank(tone: str, warnings: int, m: FunctionMetrics | None) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a function: failing, then warned, then the most warnings, failed calls
    and calls (a function whose numbers aren't read yet last among its tone).
    """
    calls = m.invocations if m is not None else -1.0
    failed = m.errors if m is not None else 0.0
    return (_TONE_RANKS.get(tone, 0), warnings, failed, calls)
