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
from .model import BAD, CHART_MINUTES, MINUTE, OK, QUIET, Began, Event, Mark, Reading, Story, Tile

NAMED_AT_MOST = 3
CHANGED = "changed"
CHANGE_WINDOW = timedelta(minutes=30)
RELATED_WITHIN = timedelta(hours=1)
MINUTES_IN_HOUR = 60
HOURS_IN_DAY = 24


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
                 if event.tile_id == tile_id and event.what in (STARTED, RECOVERED) and self.holds(event.at)]
        if self.holds(changed):
            marks.append(Mark(CHANGED, changed, "Its code or settings were changed"))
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
    When a failing thing began to fail: as its kind says, else by the minutes with failures in its chart, else by when
    Watch saw it start.
    None when it isn't failing, or when it was failing already the first time it was read.
    """
    if reading.state != BAD:
        return None
    if reading.began is not None:
        return reading.began
    chart = reading.chart
    by_minute = failing_since(chart.values, chart.bad, since) if chart is not None and since is not None else None
    if by_minute is not None:
        return by_minute
    started = [event.at for event in events if event.tile_id == tile_id and event.what == STARTED]
    return Began(started[-1]) if started else None


def _length(span: timedelta) -> str:
    """
    '9 minutes', '5 hours', '3 days': a span in the one unit that says it best.
    """
    minutes = max(0, round(span / MINUTE))
    if minutes < 2 * MINUTES_IN_HOUR:
        return _plural(minutes, "minute")
    hours = round(minutes / MINUTES_IN_HOUR)
    return _plural(hours, "hour") if hours < 2 * HOURS_IN_DAY else _plural(round(hours / HOURS_IN_DAY), "day")


def _ago(began: datetime, now: datetime, *, is_older: bool = False) -> str:
    if is_older:
        return f"at least {_length(now - began)} ago"
    return f"{_length(now - began)} ago" if now - began >= MINUTE / 2 else "just now"


def _when_words(tile: Tile, now: datetime) -> str:
    """
    '9 minutes ago, 2 minutes after it was changed': the change only when it came shortly before the trouble.
    """
    ago = _ago(tile.began, now, is_older=tile.began_earlier)
    before = [mark.at for mark in tile.marks if mark.what == CHANGED and mark.at < tile.began + MINUTE]
    if tile.began_earlier or not before or tile.began - before[-1] > CHANGE_WINDOW:
        return ago
    minutes = round((tile.began - before[-1]) / MINUTE)
    after = f"{_plural(minutes, 'minute')} after" if minutes > 0 else "right after"
    return f"{ago}, {after} it was changed"


def _others_words(tiles: Sequence[Tile]) -> str:
    """
    What the things that aren't failing say, '' when one of them is worth a look or wasn't read.
    """
    others = [tile for tile in tiles if tile.reading.state != BAD]
    if not others or any(tile.reading.state not in (OK, QUIET) for tile in others):
        return ""
    return " The other one is fine." if len(others) == 1 else f" The other {len(others)} are fine."


def _many_story(failing: list[Tile], now: datetime) -> Story:
    """
    Which went first, when they began close enough together that one may have led to the other; else the newest, and
    how long the first has been failing.
    """
    first, *rest = failing
    if rest[-1].began - first.began > RELATED_WITHIN:
        return Story(f"The newest began {_when_words(rest[-1], now)}.",
                     f" {first.shown} has been failing for {_length(now - first.began)}.")
    named = [f"{tile.shown} followed {_length(tile.began - first.began)} later"
             for tile in rest[:NAMED_AT_MOST - 1]]
    more = len(rest) - len(named)
    if more:
        named.append(f"{more} more came after")
    return Story(f"{first.shown} went first", f", {_when_words(first, now)}. {', '.join(named)}.")


def _is_order_known(failing: list[Tile]) -> bool:
    """
    Whether one went first for sure: only the first may have begun before the hour, and the second didn't begin in the
    same minute, the finest CloudWatch tells apart.
    """
    first, second, *_ = failing
    if any(tile.began_earlier for tile in failing[1:]):
        return False
    return second.began - first.began >= MINUTE


def story(tiles: Sequence[Tile], events: Sequence[Event], now: datetime) -> Story:
    """
    The line under the wall's headline: when the trouble began, or which of several went first; else what recovered
    within the hour. Empty when there's nothing to say, or when the order isn't known.
    """
    failing = [tile for tile in tiles if tile.reading.state == BAD]
    if not failing:
        return _recovered_story(tiles, events, now)
    if any(tile.began is None for tile in failing):
        return Story()
    failing.sort(key=lambda tile: tile.began)
    if len(failing) == 1:
        return Story(f"It began {_when_words(failing[0], now)}.", _others_words(tiles))
    return _many_story(failing, now) if _is_order_known(failing) else Story()


def _recovered_story(tiles: Sequence[Tile], events: Sequence[Event], now: datetime) -> Story:
    watched = {tile.id for tile in tiles}
    back = [event for event in events if event.what == RECOVERED and event.tile_id in watched
            and now - event.at < timedelta(minutes=CHART_MINUTES)]
    return Story(f"{back[-1].shown} recovered", f" {_ago(back[-1].at, now)}.") if back else Story()
