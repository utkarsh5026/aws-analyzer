"""
The watched things put side by side on one clock: when each one's trouble began, which went first, and every line of
minutes moved onto the same hour. Pure.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..._kit.fmt import _plural
from .alerts import RECOVERED, STARTED
from .failing import CLEAN_RUNS
from .model import BAD, CHART_MINUTES, MINUTE, Event, Mark, Reading, Tile

NAMED_AT_MOST = 3


@dataclass(frozen=True)
class Began:
    """
    When a thing's trouble began. `is_older` says it was there already at the start of the hour known, so it began
    then or before.
    """

    at: datetime
    is_older: bool = False


@dataclass
class Clock:
    """
    The hour every lane is drawn on, from `since`, CHART_MINUTES minutes long.
    """

    since: datetime
    events: Sequence[Event] = field(default_factory=tuple)

    def holds(self, moment: datetime | None) -> bool:
        return moment is not None and self.since <= moment < self.since + CHART_MINUTES * MINUTE

    def moved(self, values: Sequence[float | None], since: datetime | None) -> list[float | None]:
        """
        A line of minutes that starts at `since`, as this clock's minutes: the ones before it are dropped, the ones
        not read yet are None.
        """
        behind = 0 if since is None else max(0, round((self.since - since) / MINUTE))
        kept = list(values[behind:])
        return kept + [None] * (len(values) - len(kept))

    def marks(self, tile_id: str, changed: datetime | None) -> list[Mark]:
        """
        What happened to a thing within the hour: it was changed, it started failing, it recovered, in order.
        """
        marks = [Mark(event.what, event.at, event.says) for event in self.events
                 if event.tile_id == tile_id and self.holds(event.at)]
        if self.holds(changed):
            marks.append(Mark("changed", changed, "Its code or settings were changed"))
        return sorted(marks, key=lambda mark: mark.at)


def failing_since(ran: Sequence[float | None], failed: Sequence[float], since: datetime) -> Began | None:
    """
    The first minute of the trouble there is now: back from the last minute with a failure, until CLEAN_RUNS worked in
    between (what counts as recovered in failing.py). Runs, not minutes: one that's called four times an hour and
    always fails has been failing the whole hour. None when no minute has a failure.
    """
    first, worked = None, 0.0
    for place in reversed(range(len(failed))):
        if failed[place]:
            first, worked = place, 0.0
            continue
        worked += ran[place] or 0.0
        if first is not None and worked >= CLEAN_RUNS:
            return Began(since + first * MINUTE)
    return None if first is None else Began(since + first * MINUTE, is_older=True)


def trouble_began(reading: Reading, since: datetime | None, tile_id: str, events: Sequence[Event]) -> Began | None:
    """
    When a failing thing began to fail: by the minutes with failures in its chart, else by when Watch saw it start.
    None when it isn't failing, or when it was failing already the first time it was read.
    """
    if reading.state != BAD:
        return None
    chart = reading.chart
    by_minute = failing_since(chart.values, chart.bad, since) if chart is not None and since is not None else None
    if by_minute is not None:
        return by_minute
    started = [event.at for event in events if event.tile_id == tile_id and event.what == STARTED]
    return Began(started[-1]) if started else None


def _ago(began: datetime, now: datetime, *, is_older: bool = False) -> str:
    minutes = max(0, round((now - began) / MINUTE))
    if is_older:
        return f"at least {_plural(minutes, 'minute')} ago"
    return f"{_plural(minutes, 'minute')} ago" if minutes else "just now"


def _others_words(tiles: Sequence[Tile]) -> str:
    """
    What the things that aren't failing say, '' when one of them is worth a look or wasn't read.
    """
    others = [tile for tile in tiles if tile.reading.state != BAD]
    if not others or any(tile.reading.state not in ("ok", "quiet") for tile in others):
        return ""
    return " The other one is fine." if len(others) == 1 else f" The other {len(others)} are fine."


def _followed(first: Tile, tile: Tile) -> str:
    return f"{tile.shown} {_plural(round((tile.began - first.began) / MINUTE), 'minute')} later"


def _many_words(failing: list[Tile], now: datetime) -> str:
    first, *rest = failing
    named = [_followed(first, tile) for tile in rest[:NAMED_AT_MOST - 1]]
    more = len(rest) - len(named)
    if more:
        named.append(f"{more} more after")
    when = _ago(first.began, now, is_older=first.began_earlier)
    return (f"{first.shown} went first, {when}, then {', '.join(named)}. "
            "Start there: what came later may follow from it.")


def _is_order_known(failing: list[Tile]) -> bool:
    """
    Whether one went first for sure: every start is known, only the first may be older than the hour, and the second
    didn't start in the same minute.
    """
    first, second, *_ = failing
    if any(tile.began_earlier for tile in failing[1:]):
        return False
    return second.began - first.began >= MINUTE


def story(tiles: Sequence[Tile], events: Sequence[Event], now: datetime) -> str:
    """
    The line under the wall's headline: when the trouble began, or which of several went first; else what recovered
    within the hour. '' when there's nothing to say, or when the order isn't known.
    """
    failing = [tile for tile in tiles if tile.reading.state == BAD]
    if not failing:
        return _recovered_words(tiles, events, now)
    if any(tile.began is None for tile in failing):
        return ""
    failing.sort(key=lambda tile: tile.began)
    if len(failing) == 1:
        lead = failing[0]
        return f"It began {_ago(lead.began, now, is_older=lead.began_earlier)}.{_others_words(tiles)}"
    return _many_words(failing, now) if _is_order_known(failing) else ""


def _recovered_words(tiles: Sequence[Tile], events: Sequence[Event], now: datetime) -> str:
    watched = {tile.id for tile in tiles}
    back = [event for event in events if event.what == RECOVERED and event.tile_id in watched
            and now - event.at < timedelta(minutes=CHART_MINUTES)]
    return f"{back[-1].shown} recovered {_ago(back[-1].at, now)}." if back else ""
