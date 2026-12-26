"""
Answers to what someone asks next about a region's logs, pure: whether a problem is still happening, where to look
first, what the logs' bill is really for and what a retention would delete. A sentence that answers the question, then
the facts it rests on. A search without an error has none.
"""

from __future__ import annotations

from datetime import datetime

from ..._kit.answers import COST, QuickAnswer
from ..._kit.fmt import _fmt_dt, _plural, human_money, human_size
from ..._kit.text import _clip
from ..helpers import short_name
from ..models import LogGroup
from .groups import SUGGESTED_DAYS, ingestion_cost, retention_command, storage_cost
from .story import GOING, ONCE, STOPPED, LineKind, Totals, kind_state

GOING_ON = "Is it still happening?"
WHERE = "Where do I look first?"
KEEPING = "What does a retention delete?"
_SHOWN = 3
_CHARS = 90
_WORTH_ASKING = 1.0


def _times(count: int) -> str:
    return "once" if count == 1 else f"{count:,} times"


def _state_point(kind: LineKind, state: str) -> str:
    last = _fmt_dt(kind.last, zone=True)
    words = {GOING: f"still being written, last at {last}", STOPPED: f"stopped, last at {last}", ONCE: f"at {last}"}
    return f"{_clip(kind.headline, _CHARS)}: {_times(kind.count)}, {words[state]}."


def going_on_answer(totals: Totals, start: datetime, end: datetime) -> QuickAnswer | None:
    """
    Whether errors were still being written as the window ended, a problem at a time.
    """
    if not totals.problems:
        return None
    states = [(kind, kind_state(kind, start, end)) for kind in totals.problems]
    going = [kind for kind, state in states if state == GOING]
    shown = sorted(states, key=lambda pair: pair[1] != GOING)[:_SHOWN]
    points = [_state_point(kind, state) for kind, state in shown]
    if going:
        many = f"{len(going)} of the {len(states)} problems were" if len(states) > 1 else "it was"
        return QuickAnswer(GOING_ON, f"Yes: {many} still being written as this window ended.", points, "bad")
    if all(state == ONCE for _, state in states):
        return QuickAnswer(GOING_ON, "I can't tell yet: each was written only once.",
                           [*points, "Turn on Live to see whether it comes back."], "warn")
    points.append("Quiet may also mean that nothing has run since, so check that something did.")
    return QuickAnswer(GOING_ON, "It doesn't look like it: none has been written for longer than it usually takes.",
                       points, "ok")


def where_answer(totals: Totals, start: datetime, end: datetime) -> QuickAnswer | None:
    """
    The problem to open first: the one still going that's repeated most, else the most repeated.
    """
    if not totals.problems:
        return None
    going = [kind for kind in totals.problems if kind_state(kind, start, end) == GOING]
    first = (going or totals.problems)[0]
    group = max(first.groups, key=lambda name: first.groups[name])
    points = [f"It says: {_clip(first.headline, _CHARS)}."]
    if totals.errors > 1:
        points.append(f"That's {first.count:,} of the {totals.errors:,} error lines"
                      f"{', and it is still going' if going else ''}.")
    if len(first.groups) > 1:
        points.append(f"{_plural(len(first.groups), 'log group')} wrote the same words, so one failure may be passed "
                      "along: the first to write it is the likelier source.")
    points.append("Open one of its lines and follow its request: what happened just before says more than the error.")
    return QuickAnswer(WHERE, f"In {short_name(group)}.", points, "bad")


def lines_answers(totals: Totals, start: datetime, end: datetime) -> list[QuickAnswer | None]:
    """
    What Nim can say about a search's errors.
    """
    return [going_on_answer(totals, start, end), where_answer(totals, start, end)]


def cost_answer(groups: list[LogGroup], prices: dict[str, float] | None = None) -> QuickAnswer | None:
    """
    Whether the bill is for writing lines or for keeping them, which a retention changes only the second of. None until
    a week of what was written is read, or for a small bill.
    """
    written = {group.name: cost for group in groups if (cost := ingestion_cost(group, prices)) is not None}
    if not written:
        return None
    writing, keeping = sum(written.values()), sum(storage_cost(group, prices) for group in groups)
    total = writing + keeping
    if total < _WORTH_ASKING:
        return None
    top = max(written, key=lambda name: written[name])
    parts = f"{human_money(writing)} a month to write them, {human_money(keeping)} to keep them."
    if keeping > writing:
        return QuickAnswer(COST, "Mostly for keeping old lines, not for writing new ones.",
                           [parts, "A retention brings that down: old lines go, and what's written costs the same."],
                           "warn")
    return QuickAnswer(COST, "Mostly for writing lines, so keeping them for less time won't change much.",
                       [parts, f"{short_name(top)} writes the most: {human_money(written[top])} of it a month.",
                        "To bring it down, write less: INFO instead of DEBUG, and one line per request instead of ten."],
                       "")


def keeping_answer(groups: list[LogGroup], prices: dict[str, float] | None = None) -> QuickAnswer | None:
    """
    What setting a retention does to the log groups that keep every line for ever.
    """
    forever = sorted((group for group in groups if group.retention_days is None and group.stored_bytes),
                     key=lambda group: -group.stored_bytes)
    if not forever:
        return None
    kept, cost = sum(group.stored_bytes for group in forever), sum(storage_cost(group, prices) for group in forever)
    price = f", for {human_money(cost)} a month" if cost >= _WORTH_ASKING else ""
    return QuickAnswer(KEEPING, "Every line older than it, for good, and nothing newer.",
                       [f"{_plural(len(forever), 'log group')} without one {'keeps' if len(forever) == 1 else 'keep'} "
                        f"{human_size(kept)}{price}, and it only grows.",
                        "AWS takes up to three days to delete them after you set it. Copy out anything you must keep "
                        "first, for an audit for example.",
                        f"The largest, {forever[0].label}, at {SUGGESTED_DAYS} days: {retention_command(forever[0].name)}"],
                       "warn")


def groups_answers(groups: list[LogGroup], prices: dict[str, float] | None = None) -> list[QuickAnswer | None]:
    """
    What Nim can say about what a region's logs cost.
    """
    return [cost_answer(groups, prices), keeping_answer(groups, prices)]
