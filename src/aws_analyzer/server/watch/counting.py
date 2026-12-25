"""
"Tell me when its next 50 calls have worked", for the kinds whose things run and either work or don't: counts the runs
since it was asked for, a minute at a time from CloudWatch, until enough worked in a row or one failed.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from ..._kit.fmt import _plural, _utcnow
from .model import CHART_MINUTES, MINUTE, Found, Seen
from .waits import Begun, Checked, WaitKind

SETTLED_MINUTES = 2


@dataclass(frozen=True)
class Counted:
    """
    What is counted: the metric's key of what ran, the one of what failed, what one is called ('call') and what a good
    one did ('worked').
    """

    ran: str
    failed: str
    noun: str
    good: str = "worked"


def _begin_counting(_core: Any, _found: Found, _about: str) -> Begun:
    """
    Counts from the next whole minute, so none from before the asking is among them.
    """
    this_minute = _utcnow().replace(second=0, microsecond=0)
    return Begun({"from": (this_minute + MINUTE).isoformat(), "worked": 0})


def check_counted(seen: Seen, state: dict[str, Any], wanted: int, counted: Counted) -> Checked:
    """
    Whether `wanted` in a row worked since it was asked for: over with the first that fails too, which is what
    someone who waits for good ones wants to know. A minute counts once it's SETTLED_MINUTES old, when CloudWatch has
    all of it. Minutes nobody read (the server was off for over an hour) start the count again.
    """
    if seen.series_from is None:
        return Checked(state, "Counting from now")
    start, worked = datetime.fromisoformat(state["from"]), float(state["worked"])
    if start < seen.series_from:
        start, worked = seen.series_from, 0.0
    settled = seen.now - (SETTLED_MINUTES + 1) * MINUTE
    wrong = seen.values(counted.failed) or [0.0] * CHART_MINUTES
    for place, (ran, failed) in enumerate(zip(seen.values(counted.ran), wrong)):
        minute = seen.series_from + place * MINUTE
        if minute < start or minute > settled:
            continue
        worked += ran - failed
        if failed:
            says = f"{_plural(round(failed), counted.noun)} failed, {worked:,.0f} worked since you asked"
            return Checked(state, says, is_done=True, is_bad=True)
        start = minute + MINUTE
    now = {"from": start.isoformat(), "worked": worked}
    if worked >= wanted:
        return Checked(now, f"{worked:,.0f} {counted.noun}s in a row {counted.good}", is_done=True)
    return Checked(now, f"{worked:,.0f} of {wanted} so far, none failed" if worked else "None counted yet")


def worked_wait(wanted: int, counted: Counted) -> WaitKind:
    """
    "Tell me when its next `wanted` calls have worked".
    """
    return WaitKind(f"worked_{wanted}", f"its next {wanted} {counted.noun}s have {counted.good}", _begin_counting,
                    lambda _core, seen, state: check_counted(seen, state, wanted, counted))
