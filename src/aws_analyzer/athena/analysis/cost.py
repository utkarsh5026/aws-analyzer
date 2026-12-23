"""
What past queries cost: each query's billed bytes (rounded up to the MB, at least 10 MB, nothing for a failed query,
DDL or a reused result) at the price per TB, and the queries grouped by shape so a query that runs again and again
shows what it costs in all.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from ..._kit.fmt import _in_zone
from ..helpers import MB, TB
from ..models import Query, QueryHistory, QueryShape
from .sql import normalize_sql, selects_every_column


_BILLED_STATES = ("SUCCEEDED", "CANCELLED")

_FREE_STATEMENTS = ("DDL", "UTILITY")

DAYS_PER_MONTH = 30

_SCHEDULE_SHARE = 0.8

_FEWEST_DAYS_FOR_A_SCHEDULE = 3


@dataclass
class DayOfQueries:
    """
    One day (in the zone reports show times in): the queries submitted, how many didn't finish, and what they cost,
    split between the kinds of query cost_days() was given (`by_kind`, one amount per kind) and the rest.
    """

    day: str
    queries: int = 0
    failed: int = 0
    cost: float = 0.0
    by_kind: list[float] = field(default_factory=list)


def billed_bytes(query: Query, prices: dict[str, Any]) -> int:
    """
    The bytes a query is billed for: what it scanned rounded up to the MB, at least prices['minimum_mb'] MB; 0 for
    a failed query, DDL (CREATE, ALTER, MSCK), SHOW / DESCRIBE, or a result reused from an earlier run.
    """
    is_free = (query.state not in _BILLED_STATES or query.statement_type in _FREE_STATEMENTS or query.reused)
    if is_free:
        return 0
    rounded = -(-query.scanned_bytes // MB) * MB
    return max(rounded, int(prices.get("minimum_mb", 10)) * MB)


def query_cost(query: Query, prices: dict[str, Any]) -> float:
    """
    What a query cost in USD: its billed bytes at prices['scanned_tb'] per TB.
    """
    return billed_bytes(query, prices) / TB * float(prices.get("scanned_tb", 5.0))


def total_cost(queries: list[Query], prices: dict[str, Any]) -> float:
    """
    What the queries cost together, in USD.
    """
    return sum(query_cost(q, prices) for q in queries)


def scan_cost(size: int, prices: dict[str, Any]) -> float:
    """
    What a query that reads `size` bytes would cost, in USD.
    """
    return max(size, int(prices.get("minimum_mb", 10)) * MB) / TB * float(prices.get("scanned_tb", 5.0))


def per_month(cost: float, days: float) -> float:
    """
    A cost over `days` days, scaled to a 30-day month.
    """
    return cost / days * DAYS_PER_MONTH if days > 0 else 0.0


def query_shapes(queries: list[Query], prices: dict[str, Any]) -> list[QueryShape]:
    """
    The queries grouped by shape (the same SQL but for its values), the most expensive first.
    """
    shapes: dict[str, QueryShape] = {}
    for query in queries:
        key = normalize_sql(query.sql)
        shape = shapes.setdefault(key, QueryShape(sql=query.sql, select_star=selects_every_column(query.sql)))
        shape.runs += 1
        shape.failed += query.failed
        shape.scanned_bytes += query.scanned_bytes
        shape.cost += query_cost(query, prices)
        shape.workgroups.add(query.workgroup)
        is_newer = shape.last is None or (query.submitted is not None and query.submitted > shape.last)
        if is_newer:
            shape.last, shape.last_id, shape.sql = query.submitted, query.id, query.sql
    return sorted(shapes.values(), key=lambda s: (-s.cost, -s.runs))


def costliest(queries: list[Query], prices: dict[str, Any], top: int = 10) -> list[Query]:
    """
    The `top` single runs that cost the most.
    """
    billed = [q for q in queries if billed_bytes(q, prices)]
    return sorted(billed, key=lambda q: -query_cost(q, prices))[:top]


def _day_of(moment: datetime) -> date:
    return _in_zone(moment).date()


def cost_days(history: QueryHistory, kinds: list[QueryShape], prices: dict[str, Any]) -> list[DayOfQueries]:
    """
    The window a day at a time, days without a query included, with each day's cost split between `kinds`.
    """
    first, last = _day_of(history.since), _day_of(history.until)
    places = {normalize_sql(kind.sql): place for place, kind in enumerate(kinds)}
    days = {first + timedelta(days=offset): DayOfQueries("", by_kind=[0.0] * len(kinds))
            for offset in range((last - first).days + 1)}
    for day, counted in days.items():
        counted.day = day.isoformat()
    for query in history.queries:
        counted = days.get(_day_of(query.submitted)) if query.submitted else None
        if counted is None:
            continue
        cost = query_cost(query, prices)
        counted.queries += 1
        counted.failed += query.failed
        counted.cost += cost
        place = places.get(normalize_sql(query.sql))
        if place is not None:
            counted.by_kind[place] += cost
    return list(days.values())


def schedule_note(history: QueryHistory, sql: str) -> str:
    """
    What to say when the kind of query `sql` is ran on most days with queries: likely a schedule, so making it
    cheaper once saves every day; '' when it didn't.
    """
    shape = normalize_sql(sql)
    days = {_day_of(q.submitted) for q in history.queries if q.submitted}
    ran_on = {_day_of(q.submitted) for q in history.queries if q.submitted and normalize_sql(q.sql) == shape}
    is_a_schedule = len(days) >= _FEWEST_DAYS_FOR_A_SCHEDULE and len(ran_on) >= len(days) * _SCHEDULE_SHARE
    if not is_a_schedule:
        return ""
    how_often = (f"on every one of the {len(days)} days" if len(ran_on) == len(days)
                 else f"on {len(ran_on)} of the {len(days)} days")
    return (f"The costliest ran {how_often} with queries, so it's likely a schedule: making it cheaper once saves "
            "every day.")
