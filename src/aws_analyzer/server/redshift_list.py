"""
The region's Redshift warehouses for the web page (GET /api/redshift/warehouses), clusters and Serverless workgroups in
one list, read in two steps as the ECS list is (ecs_list.py), so it shows at once and fills in:

    list   every cluster and workgroup and how it's set up (warehouses())
    usage  how busy each was over the last USAGE_DAYS, how full it is and what it costs, from CloudWatch (add_usage())

Each step answers the whole list as far as it's read, each line worked out by the same pure analysis the warehouse's page
draws (warehouse_overview), so a line and its page say the same. What's read is kept for LIST_KEPT seconds.
"""

from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..redshift.analysis import problem_rank, warehouse_overview
from ..redshift.analyzer import LONGEST_DAYS, PERMISSIONS, USAGE_DAYS
from ..redshift.models import RegionWarehouses, WarehouseFacts
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "usage")
LIST_KEPT = 120.0
_PART_WORDS = {"clusters": "clusters", "workgroups": "Serverless workgroups", "namespaces": "Serverless namespaces",
               "limits": "Serverless usage limits", "reserved": "reserved nodes", "usage": "numbers"}


@dataclass
class ListedWarehouse:
    """
    One warehouse's line in the list. `ref` ('cluster/name') opens its page and `id` is what its ARN ends in; `status` / `tone` / `why` are its pill and
    the few words under it. The numbers are None until the usage is read, or when this kind of warehouse has none.
    `rank` is its place in a "problems first" order (higher first).
    """

    ref: str
    id: str
    kind: str
    name: str
    size: str
    database: str
    status: str
    tone: str
    why: str
    findings: list[PageFinding]
    cpu_average: float | None
    cpu_peak: float | None
    disk: float | None
    waiting: float | None
    idle: float | None
    rpu_hours: float | None
    stored_gb: float | None
    monthly_cost: float | None
    rank: list[float]


@dataclass
class ListNote:
    """
    A note above the list (a part that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class WarehouseListing:
    """
    The warehouses in `region` as far as `steps` have read them, over how many `days`, the notes above them, how many
    CloudWatch metrics the usage took and what that cost (USD), and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    warehouses: list[ListedWarehouse]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime


def listed_warehouse(facts: WarehouseFacts, prices: dict[str, float]) -> ListedWarehouse:
    """
    What the list says about one warehouse.
    """
    overview, warehouse = warehouse_overview(facts, prices), facts.warehouse
    stands, numbers = overview.standing, overview.numbers
    return ListedWarehouse(
        ref=warehouse.ref, id=re.split("[:/]", warehouse.arn)[-1], kind=warehouse.kind, name=warehouse.name,
        size=warehouse.size, database=warehouse.database, status=stands.label, tone=stands.tone, why=stands.why, findings=page_findings(overview.findings),
        cpu_average=numbers.cpu_average, cpu_peak=numbers.cpu_peak, disk=numbers.disk, waiting=numbers.waiting,
        idle=numbers.idle, rpu_hours=numbers.rpu_hours, stored_gb=numbers.stored_gb, monthly_cost=numbers.monthly,
        rank=list(problem_rank(stands, facts, prices)),
    )


def list_notes(found: RegionWarehouses) -> list[ListNote]:
    """
    A note above the list for each part that couldn't be read, with the permission it needs.
    """
    errors = dict(found.errors)
    for facts in found.warehouses:
        errors.update(facts.errors)
    notes = []
    for section, code in errors.items():
        message = (f"Couldn't read the {_PART_WORDS.get(section, section)} in {found.region} "
                   f"({_why(code, PERMISSIONS[section])}), so the list says less than it could.")
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's warehouses as far as they're read, the steps done, when, and the metrics the second took.
    """

    found: RegionWarehouses
    steps: list[str]
    seconds_at: float
    read_at: datetime
    metrics_read: int = 0


class WarehouseLister:
    """
    The list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = USAGE_DAYS,
             until: date | None = None) -> WarehouseListing:
        """
        The region's warehouses read up to `step` ('list' or 'usage'), the list made first when it wasn't; refresh=True
        reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            if kept is None:
                kept = self._reads.keep(window, _Kept(core.warehouses(), ["list"], time.monotonic(), _utcnow()))
            if step == "usage" and step not in kept.steps:
                before = core.metrics_read
                core.add_usage(kept.found.warehouses, days=days, until=until)
                kept.metrics_read = core.metrics_read - before
                kept.steps.append(step)
            return self._answer(core, kept, window)

    @staticmethod
    def _answer(core: Any, kept: _Kept, window: ListWindow) -> WarehouseListing:
        found = kept.found
        return WarehouseListing(
            region=found.region, steps=list(kept.steps), days=window.days, until=window.until,
            warehouses=[listed_warehouse(facts, core.prices) for facts in found.warehouses], notes=list_notes(found),
            metrics_read=kept.metrics_read, read_cost=kept.metrics_read * core.prices["metric_read"],
            read_at=kept.read_at,
        )
