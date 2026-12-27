"""
What a database's hours add up to, pure: a number at its busiest, on average or now, how fast its disk fills, and whether
anyone connects. Each answers None when CloudWatch has too little to say.
"""

from __future__ import annotations

import math

from ..._kit.days import is_past
from ..models import DatabaseFacts, HourUse, Member

FEWEST_HOURS = 24
_BUSY_SHARE = 0.95
_FEWEST_GROWTH_HOURS = 72
_HOURS_PER_DAY = 24
_LEAST_GROWTH = 0.001
_LONGEST_FORECAST = 365
BYTES_PER_GB = 1024 ** 3


def readings(hours: list[HourUse], name: str) -> list[float]:
    """
    One of HourUse's numbers, oldest first, without the hours that have none.
    """
    values = (getattr(hour, name) for hour in hours)
    return [value for value in values if value is not None]


def percent_words(share: float) -> str:
    """
    0.885 -> '89%', a half rounded up as the page's own JavaScript rounds it, so both say the same number.
    """
    return f"{int(share * 100 + 0.5)}%"


def average(hours: list[HourUse], name: str) -> float | None:
    """
    One of HourUse's numbers on average.
    """
    values = readings(hours, name)
    return sum(values) / len(values) if values else None


def highest(hours: list[HourUse], name: str) -> float | None:
    """
    One of HourUse's numbers at its highest.
    """
    return max(readings(hours, name), default=None)


def newest(hours: list[HourUse], name: str) -> float | None:
    """
    One of HourUse's numbers in the last hour that has one.
    """
    return next(reversed(readings(hours, name)), None)


def busy(values: list[float]) -> float | None:
    """
    The value 95% of the hours stay at or under: its busiest hours, without one odd spike.
    """
    if not values:
        return None
    return sorted(values)[math.ceil(len(values) * _BUSY_SHARE) - 1]


def usual_least(values: list[float]) -> float | None:
    """
    The value 95% of the hours stay at or over: what's left in its busiest hours.
    """
    lowest = busy([-value for value in values])
    return None if lowest is None else -lowest


def operations(hours: list[HourUse]) -> list[float]:
    """
    Reads and writes a second together, by hour.
    """
    return [hour.reads + hour.writes for hour in hours if hour.reads is not None and hour.writes is not None]


def disk_growth(facts: DatabaseFacts, member: Member) -> float | None:
    """
    How many bytes a day its disk fills by, from the window's first day to its last; None when it hardly does.
    """
    free = readings(facts.hours.get(member.name, []), "disk_free")
    size = facts.database.storage.size_gb * BYTES_PER_GB
    if len(free) < _FEWEST_GROWTH_HOURS or not size:
        return None
    first, last = free[:_HOURS_PER_DAY], free[-_HOURS_PER_DAY:]
    days = (len(free) - _HOURS_PER_DAY) / _HOURS_PER_DAY
    daily = (sum(first) / len(first) - sum(last) / len(last)) / days
    return daily if daily > size * _LEAST_GROWTH else None


def days_until_full(facts: DatabaseFacts, member: Member) -> float | None:
    """
    In how many days its disk is full at the window's rate; None when that's over a year away, or the window ended
    before today: what it had left then says nothing about now.
    """
    if is_past(facts.until):
        return None
    daily, free = disk_growth(facts, member), newest(facts.hours.get(member.name, []), "disk_free")
    if daily is None or free is None:
        return None
    days = free / daily
    return days if days <= _LONGEST_FORECAST else None


def is_never_used(facts: DatabaseFacts) -> bool:
    """
    Whether a running database had nobody connected to any of its members in any hour of the window.
    """
    counts = [readings(facts.hours.get(member.name, []), "connections") for member in facts.database.members]
    is_read = bool(counts) and all(len(values) >= FEWEST_HOURS for values in counts)
    return is_read and not facts.database.is_stopped and not any(any(values) for values in counts)
