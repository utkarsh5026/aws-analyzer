"""
A DynamoDB table's page as data (GET /api/dynamodb/tables/<table>), read once with DynamoDBAnalyzer.describe() and
table_metrics() over the last day, and turned into what the page draws with the pure analysis in dynamodb/overview.py:

    verdict   one sentence on whether anything's wrong, the facts behind it and its tone (table_verdict)
    usage     the strip's reads and writes an hour, the busiest period against the capacity, and throttled requests
    paths     the ways its items can be asked for: its own key, then each index
    findings  table_findings, worst first; `passing`, the checks it passed
    cost      what it costs a month by part
    settings  how it's set up, each in plain words
    answers   why requests were throttled and whether that's serious (dynamodb/answers.py), none when none were

Nothing here reads an item (the Items tab does, ddb_items.py), and every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field, replace
from datetime import date, datetime

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_name
from .._kit.fmt import _utcnow
from ..dynamodb.analysis import request_cost
from ..dynamodb.answers import serious_answer, why_answer
from ..dynamodb.models import TableInfo, TableMetrics
from ..dynamodb.overview import AccessPath, TableCostPart, TableVerdict, table_overview
from ..dynamodb.words import _STREAM_VIEWS, _TABLE_CLASSES, _TTL_STATES, _billing_label
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "dynamodb"
PAGE_KEPT = 120
DAYS = 1
LONGEST_DAYS = 30
HOURS_A_DAY = 24
_ARN_REGION = 3


@dataclass
class PageTable:
    """
    Which table the page is about: DynamoDB's own count and size of it are estimates, refreshed about every 6
    hours. `read_price` is dollars per read unit (None on provisioned capacity), to say what reading all of it would
    cost before doing it.
    """

    name: str
    arn: str
    region: str
    status: str
    created: datetime | None
    on_demand: bool
    items: int | None
    size_bytes: int | None
    average_item_bytes: float | None
    ttl_attribute: str
    read_price: float | None


@dataclass
class PageUsage:
    """
    What CloudWatch counted over the last `hours`: units consumed, in all and by hour (the oldest first), and throttled
    requests, on the table and its global indexes; and, on the table alone, the busiest period in units a second against
    the capacity a provisioned table has (None on-demand).
    """

    hours: int
    read_units: float
    write_units: float
    hourly_reads: list[float]
    hourly_writes: list[float]
    peak_reads: float
    peak_writes: float
    read_capacity: int | None
    write_capacity: int | None
    read_throttles: int
    write_throttles: int


@dataclass
class PageSetting:
    """
    One setting in plain words.
    """

    label: str
    value: str


@dataclass
class TablePage:
    """
    The page (see the module's docstring).
    """

    table: PageTable
    read_at: datetime
    verdict: TableVerdict
    usage: PageUsage | None
    paths: list[AccessPath]
    findings: list[PageFinding]
    passing: list[str]
    cost: list[TableCostPart]
    monthly: float
    settings: list[PageSetting]
    tags: dict[str, str] = field(default_factory=dict)
    errors: dict[str, str] = field(default_factory=dict)
    answers: list[PageAnswer] = field(default_factory=list)
    days: int = DAYS
    until: date | None = None


def _region_of(arn: str) -> str:
    parts = arn.split(":")
    return parts[_ARN_REGION] if len(parts) > _ARN_REGION else ""


def _page_table(info: TableInfo, prices: dict[str, float]) -> PageTable:
    return PageTable(info.name, info.arn, _region_of(info.arn), info.status, info.created, info.on_demand,
                     info.item_count, info.size_bytes, info.avg_item_size, _live_ttl_attribute(info),
                     request_cost(1.0, 0.0, prices) if info.on_demand else None)


def _live_ttl_attribute(info: TableInfo) -> str:
    return info.ttl_attribute or "" if info.ttl_status == "ENABLED" else ""


def _page_usage(info: TableInfo, metrics: TableMetrics | None) -> PageUsage | None:
    if metrics is None:
        return None
    return PageUsage(metrics.hours, metrics.all_read_units, metrics.all_write_units, metrics.hourly_reads,
                     metrics.hourly_writes, metrics.peak_reads or 0.0, metrics.peak_writes or 0.0, info.read_capacity,
                     info.write_capacity, metrics.all_read_throttles, metrics.all_write_throttles)


def _ttl_words(info: TableInfo) -> str:
    if info.ttl_status == "ENABLED":
        return f"on: items expire by {info.ttl_attribute}"
    return _TTL_STATES.get(info.ttl_status or "DISABLED", "off")


def _backup_words(info: TableInfo) -> str:
    if not info.pitr:
        return "off"
    return f"on: any moment of the last {info.pitr_days or 35} days"


def _settings(info: TableInfo) -> list[PageSetting]:
    """
    How the table is set up, leaving out what couldn't be read (the page's notes say what that was).
    """
    settings = [
        PageSetting("Billing", _billing_label(info)),
        PageSetting("Class", _TABLE_CLASSES.get(info.table_class, info.table_class)),
    ]
    if "ttl" not in info.errors:
        settings.append(PageSetting("Time to live", _ttl_words(info)))
    if "pitr" not in info.errors:
        settings.append(PageSetting("Point-in-time recovery", _backup_words(info)))
    settings += [
        PageSetting("Deletion protection", "on" if info.deletion_protection else "off"),
        PageSetting("Stream", _STREAM_VIEWS.get(info.stream, info.stream) if info.stream else "off"),
        PageSetting("Encryption", info.encryption if info.kms_key is None else f"KMS key {info.kms_key}"),
    ]
    if info.replicas:
        settings.append(PageSetting("Also in", ", ".join(info.replicas)))
    return settings


def table_page(info: TableInfo, metrics: TableMetrics | None, prices: dict[str, float], read_at: datetime,
               read_errors: dict[str, str]) -> TablePage:
    """
    The page, from what was read (pure): the table, its numbers in CloudWatch (None when they couldn't be read),
    the prices, when it was read and what couldn't be.
    """
    overview = table_overview(info, metrics, prices)
    return TablePage(
        table=_page_table(info, prices), read_at=read_at, verdict=overview.verdict, usage=_page_usage(info, metrics),
        paths=overview.paths, findings=page_findings(overview.findings), passing=overview.passing,
        cost=overview.cost, monthly=sum(part.monthly for part in overview.cost), settings=_settings(info),
        tags=info.tags, errors=read_errors,
        answers=page_answers([why_answer(info, metrics), serious_answer(metrics)]),
    )


@dataclass
class _Kept:
    page: TablePage
    seconds_at: float


class TablePages:
    """
    Tables' pages, each kept for PAGE_KEPT seconds, so moving between its tabs reads nothing.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._reads: WindowReads[_Kept] = WindowReads(PAGE_KEPT)
        self._lock = threading.Lock()

    def page(self, name: str, *, days: int = DAYS, until: date | None = None, refresh: bool = False) -> TablePage:
        """
        One table's page, its numbers over the last `days` or those up to the day `until`, from what's kept unless it's
        older than PAGE_KEPT or `refresh`. Raises ValueError for too many days.
        """
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh((name, window))
            if kept is None:
                kept = self._reads.keep((name, window), _Kept(self._read(name, window), time.monotonic()))
            return kept.page

    def _read(self, name: str, window: ListWindow) -> TablePage:
        core = self.runner.core(SERVICE)
        info = core.describe(name)
        metrics, errors = None, {}
        try:
            metrics = core.table_metrics(name, hours=window.days * HOURS_A_DAY, until=window.until)
        except (ClientError, BotoCoreError) as exc:
            errors["CloudWatch numbers"] = _error_name(exc)
        page = table_page(info, metrics, core.prices, _utcnow(), errors)
        return replace(page, days=window.days, until=window.until)
