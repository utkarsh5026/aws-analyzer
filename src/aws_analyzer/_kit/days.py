"""
A window of whole UTC days, shared by every service that counts by the day: `days` of them, the last one being `until`
(a date, included), or today when it's None. So "the last 7 days" is days=7, and "Nov 3 to Nov 9" is days=7 with
until=Nov 9.

    day_end         the moment a window of whole days stops, for CloudWatch's EndTime
    hours_window    the moments an hourly read starts and stops
    listed_window   the moments what's listed by when it started must be between (executions, jobs)
    is_past         whether a window ended before today
    days_covered    how many days of it have gone by, which a month's estimate is scaled from
    last_days       'the last 7 days', or 'the 7 days to Nov 9' when it's over
    over_days       '7 days', or 'the 7 days to Nov 9' when it's over
    read_until      an address's until= ('2026-11-09') as a date
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from .fmt import _plural, _utcnow

CLOUDWATCH_KEEPS_DAYS = 455
"""
How far back CloudWatch keeps hourly and daily numbers.
"""


def _today(now: datetime | None = None) -> date:
    return (now or _utcnow()).astimezone(timezone.utc).date()


def is_past(until: date | None, now: datetime | None = None) -> bool:
    """
    Whether a window whose last day is `until` ended before today.
    """
    return until is not None and until < _today(now)


def day_end(until: date | None = None, now: datetime | None = None) -> datetime:
    """
    The UTC midnight that ends a window's last day: `until`, or today when it's None (or not here yet).
    """
    last = until if until is not None and is_past(until, now) else _today(now)
    return datetime.combine(last, time.min, timezone.utc) + timedelta(days=1)


def hours_window(days: int, until: date | None = None, now: datetime | None = None) -> tuple[datetime, datetime]:
    """
    Where an hourly read starts and stops: the `days` x 24 hours up to now without `until`, else whole UTC days from
    midnight, today's up to now.
    """
    next_hour = (now or _utcnow()).replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
    if until is None:
        return next_hour - timedelta(days=days), next_hour
    end = day_end(until, now)
    return end - timedelta(days=days), min(end, next_hour)


def listed_window(days: int, until: date | None = None,
                  now: datetime | None = None) -> tuple[datetime, datetime | None]:
    """
    The moments between which something must have started to be in the window: the `days` x 24 hours up to now without
    `until`, else whole UTC days. The second is None when the window reaches now.
    """
    if until is None:
        return (now or _utcnow()) - timedelta(days=days), None
    end = day_end(until, now)
    return end - timedelta(days=days), end if is_past(until, now) else None


def days_covered(days: int, until: date | None = None, now: datetime | None = None) -> float:
    """
    How many days of the window have gone by: `days`, less what's left of today when `until` is today. A window of
    today alone at 6:00 covers a quarter of a day, so its numbers x 30 would be a month's far too low.
    """
    if until is None or is_past(until, now):
        return max(days, 1)
    left = day_end(until, now) - (now or _utcnow())
    return max(days - left / timedelta(days=1), 1 / 24)


def _month_and_day(day: date) -> str:
    words = f"{day:%b} {day.day}"
    return words if day.year == _today().year else f"{words}, {day.year}"


def _past_days(days: int, until: date) -> str:
    if days == 1:
        return f"the day of {_month_and_day(until)}"
    return f"the {_plural(days, 'day')} to {_month_and_day(until)}"


def last_days(days: int, until: date | None = None) -> str:
    """
    A window as a sentence says it: 'the last 7 days', or 'the 7 days to Nov 9' for one that's over.
    """
    if until is not None and is_past(until):
        return _past_days(days, until)
    return "the last day" if days == 1 else f"the last {_plural(days, 'day')}"


def over_days(days: int, until: date | None = None) -> str:
    """
    A window where a sentence says how long it is: '7 days', or 'the 7 days to Nov 9' for one that's over.
    """
    if until is not None and is_past(until):
        return _past_days(days, until)
    return _plural(days, "day")


def read_until(text: str, *, keeps: int = CLOUDWATCH_KEEPS_DAYS, now: datetime | None = None) -> date | None:
    """
    An address's until=: the window's last day, included ('2026-11-09'), or None for ''. Raises ValueError for one
    that isn't a day, that hasn't come yet, or that's further back than what's read is kept (`keeps` days).
    """
    if not text:
        return None
    try:
        day = date.fromisoformat(text)
    except ValueError:
        raise ValueError(f"until= is the last day to read, like 2026-11-09, not {text!r}.") from None
    today = _today(now)
    if day > today:
        raise ValueError(f"{text} hasn't come yet: until= is today ({today}) or a day before it.")
    if (today - day).days > keeps:
        raise ValueError(f"{text} is too far back: AWS keeps this for {keeps} days.")
    return day
