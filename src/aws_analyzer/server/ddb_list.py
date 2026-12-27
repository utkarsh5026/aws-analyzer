"""
The region's DynamoDB tables for the web page (GET /api/dynamodb/tables), read in two steps as the VPC list is
(vpc_list.py), so the list shows at once and fills in:

    list     every table with its keys, indexes, billing, size and backups (table_reports(metrics=False)); no item is
             read
    numbers  what each table's last HOURS read, wrote and had throttled, from CloudWatch (add_metrics())

Each step answers the whole list as far as it's read, each line worked out by the pure dynamodb/listing.py and the same
findings the table's own page shows, so a line and its page say the same. What's read is kept for LIST_KEPT seconds;
asking the numbers first lists the tables first.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import date, datetime
from itertools import zip_longest
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from .._kit.render import _split_lead
from ..dynamodb.analysis import table_findings, table_monthly_cost
from ..dynamodb.analyzer import DynamoDBAnalyzer
from ..dynamodb.listing import busiest_share, leading_finding, problem_rank, table_status, throttled_requests
from ..dynamodb.models import TableReport
from ..dynamodb.words import _capacity_label
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "numbers")
DAYS = 1
LONGEST_DAYS = 30
HOURS_A_DAY = 24
LIST_KEPT = 300.0
METRICS_PER_TABLE = 4
_PARTS = {
    "describe": ("settings", "dynamodb:DescribeTable"),
    "ttl": ("time to live", "dynamodb:DescribeTimeToLive"),
    "pitr": ("backups", "dynamodb:DescribeContinuousBackups"),
    "tags": ("tags", "dynamodb:ListTagsOfResource"),
    "metrics": ("reads and writes", "cloudwatch:GetMetricData"),
}


@dataclass
class ListedTable:
    """
    One table's line in the list. `status` / `tone` / `why` are its pill and the few words under it, `headline` the lead
    of the warning it says first. The units, `trend` (reads and writes together an hour, oldest first) and `throttled`
    are None or [] until the numbers are read, and `rank` its place in a "problems first" order (higher first).
    """

    name: str
    partition_key: str
    sort_key: str
    indexes: list[str]
    items: int | None
    size_bytes: int | None
    on_demand: bool
    capacity: str
    has_backups: bool | None
    status: str
    tone: str
    why: str
    headline: str
    findings: list[PageFinding]
    read_units: float | None
    write_units: float | None
    trend: list[float]
    throttled: int | None
    capacity_used: float | None
    monthly_cost: float
    rank: list[float]


@dataclass
class ListNote:
    """
    A note above the list (a part of the tables that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class TableListing:
    """
    The tables in `region` as far as `steps` have read them, the notes above them, how many CloudWatch metrics the
    numbers took, and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    tables: list[ListedTable]
    notes: list[ListNote]
    metrics_read: int
    read_at: datetime
    from_memory: bool = False


def _headline(warning: str) -> str:
    lead, _, _ = _split_lead(warning)
    return lead or warning


def _hourly(report: TableReport) -> list[float]:
    """
    Reads and writes together an hour; a table that's only read, or only written, has just the one.
    """
    metrics = report.metrics
    if metrics is None:
        return []
    return [reads + writes for reads, writes in zip_longest(metrics.hourly_reads, metrics.hourly_writes, fillvalue=0.0)]


def listed_table(report: TableReport, prices: dict[str, float]) -> ListedTable:
    """
    What the list says about one table, from what has been read of it so far.
    """
    info, metrics = report.info, report.metrics
    findings = table_findings(info, metrics, prices)
    status = table_status(info, metrics, findings)
    is_provisioned = not info.on_demand and info.read_capacity is not None
    return ListedTable(
        name=info.name, partition_key=info.partition_key, sort_key=info.sort_key or "",
        indexes=[index.name for index in info.indexes], items=info.item_count, size_bytes=info.size_bytes,
        on_demand=info.on_demand,
        capacity=_capacity_label(info.read_capacity, info.write_capacity) if is_provisioned else "",
        has_backups=None if "pitr" in info.errors else info.pitr,
        status=status.label, tone=status.tone, why=status.why, headline=_headline(leading_finding(findings, metrics)),
        findings=page_findings(findings),
        read_units=metrics.all_read_units if metrics else None,
        write_units=metrics.all_write_units if metrics else None, trend=_hourly(report),
        throttled=throttled_requests(metrics) if metrics else None, capacity_used=busiest_share(info, metrics),
        monthly_cost=sum(table_monthly_cost(info, prices, metrics).values()),
        rank=list(problem_rank(status, report, findings)),
    )


def list_notes(region: str, reports: list[TableReport]) -> list[ListNote]:
    """
    A note above the list for each part that couldn't be read, with how many tables it's about and the permission it
    needs.
    """
    refused: dict[str, list[str]] = {}
    for report in reports:
        errors = dict(report.info.errors)
        if report.metrics_error:
            errors["metrics"] = report.metrics_error
        for part, code in errors.items():
            refused.setdefault(part, []).append(code)
    notes = []
    for part, codes in refused.items():
        words, permission = _PARTS.get(part, (part, ""))
        whose = "the tables'" if len(codes) == len(reports) else f"{len(codes):,} of the tables'"
        message = f"Couldn't read {whose} {words} in {region} ({_why(codes[0], permission)}), so their lines say less."
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's tables as far as they're read, the steps done and when the first was.
    """

    reports: list[TableReport]
    steps: list[str]
    seconds_at: float
    read_at: datetime


class TableLister:
    """
    The table list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: DynamoDBAnalyzer, *, step: str = "list", refresh: bool = False, days: int = DAYS,
             until: date | None = None) -> TableListing:
        """
        The region's tables read up to `step` ('list' or 'numbers'), the list made first when it wasn't; refresh=True
        reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            is_stale = kept is None
            if kept is None:
                reports = core.table_reports(metrics=False)
                kept = self._reads.keep(window, _Kept(reports, ["list"], time.monotonic(), _utcnow()))
            needs_numbers = step == "numbers" and step not in kept.steps
            if needs_numbers:
                core.add_metrics(kept.reports, hours=days * HOURS_A_DAY, until=until)
                kept.steps.append("numbers")
            return self._answer(core, kept, window, from_memory=not is_stale and not needs_numbers)

    @staticmethod
    def _answer(core: DynamoDBAnalyzer, kept: _Kept, window: ListWindow, *,
                from_memory: bool) -> TableListing:
        measured = sum(report.metrics is not None for report in kept.reports)
        return TableListing(
            region=core.region, steps=list(kept.steps), days=window.days, until=window.until,
            tables=[listed_table(report, core.prices) for report in kept.reports],
            notes=list_notes(core.region, kept.reports), metrics_read=measured * METRICS_PER_TABLE,
            read_at=kept.read_at, from_memory=from_memory,
        )
