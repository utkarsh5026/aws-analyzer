"""
A Redshift warehouse's page as data (GET /api/redshift/warehouse?ref=&days=), read once with RedshiftAnalyzer.warehouse()
and turned into what the page draws with the pure analysis in redshift/analysis/:

    verdict    one sentence on how it stands, with its tone
    numbers    the strip: queries' time spent waiting, CPU, disk or RPU-hours, hours nobody was connected, cost a month
    hours      its CPU, disk and connections an hour, or the RPU-hours Serverless used
    findings   warehouse_findings, worst first; `passing`, the checks it passed
    stages     where its queries' time went; `lengths`, how many were short, medium and long
    advice     what Redshift's own Advisor suggests about its tables
    questions  the SQL to copy for what only the database knows: nothing here runs it
    events     what Redshift wrote about a cluster, newest first

A page is kept for PAGE_KEPT seconds per warehouse and window, so moving between its tabs reads nothing. Nothing here
writes to AWS: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..redshift.analysis.answers import warehouse_answers
from ..redshift.analysis import CostPart, SqlQuestion, WarehouseNumbers, is_reserved, sql_questions, warehouse_overview
from ..redshift.analyzer import LONGEST_DAYS, PERMISSIONS, USAGE_DAYS
from ..redshift.models import LENGTHS, STAGES, WAITING_STAGE, Advice, HourUse, UsageLimit, WarehouseEvent, WarehouseFacts
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "redshift"
PAGE_KEPT = 60
_PART_WORDS = {"namespaces": "Its namespace", "limits": "Its usage limits", "reserved": "Your reserved nodes",
               "logging": "Whether it keeps an audit log", "events": "Its events", "advice": "The Advisor's suggestions",
               "usage": "Its numbers"}
_STAGE_WORDS = {
    WAITING_STAGE: "Waiting in line", "QueryPlanning": "Planning", "QueryExecutingRead": "Reading (SELECT)",
    "QueryExecutingInsert": "INSERT", "QueryExecutingDelete": "DELETE", "QueryExecutingUpdate": "UPDATE",
    "QueryExecutingCtas": "CREATE TABLE AS", "QueryExecutingUnload": "UNLOAD", "QueryExecutingCopy": "Loading (COPY)",
    "QueryCommit": "Committing",
}
_LENGTH_WORDS = {"short": "Under 10 seconds", "medium": "10 seconds to 10 minutes", "long": "Over 10 minutes"}


@dataclass
class PageWarehouse:
    """
    Which warehouse the page is about, and how it's set up.
    """

    ref: str
    kind: str
    name: str
    region: str
    arn: str
    size: str
    status: str
    version: str
    database: str
    endpoint: str
    port: int | None
    created: datetime | None
    is_public: bool
    is_encrypted: bool
    is_multi_az: bool
    snapshot_days: int | None
    next_maintenance: datetime | None
    namespace: str
    max_rpus: int | None
    limits: list[UsageLimit]
    log_exports: list[str] | None
    vpc: str
    subnets: list[str]
    security_groups: list[str]
    roles: list[str]


@dataclass
class PageVerdict:
    """
    The page's sentence, the facts behind it, its tone and the pill beside its name.
    """

    headline: str
    detail: str
    tone: str
    label: str


@dataclass
class PagePart:
    """
    A part of a whole: a stage's share of queries' time, or how many queries took that long. `key` is AWS's own name.
    """

    key: str
    label: str
    amount: float
    share: float


@dataclass
class WarehousePage:
    """
    The page (see the module's docstring).
    """

    warehouse: PageWarehouse
    days: int
    until: date | None
    read_at: datetime
    verdict: PageVerdict
    numbers: WarehouseNumbers
    hours: list[HourUse]
    findings: list[PageFinding]
    answers: list[PageAnswer]
    passing: list[str]
    stages: list[PagePart]
    lengths: list[PagePart]
    advice: list[Advice]
    questions: list[SqlQuestion]
    events: list[WarehouseEvent]
    cost: list[CostPart]
    cost_note: str
    notes: list[str]


def _page_warehouse(facts: WarehouseFacts) -> PageWarehouse:
    warehouse = facts.warehouse
    shared = {name: getattr(warehouse, name) for name in PageWarehouse.__dataclass_fields__}
    return PageWarehouse(**shared)


def _parts(amounts: dict[str, float], order: tuple[str, ...], words: dict[str, str]) -> list[PagePart]:
    """
    The parts that have something in them, in `order`, each with its share of them all.
    """
    total = sum(amounts.values())
    if not total:
        return []
    return [PagePart(key, words[key], amounts[key], amounts[key] / total) for key in order if amounts.get(key)]


def cost_note(facts: WarehouseFacts) -> str:
    """
    What the cost leaves out.
    """
    if facts.warehouse.is_serverless:
        return ("Redshift's own list price for the RPU-hours it used. Snapshots you keep and data read from other "
                "regions aren't in it.")
    if facts.warehouse.is_paused:
        return ("Its nodes cost nothing while it's paused, only its storage does. CloudWatch says how much it stores "
                "only while it runs.")
    if is_reserved(facts):
        return ("At the on-demand price. You have reserved nodes of this type here, so you pay less than this, and pay "
                "it whether the cluster runs or not.")
    return "At the on-demand price. Spectrum, concurrency scaling past the free hour and snapshots aren't in it."


def _notes(facts: WarehouseFacts) -> list[str]:
    return [f"{_PART_WORDS.get(section, section)} couldn't be read ({_why(code, PERMISSIONS[section])})."
            for section, code in facts.errors.items()]


def warehouse_page(facts: WarehouseFacts, prices: dict[str, float], read_at: datetime) -> WarehousePage:
    """
    The page of one warehouse, from what was read about it.
    """
    overview = warehouse_overview(facts, prices)
    stands = overview.standing
    return WarehousePage(
        warehouse=_page_warehouse(facts), days=facts.days, until=facts.until, read_at=read_at,
        verdict=PageVerdict(stands.headline, stands.detail, stands.tone, stands.label), numbers=overview.numbers,
        hours=facts.hours, findings=page_findings(overview.findings),
        answers=page_answers(warehouse_answers(facts, prices)), passing=overview.passing,
        stages=_parts(facts.queries.stages, STAGES, _STAGE_WORDS),
        lengths=_parts(facts.queries.lengths, LENGTHS, _LENGTH_WORDS), advice=facts.advice,
        questions=sql_questions(facts.warehouse, prices), events=facts.events, cost=overview.cost,
        cost_note=cost_note(facts), notes=_notes(facts),
    )


class RedshiftPages:
    """
    The warehouses' pages, each kept for PAGE_KEPT seconds.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[str, int, date | None], tuple[float, WarehousePage]] = {}
        self._lock = threading.Lock()

    def page(self, ref: str, *, days: int = USAGE_DAYS, until: date | None = None, refresh: bool = False) -> WarehousePage:
        """
        The page of the warehouse `ref` ('cluster/orders-dw') over the last `days` (up to the day `until` when given).
        Raises ValueError for a window it can't read, and _Hint when there's no such warehouse.
        """
        if not 1 <= days <= LONGEST_DAYS:
            raise ValueError(f"days= is 1 to {LONGEST_DAYS}; got {days}")
        key = (ref, days, until)
        with self._lock:
            read_before, page = self._kept.get(key, (0.0, None))
            if page is not None and not refresh and time.monotonic() - read_before < PAGE_KEPT:
                return page
            core: Any = self.runner.core(SERVICE)
            page = warehouse_page(core.warehouse(ref, days=days, until=until), core.prices, _utcnow())
            self._kept[key] = (time.monotonic(), page)
            return page
