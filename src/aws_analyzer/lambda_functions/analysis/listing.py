"""
What a list of functions says about each one, from what an Overview has read so far: its health as one tone (the dot
in front of its name), the warning its line leads with, its calls a day for a trend, and where it goes in a "problems
first" order; and about them all, how many are on a runtime past or near its end of support. Pure: the explorer
window's Functions tab and the web page's function list both draw from it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import NamedTuple

from ..._kit.days import day_end, over_days
from ..._kit.fmt import _plural
from ..helpers import ENDING_SOON_DAYS
from ..models import Function, FunctionMetrics, RuntimeStatus
from .findings import _errors_level, _runtime_findings

TREND_DAYS = 14
SECONDS_A_DAY = 86400
_TONE_RANKS = {"bad": 3, "warn": 2}


def trend_days(m: FunctionMetrics | None, now: datetime) -> list[tuple[float, float]]:
    """
    (calls, failed calls) for each UTC day of the window, its last TREND_DAYS at most, oldest first, 0 for a day without
    calls; [] when CloudWatch's numbers aren't daily ones.
    """
    if m is None or m.period < SECONDS_A_DAY:
        return []
    by_day = {usage.start.astimezone(timezone.utc).date(): usage for usage in m.daily}
    last = day_end(m.until, now) - timedelta(days=1)
    count = min(TREND_DAYS, max(1, math.ceil(m.days - 1e-6)))
    days = []
    for back in range(count - 1, -1, -1):
        usage = by_day.get((last - timedelta(days=back)).date())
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


ENDED_STATES = ("deprecated", "blocked")
ENDING_STATE = "ending"


class RuntimeLine(NamedTuple):
    """
    One function as the runtime notice counts it: its name, where its runtime stands, and its calls in the window read
    (None before CloudWatch's numbers are in).
    """

    name: str
    status: RuntimeStatus
    calls: float | None


@dataclass
class RuntimeNotice:
    """
    What a list says at its top about its functions' runtimes: `headline` and `detail` in words, `tone` ('bad' when one
    can no longer be updated, else 'warn'), how many are on a runtime past end of support (`ended`) or within
    ENDING_SOON_DAYS of it (`ending`) of `total`, how many Lambda already won't update (`blocked`), the first day it
    stops updating one of the rest (`blocks_updates`), and the busiest of them with the runtime to move it to.
    """

    tone: str
    headline: str
    detail: str
    ended: int
    ending: int
    total: int
    blocked: int
    blocks_updates: date | None
    busiest: str
    busiest_calls: float | None
    move_to: str


def _notice_headline(ended: int, ending: int, total: int) -> str:
    """
    '3 of 5 functions are on a runtime past end of support', or about the ones whose support ends soon when none has
    ended.
    """
    if ended:
        verb = "is" if ended == 1 else "are"
        return f"{ended} of {_plural(total, 'function')} {verb} on a runtime past end of support"
    verb = "is" if ending == 1 else "are"
    return (f"{ending} of {_plural(total, 'function')} {verb} on a runtime that loses support within "
            f"{ENDING_SOON_DAYS} days")


def _first_block(old: list[RuntimeLine], today: date) -> date | None:
    """
    The first day from `today` on that Lambda stops updating one of `old`, None when it has stopped for each already or
    no day is known.
    """
    coming = []
    for line in old:
        day = line.status.block_update
        if day is not None and day >= today:
            coming.append(day)
    return min(coming, default=None)


def _busiest(old: list[RuntimeLine]) -> RuntimeLine | None:
    """
    The one of `old` with the most calls, None before the numbers are read or when none was called.
    """
    called = [line for line in old if line.calls]
    return max(called, key=lambda line: line.calls or 0.0, default=None)


def _notice_detail(notice: RuntimeNotice, window: str) -> str:
    """
    The sentences under the headline: the ones ending soon besides the ended, the ones Lambda already won't update,
    when it stops updating the rest, and the busiest one with the runtime to move it to.
    """
    sentences = []
    if notice.ended and notice.ending:
        sentences.append(f"{notice.ending} more lose support within {ENDING_SOON_DAYS} days.")
    if notice.blocked:
        verb, still = ("is", "it runs") if notice.blocked == 1 else ("are", "they run")
        sentences.append(f"{notice.blocked} {verb} already blocked from updates: {still}, but can't be changed.")
    if notice.blocks_updates:
        sentences.append(f"Lambda blocks updates to them from {notice.blocks_updates.isoformat()}.")
    if notice.busiest:
        target = notice.move_to or "a supported runtime"
        sentences.append(f"Start with {notice.busiest}, the busiest ({notice.busiest_calls or 0:,.0f} calls in "
                         f"{window}): move it to {target}.")
    return " ".join(sentences)


def runtime_notice(lines: list[RuntimeLine], *, today: date, days: int,
                   until: date | None = None) -> RuntimeNotice | None:
    """
    What a list of functions says about their runtimes as a whole: how many are past or near end of support, when
    Lambda stops updating them, and which to move first. None when none is.
    """
    old = [line for line in lines if line.status.state in (*ENDED_STATES, ENDING_STATE)]
    if not old:
        return None

    ended = sum(1 for line in old if line.status.state in ENDED_STATES)
    blocked = sum(1 for line in old if line.status.state == "blocked")
    ending = len(old) - ended
    blocks_updates = _first_block(old, today)
    busiest = _busiest(old)

    notice = RuntimeNotice(
        tone="bad" if blocked else "warn", headline=_notice_headline(ended, ending, len(lines)), detail="",
        ended=ended, ending=ending, total=len(lines), blocked=blocked, blocks_updates=blocks_updates,
        busiest=busiest.name if busiest else "", busiest_calls=busiest.calls if busiest else None,
        move_to=(busiest.status.upgrade or "") if busiest else "",
    )
    notice.detail = _notice_detail(notice, over_days(days, until))
    return notice
