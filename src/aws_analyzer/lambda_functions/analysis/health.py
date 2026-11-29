"""
The judgements a function's headline numbers carry: whether its calls fail often enough to act on, whether its
longest run came near the timeout, whether a caller gives up before it can finish, and whether anyone can call it.
Pure: function_info()'s cards and the web page's Overview cards both tone their numbers from health_marks.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from ..models import FunctionDetail
from .findings import _errors_level
from .limits import ConnectionLimit

NEAR_TIMEOUT = 0.9
MS_PER_SECOND = 1000


@dataclass(frozen=True)
class HealthMarks:
    """
    What a function's numbers say: `errors_level` ('warn' when failed calls are worth acting on, 'info' when some
    failed, '' otherwise), `near_timeout` (its longest run took 90% of the timeout or more), `caller_gives_up` (a caller
    stops waiting before the timeout) and `is_public` (a trigger lets anyone call it).
    """

    errors_level: str
    near_timeout: bool
    caller_gives_up: bool
    is_public: bool


def health_marks(detail: FunctionDetail, limits: Iterable[ConnectionLimit], now: datetime) -> HealthMarks:
    """
    The judgements function_info()'s cards are toned by, from what describe() read and connection_limits.
    """
    fn, m = detail.function, detail.metrics
    longest_ms = m.duration_max if m is not None else None
    near_timeout = bool(longest_ms and fn.timeout and longest_ms >= NEAR_TIMEOUT * fn.timeout * MS_PER_SECOND)
    caller_gives_up = any(limit.level == "warn" and limit.topic == "timeout" for limit in limits)
    is_public = any(trigger.public for trigger in detail.triggers)
    return HealthMarks(_errors_level(m, now), near_timeout, caller_gives_up, is_public)
