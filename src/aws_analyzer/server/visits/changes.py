"""
Two looks at a service compared: what broke, got worse, eased or cleared, and whether it costs more. No AWS call.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .looks import LEVELS, Cost, Look, Problem

BROKE = "broke"
WORSE = "worse"
COSTS_MORE = "costs_more"
EASED = "eased"
CLEARED = "cleared"
COSTS_LESS = "costs_less"
ORDER = (BROKE, WORSE, COSTS_MORE, EASED, CLEARED, COSTS_LESS)

LEAST_COST_CHANGE = 1.0
LEAST_COST_SHARE = 0.2


@dataclass(frozen=True)
class Change:
    """
    One thing that's different: which of ORDER it is, what it says, the thing it's about ('' when the sentence names
    it), and how bad it is now, or was when it's gone.
    """

    what: str
    says: str
    target: str = ""
    level: str = "info"


@dataclass(frozen=True)
class SinceThen:
    """
    What changed in a service since an earlier look at it: when that was, the changes worst first, and how many
    problems are as they were. `is_whole` is False when a part couldn't be read this time, so what cleared isn't known.
    """

    since: datetime
    changes: list[Change] = field(default_factory=list)
    unchanged: int = 0
    is_whole: bool = True


def _needs_you(problem: Problem | None) -> bool:
    return problem is not None and problem.level != "info"


def _problem_change(before: Problem | None, now: Problem | None) -> str:
    """
    Which change a problem's level went through, '' for none. A remark ('info') coming or going isn't one.
    """
    if not _needs_you(before):
        return BROKE if _needs_you(now) else ""
    if now is None:
        return CLEARED
    step = LEVELS.index(now.level) - LEVELS.index(before.level)
    return WORSE if step > 0 else EASED if step < 0 else ""


def _cost_change(before: Cost | None, now: Cost | None) -> Change | None:
    """
    A cost that moved by at least LEAST_COST_SHARE and LEAST_COST_CHANGE; None when either look has none.
    """
    if before is None or now is None or before.label != now.label:
        return None
    moved = now.amount - before.amount
    if abs(moved) < max(LEAST_COST_CHANGE, before.amount * LEAST_COST_SHARE):
        return None
    says = f"{now.label}: ${now.amount:,.2f}, was ${before.amount:,.2f}"
    return Change(COSTS_MORE if moved > 0 else COSTS_LESS, says)


def compare_looks(before: Look, now: Look, since: datetime) -> SinceThen:
    """
    What changed between two looks at a service, `since` being when the earlier one was taken. A problem that's gone
    has cleared only when this look could read everything.
    """
    changes = []
    unchanged = 0
    for key in dict.fromkeys([*now.problems, *before.problems]):
        was, is_now = before.problems.get(key), now.problems.get(key)
        if is_now is None and not now.is_whole:
            continue
        what = _problem_change(was, is_now)
        shown = is_now or was
        if what and shown is not None:
            changes.append(Change(what, shown.headline, shown.target, shown.level))
        unchanged += not what and _needs_you(is_now)

    cost = _cost_change(before.cost, now.cost)
    changes += [cost] if cost else []
    changes.sort(key=lambda change: (ORDER.index(change.what), -LEVELS.index(change.level)))
    return SinceThen(since, changes, unchanged, now.is_whole)
