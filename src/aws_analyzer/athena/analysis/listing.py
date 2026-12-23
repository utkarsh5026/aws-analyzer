"""
Athena's things as a list shows them, pure: how each table stands in one or two words ('Bucket gone', 'Read in full')
with the finding that says why, and a crawler's schedule and last crawl in words. Shared by the reports and the web
page.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from ..helpers import schedule_period
from ..models import Catalog, Crawler, Query, Table
from .cost import total_cost
from .findings import crawler_findings, is_stalled, table_findings
from .sql import tables_in_sql


@dataclass
class Status:
    """
    How a thing stands: a word or two, and a tone ('bad' when it answers nothing, 'warn', 'ok', '' when there's
    nothing to judge).
    """

    label: str
    tone: str = ""


@dataclass
class TableStanding:
    """
    A table with how it stands, its findings, and the queries that read it with what they cost.
    """

    table: Table
    status: Status
    findings: list[tuple[str, str]] = field(default_factory=list)
    queries: list[Query] = field(default_factory=list)
    cost: float = 0.0


_BROKEN_FOLDERS = {"no bucket": "Bucket gone", "empty": "Empty folder"}
_TONE_ORDER = {"bad": 0, "warn": 1}
_PERIOD_WORDS = {1: "hourly", 24: "daily", 168: "weekly", 744: "monthly"}


def answers_nothing(table: Table) -> bool:
    """
    Whether a table's queries can only come back empty: its folder is empty or gone, or it's partitioned with no
    partitions in the catalog.
    """
    is_broken = table.location is not None and table.location.state in _BROKEN_FOLDERS
    return is_broken or lacks_partitions(table)


def lacks_partitions(table: Table) -> bool:
    """
    Whether a table is partitioned but the catalog holds none of its partitions (and none are projected).
    """
    return table.is_partitioned and not table.projection and table.partitions == 0


def table_status(table: Table, findings: list[tuple[str, str]]) -> Status:
    """
    How a table stands, from what was checked and its findings (table_findings).
    """
    state = table.location.state if table.location else ""
    if state in _BROKEN_FOLDERS:
        return Status(_BROKEN_FOLDERS[state], "bad")
    if lacks_partitions(table):
        return Status("No partitions", "bad")
    if any(level == "warn" for level, _ in findings):
        return Status("Read in full", "warn")
    if table.is_view:
        return Status("View")
    if state == "denied":
        return Status("Can't list its folder")
    if state != "ok":
        return Status("Not checked")
    return Status("Healthy", "ok")


def queries_by_table(queries: list[Query]) -> dict[str, list[Query]]:
    """
    Each table ('sales.orders') with the queries whose SQL names it, in the order given.
    """
    found: dict[str, list[Query]] = {}
    for query in queries:
        for name in tables_in_sql(query.sql, query.database):
            found.setdefault(name, []).append(query)
    return found


def table_standings(catalog: Catalog, queries: list[Query], prices: dict[str, Any]) -> list[TableStanding]:
    """
    Every table with how it stands, the ones that answer nothing first, then the ones to make cheaper, then by what
    their queries cost.
    """
    reading = queries_by_table(queries)
    standings = []
    for table in catalog.tables:
        mine = reading.get(table.full_name, [])
        findings = table_findings(table, mine, prices)
        standings.append(TableStanding(table, table_status(table, findings), findings, mine,
                                       total_cost(mine, prices)))
    return sorted(standings, key=_standing_rank)


def _standing_rank(standing: TableStanding) -> tuple[int, float, str]:
    return _TONE_ORDER.get(standing.status.tone, len(_TONE_ORDER)), -standing.cost, standing.table.full_name


def schedule_words(crawler: Crawler) -> str:
    """
    How often a crawler runs: 'daily', 'weekly · paused', 'on demand', or its cron expression.
    """
    if not crawler.schedule:
        return "on demand"
    period = schedule_period(crawler.schedule)
    word = _PERIOD_WORDS.get(int(period.total_seconds() // 3600), "") if period else ""
    paused = " · paused" if crawler.schedule_state == "PAUSED" else ""
    return f"{word or crawler.schedule}{paused}"


def crawler_status(crawler: Crawler, now: datetime) -> Status:
    """
    How a crawler stands: running, failed, paused, stopped running, never ran, or fine.
    """
    if crawler.state == "RUNNING":
        return Status("Running", "ok")
    if crawler.last_status == "FAILED":
        return Status("Last crawl failed", "bad")
    if crawler.schedule_state == "PAUSED":
        return Status("Paused", "warn")
    if is_stalled(crawler, now):
        return Status("Stopped running", "warn")
    if crawler.last_start is None:
        return Status("Never ran", "warn")
    if crawler.last_status == "CANCELLED":
        return Status("Last crawl cancelled", "warn")
    return Status("Healthy", "ok")


def crawlers_in_order(crawlers: list[Crawler], now: datetime) -> list[Crawler]:
    """
    Crawlers, the ones that need something first, then by name.
    """
    def rank(crawler: Crawler) -> tuple[int, str]:
        return _TONE_ORDER.get(crawler_status(crawler, now).tone, len(_TONE_ORDER)), crawler.name

    return sorted(crawlers, key=rank)


def crawler_finding(crawler: Crawler, now: datetime) -> list[tuple[str, str]]:
    """
    What one crawler needs: crawler_findings for it alone.
    """
    return crawler_findings([crawler], now)
