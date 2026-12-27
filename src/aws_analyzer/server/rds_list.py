"""
The region's RDS and Aurora databases for the web page (GET /api/rds/databases), instances and clusters in one list, read
in two steps as the Redshift list is (redshift_list.py), so it shows at once and fills in:

    list   every database and how it's set up (databases())
    usage  what each is close to running out of and what it costs, over the last USAGE_DAYS, from CloudWatch (add_usage())

Each step answers the whole list as far as it's read, each line worked out by the same pure analysis the database's page
draws (database_overview), so a line and its page say the same. What's read is kept for LIST_KEPT seconds.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..rds.analysis import Limit, database_overview, monthly_cost, problem_rank, tightest
from ..rds.analyzer import LONGEST_DAYS, PERMISSIONS, USAGE_DAYS
from ..rds.models import DatabaseFacts, RegionDatabases
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "usage")
LIST_KEPT = 120.0
PART_WORDS = {"instances": "instances", "clusters": "clusters", "support": "versions' support dates",
              "maintenance": "waiting maintenance", "connections": "connection limits",
              "cluster_connections": "clusters' connection limits", "usage": "numbers"}


@dataclass
class ListedDatabase:
    """
    One database's line in the list. `ref` ('cluster/name') opens its page and `members` are its instances' names;
    `status` / `tone` / `why` are its pill and the few words under it, `closest` what it's closest to running out of
    (None until the usage is read) and `rank` its place in a "problems first" order (higher first).
    """

    ref: str
    kind: str
    name: str
    engine: str
    version: str
    size: str
    members: list[str]
    copy_of: str
    status: str
    tone: str
    why: str
    findings: list[PageFinding]
    limits: list[Limit]
    closest: Limit | None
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
class DatabaseListing:
    """
    The databases in `region` as far as `steps` have read them, over how many `days`, the notes above them, how many
    CloudWatch metrics the usage took and what that cost (USD), and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    databases: list[ListedDatabase]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime


def listed_database(facts: DatabaseFacts, prices: dict[str, float]) -> ListedDatabase:
    """
    What the list says about one database.
    """
    overview, database = database_overview(facts, prices), facts.database
    stands = overview.standing
    has_usage = "usage" in facts.errors or facts.days > 0 or database.is_stopped
    return ListedDatabase(
        ref=database.ref, kind=database.kind, name=database.name, engine=database.engine_title, version=database.version,
        size=database.size, members=[member.name for member in database.members], copy_of=database.copy_of,
        status=stands.label, tone=stands.tone, why=stands.why, findings=page_findings(overview.findings),
        limits=overview.limits, closest=tightest(overview.limits),
        monthly_cost=monthly_cost(facts, prices) if has_usage else None, rank=list(problem_rank(stands, facts, prices)),
    )


def list_notes(found: RegionDatabases) -> list[ListNote]:
    """
    A note above the list for each part that couldn't be read, with the permission it needs.
    """
    errors = dict(found.errors)
    for facts in found.databases:
        errors.update(facts.errors)
    notes = []
    for section, code in errors.items():
        message = (f"Couldn't read the {PART_WORDS.get(section, section)} in {found.region} "
                   f"({_why(code, PERMISSIONS[section])}), so the list says less than it could.")
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's databases as far as they're read, the steps done, when, and the metrics the second took.
    """

    found: RegionDatabases
    steps: list[str]
    seconds_at: float
    read_at: datetime
    metrics_read: int = 0


class DatabaseLister:
    """
    The list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = USAGE_DAYS,
             until: date | None = None) -> DatabaseListing:
        """
        The region's databases read up to `step` ('list' or 'usage'), the list made first when it wasn't; refresh=True
        reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            if kept is None:
                kept = self._reads.keep(window, _Kept(core.databases(), ["list"], time.monotonic(), _utcnow()))
            if step == "usage" and step not in kept.steps:
                before = core.metrics_read
                core.add_usage(kept.found.databases, days=days, until=until)
                kept.metrics_read = core.metrics_read - before
                kept.steps.append(step)
            return self._answer(core, kept, window)

    @staticmethod
    def _answer(core: Any, kept: _Kept, window: ListWindow) -> DatabaseListing:
        found = kept.found
        return DatabaseListing(
            region=found.region, steps=list(kept.steps), days=window.days, until=window.until,
            databases=[listed_database(facts, core.prices) for facts in found.databases], notes=list_notes(found),
            metrics_read=kept.metrics_read, read_cost=kept.metrics_read * core.prices["metric_read"],
            read_at=kept.read_at,
        )
