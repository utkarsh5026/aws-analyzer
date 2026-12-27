"""
A database's page as data (GET /api/rds/database?ref=&days=), read once with RDSAnalyzer.database() and turned into what
the page draws with the pure analysis in rds/analysis/:

    verdict    one sentence on how it stands, with its tone
    limits     what it could run out of: storage, connections, memory, CPU, disk speed, capacity
    members    its instances, each with its own limits and its hours, which the chart draws
    findings   database_findings, worst first; `passing`, the checks it passed
    cost       the bill by part
    questions  the SQL to copy for what only the database knows: nothing here runs it
    events     what RDS wrote about it, newest first

GET /api/rds/load?ref=&member=&hours= is the statements that kept an instance busy, read only when the Queries tab asks.
Both are kept for PAGE_KEPT seconds, so moving between tabs reads nothing. Nothing here writes to AWS: every fix is a
command to copy.
"""

from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Callable

from .._kit.errors import _why
from .._kit.fmt import _utcnow, parse_time
from ..rds.analysis.answers import database_answers
from ..rds.analysis import (
    CostPart, Limit, LoadPeak, LoadVerdict, SqlQuestion, StatementHelp, database_overview, iops_allowed, load_peak,
    load_verdict, member_limits, merged_waits, sql_questions, statement_help, wait_words,
)
from ..rds.analyzer import LOAD_HOURS, LONGEST_DAYS, LONGEST_LOAD_HOURS, PERMISSIONS, USAGE_DAYS
from ..rds.helpers import class_vcpus
from ..rds.models import DatabaseEvent, DatabaseFacts, DatabaseLoad, HourUse, Maintenance, Member, QueryLoad, Storage, Support
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "rds"
PAGE_KEPT = 60
_LOAD_DIGITS = 3
_PART_WORDS = {"instances": "Its instances", "clusters": "The region's clusters", "support": "Its version's support dates",
               "maintenance": "Its waiting maintenance", "connections": "How many connections it allows",
               "cluster_connections": "How many connections it allows", "events": "Its events", "usage": "Its numbers"}


@dataclass
class PageDatabase:
    """
    Which database the page is about, and how it's set up.
    """

    ref: str
    kind: str
    name: str
    arn: str
    region: str
    engine: str
    engine_title: str
    version: str
    status: str
    size: str
    storage: Storage
    most_acus: float | None
    is_aurora: bool
    is_multi_az: bool
    is_encrypted: bool
    is_public: bool
    is_protected: bool
    is_stopped: bool
    backup_days: int
    copy_of: str
    copies: list[str]
    parameter_group: str
    maintenance_window: str
    created: datetime | None
    endpoint: str
    reader_endpoint: str
    port: int | None
    first_database: str
    log_groups: list[str]
    vpc: str
    subnets: list[str]
    security_groups: list[str]
    roles: list[str]


@dataclass
class PageMember:
    """
    One of its instances: what it is, what it could run out of, the most it may use of each (None when unknown), and its
    hours.
    """

    name: str
    instance_class: str
    status: str
    zone: str
    is_writer: bool
    load_days: int
    vcpus: int | None
    memory_gb: float | None
    most_connections: int | None
    most_iops: int | None
    limits: list[Limit]
    hours: list[HourUse]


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
class DatabasePage:
    """
    The page (see the module's docstring).
    """

    database: PageDatabase
    days: int
    until: date | None
    read_at: datetime
    verdict: PageVerdict
    limits: list[Limit]
    members: list[PageMember]
    findings: list[PageFinding]
    answers: list[PageAnswer]
    passing: list[str]
    support: Support | None
    maintenance: list[Maintenance]
    questions: list[SqlQuestion]
    events: list[DatabaseEvent]
    cost: list[CostPart]
    cost_note: str
    notes: list[str]


@dataclass
class PageWait:
    """
    What a statement waited for: AWS's own name, what that means, and the sessions it kept at work.
    """

    name: str
    says: str
    load: float


@dataclass
class PageSeries:
    """
    The sessions one kind of wait kept at work, at each time.
    """

    says: str
    values: list[float]


@dataclass
class PageQuery:
    """
    One statement with its values taken out, its share of the load (0 to 1), what it waited for, what usually
    helps, and its load at each of the history's times (empty when it isn't known).
    """

    id: str
    text: str
    load: float
    share: float
    waits: list[PageWait]
    calls_per_second: float | None
    ms_per_call: float | None
    help: StatementHelp
    over_time: list[float]


@dataclass
class PageHistory:
    """
    The load over time: `times`, `minutes` apart, the sessions at work at each by what they waited for, the largest
    first, and the busiest moment.
    """

    minutes: int
    times: list[datetime]
    waits: list[PageSeries]
    peak: LoadPeak | None


@dataclass
class LoadPage:
    """
    What kept an instance busy; `history` is None, with a note saying why, when it couldn't be read over time.
    """

    member: str
    hours: int
    total: float
    vcpus: int | None
    verdict: LoadVerdict
    queries: list[PageQuery]
    history: PageHistory | None
    notes: list[str]
    read_at: datetime


def _log_groups(facts: DatabaseFacts) -> list[str]:
    """
    The CloudWatch log groups its logs are sent to.
    """
    database = facts.database
    return [f"/aws/rds/{database.kind}/{database.name}/{log}" for log in database.log_exports]


def _page_database(facts: DatabaseFacts) -> PageDatabase:
    database = facts.database
    shared = {name: getattr(database, name) for name in PageDatabase.__dataclass_fields__ if name != "log_groups"}
    return PageDatabase(**shared, log_groups=_log_groups(facts))


def _page_member(facts: DatabaseFacts, member: Member) -> PageMember:
    return PageMember(
        name=member.name, instance_class=member.instance_class, status=member.status, zone=member.zone,
        is_writer=member.is_writer, load_days=member.load_days, vcpus=class_vcpus(member.instance_class),
        memory_gb=facts.database.memory_gb(member), most_connections=facts.most_connections.get(member.name),
        most_iops=iops_allowed(facts.database), limits=member_limits(facts, member),
        hours=facts.hours.get(member.name, []),
    )


def cost_note(facts: DatabaseFacts) -> str:
    """
    What the cost leaves out.
    """
    if facts.database.is_stopped:
        return "Only its storage is billed while it's stopped. Snapshots and backups past the free size aren't in it."
    return ("At the on-demand list price for us-east-1. If you have reserved instances you pay less than this. Backups "
            "past the free size, data sent out and CPU credits aren't in it.")


def _notes(facts: DatabaseFacts) -> list[str]:
    return [f"{_PART_WORDS.get(section, section)} couldn't be read ({_why(code, PERMISSIONS[section])})."
            for section, code in facts.errors.items()]


def database_page(facts: DatabaseFacts, prices: dict[str, float]) -> DatabasePage:
    """
    The page of one database, from what was read about it.
    """
    overview = database_overview(facts, prices)
    stands = overview.standing
    return DatabasePage(
        database=_page_database(facts), days=facts.days, until=facts.until, read_at=facts.read_at,
        verdict=PageVerdict(stands.headline, stands.detail, stands.tone, stands.label), limits=overview.limits,
        members=[_page_member(facts, member) for member in facts.database.members],
        findings=page_findings(overview.findings), answers=page_answers(database_answers(overview, prices)),
        passing=overview.passing, support=facts.support,
        maintenance=facts.maintenance, questions=sql_questions(facts.database), events=facts.events, cost=overview.cost,
        cost_note=cost_note(facts), notes=_notes(facts),
    )


def _page_history(load: DatabaseLoad) -> PageHistory | None:
    history = load.history
    if history is None or not history.times:
        return None
    waits = [PageSeries(says, _rounded(values)) for says, values in merged_waits(history).items()]
    return PageHistory(history.minutes, history.times, waits, load_peak(load))


def _rounded(values: list[float]) -> list[float]:
    return [round(value, _LOAD_DIGITS) for value in values]


def _page_query(load: DatabaseLoad, query: QueryLoad, whole: float) -> PageQuery:
    over_time = load.history.statements.get(query.id, []) if load.history else []
    return PageQuery(
        id=query.id, text=query.text, load=query.load, share=query.load / whole,
        waits=[PageWait(name, wait_words(name), amount) for name, amount in query.waits.items()],
        calls_per_second=query.calls_per_second, ms_per_call=query.ms_per_call, help=statement_help(load, query),
        over_time=_rounded(over_time))


def load_page(load: DatabaseLoad, read_at: datetime) -> LoadPage:
    """
    What kept an instance busy, each statement as a share of all its load.
    """
    whole = max(load.total, sum(query.load for query in load.queries))
    notes = [f"Its load over time couldn't be read ({_why(code, PERMISSIONS[part])}), so this is the average alone."
             for part, code in load.errors.items()]
    return LoadPage(load.member, load.hours, load.total, load.vcpus, load_verdict(load),
                    [_page_query(load, query, whole) for query in load.queries], _page_history(load), notes, read_at)


def load_window(since: str, until: str) -> tuple[int, datetime | None]:
    """
    How many hours an address asks for, and when they end (None for now): since= '24h' or a time (LOAD_HOURS when ''),
    until= a time. Raises ValueError for a window that's empty, or longer than LONGEST_LOAD_HOURS.
    """
    now = _utcnow()
    end = parse_time(until, now) if until else None
    start = parse_time(since, now) if since else (end or now) - timedelta(hours=LOAD_HOURS)
    hours = math.ceil(((end or now) - start) / timedelta(hours=1)) if start is not None else 0
    if not 1 <= hours <= LONGEST_LOAD_HOURS:
        raise ValueError(f"The queries are read for at most {LONGEST_LOAD_HOURS // 24} days at a time: pick fewer.")
    return hours, end


class RDSPages:
    """
    The databases' pages and their load, each kept for PAGE_KEPT seconds.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[Any, ...], tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def _keep(self, key: tuple[Any, ...], refresh: bool, read: Callable[[Any], Any]) -> Any:
        """
        What's kept under `key` while it's fresh, else what `read` makes with the analyzer.
        """
        with self._lock:
            read_before, page = self._kept.get(key, (0.0, None))
            if page is not None and not refresh and time.monotonic() - read_before < PAGE_KEPT:
                return page
            page = read(self.runner.core(SERVICE))
            self._kept[key] = (time.monotonic(), page)
            return page

    def page(self, ref: str, *, days: int = USAGE_DAYS, until: date | None = None, refresh: bool = False) -> DatabasePage:
        """
        The page of the database `ref` ('instance/orders-db') over the last `days` (up to the day `until` when given).
        Raises ValueError for a window it can't read, and _Hint when there's no such database.
        """
        if not 1 <= days <= LONGEST_DAYS:
            raise ValueError(f"days= is 1 to {LONGEST_DAYS}; got {days}")
        return self._keep(("page", ref, days, until), refresh,
                          lambda core: database_page(core.database(ref, days=days, until=until), core.prices))

    def load(self, ref: str, *, member: str = "", since: str = "", until: str = "",
             refresh: bool = False) -> LoadPage:
        """
        The statements that kept `member` (the writer unless named) busy from `since` (the last LOAD_HOURS when '') to
        `until` (now when '').
        """
        hours, end = load_window(since, until)
        return self._keep(("load", ref, member, hours, end), refresh,
                          lambda core: load_page(core.load(ref, member=member, hours=hours, end=end), _utcnow()))
