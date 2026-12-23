"""
When a watched thing started failing and when it recovered, each told once: a pure step from what was known and the
newest reading to what's known now and the news, if there is any. A recovery is told only after CALM_READINGS readings
in a row without trouble, so something that fails every other minute is one alert, not twenty.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime

from .model import BAD, READING, UNREAD

CALM_READINGS = 2
STARTED = "started"
RECOVERED = "recovered"


@dataclass(frozen=True)
class Known:
    """
    What's known of a thing between readings: whether anything was read yet, whether it's in trouble, since when, and
    how many readings in a row were calm.
    """

    is_read: bool = False
    is_failing: bool = False
    since: datetime | None = None
    calm: int = 0


def next_known(known: Known, state: str, now: datetime) -> tuple[Known, str]:
    """
    What's known after a reading in `state`, and the news: 'started', 'recovered' or ''. What's failing the first time
    it's read isn't news (whoever added it is looking at it), and a read that failed changes nothing.
    """
    if state in (READING, UNREAD):
        return known, ""
    if state == BAD:
        if known.is_failing:
            return replace(known, calm=0), ""
        return Known(True, True, now), STARTED if known.is_read else ""
    if not known.is_failing:
        return replace(known, is_read=True), ""
    calm = known.calm + 1
    if calm < CALM_READINGS:
        return replace(known, calm=calm), ""
    return Known(True), RECOVERED
