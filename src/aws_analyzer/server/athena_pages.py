"""
Athena and the Glue Data Catalog as one page of data (GET /api/athena/overview?since=&until=, web/src/ui/athena/): the region
read once (workgroups, the queries of the last days, the catalog with each table's folder checked, the crawlers), then
everything the page's tabs show worked out from it by the pure athena/analysis/: the verdict and the checks that
passed, the numbers, each query on one line, the kinds of query and what would make each cheaper, why queries failed,
how each table and crawler stands, and what each workgroup spent. No query is ever run.
"""

from __future__ import annotations

import math
import threading
import time
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Any

from .._kit.answers import QuickAnswer
from .._kit.fmt import _utcnow, human_money, parse_time
from ..athena.analysis.answers import region_answers
from ..athena.analysis import cost, listing, region
from ..athena.analysis.failures import did_not_finish, failure_kind
from ..athena.analysis.findings import monthly, overview_findings
from ..athena.analysis.sql import normalize_sql, tables_in_sql
from ..athena.helpers import one_line
from ..athena.models import Crawler, Overview, Query, QueryShape
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "athena"
USUAL_SINCE = "7d"
OVERVIEW_KEPT = 120.0
MOST_KINDS = 40
CHART_KINDS = 4
SQL_CHARS = 400
WORTH_CHANGING = 0.10
_ALMOST = 0.01

_UNREAD = {
    "workgroups": "The workgroups couldn't be read ({code}): it takes athena:ListWorkGroups and athena:GetWorkGroup.",
    "queries": "Past queries couldn't be read ({code}): it takes athena:ListQueryExecutions and "
               "athena:BatchGetQueryExecution.",
    "databases": "The Glue Data Catalog couldn't be read ({code}): it takes glue:GetDatabases and glue:GetTables.",
    "crawlers": "The crawlers couldn't be read ({code}): it takes glue:GetCrawlers and glue:GetCrawlerMetrics.",
}
_IN_THE_PAGE = (
    ("table_info('<database.table>') lists its columns", "its page in the Tables tab lists its columns"),
    ("check the name with catalog()", "check the name in the Tables tab"),
    ("catalog() lists the databases", "the Tables tab lists the databases"),
    ("look at the table in table_info()", "look at the table's page"),
    ("read the message, then query('<id>') for the whole query", "read the message, then open the query"),
)


@dataclass
class ListedQuery:
    """
    A past query on one line: its SQL cut short, how it ended, what it read and cost, the tables it names, `kind`
    (its place in the page's kinds of query, None past the ones sent) and `failure` (Athena's code) when it didn't
    finish.
    """

    id: str
    sql: str
    state: str
    workgroup: str
    database: str
    submitted: datetime | None
    seconds: float | None
    scanned: int
    cost: float
    tables: list[str]
    reused: bool = False
    kind: int | None = None
    failure: str = ""
    error: str = ""


@dataclass
class QueryKind:
    """
    A kind of query (the same SQL but for its values): what its runs cost and scanned, its share of the bill, its
    newest run, and what would make it cheaper. `schedule` says when it runs on most days.
    """

    sql: str
    runs: int
    failed: int
    scanned: int
    cost: float
    share: float
    last: datetime | None
    last_id: str
    workgroups: list[str]
    tables: list[str]
    steps: list[str] = field(default_factory=list)
    schedule: str = ""


@dataclass
class ListedCause:
    """
    Why some queries didn't finish, in words for the page, and the IDs of the queries, newest first.
    """

    kind: str
    title: str
    meaning: str
    fix: str
    count: int
    message: str
    workgroups: list[str]
    queries: list[str]


@dataclass
class ListedTable:
    """
    A catalog table on one line: how it stands, its format and partition keys, its folder, and its queries.
    """

    name: str
    database: str
    is_view: bool
    format: str
    keys: list[str]
    projected: bool
    location: str
    updated: datetime | None
    status: str
    tone: str
    queries: int
    cost: float
    columns: int
    findings: list[PageFinding] = field(default_factory=list)


@dataclass
class ListedCrawler:
    """
    A crawler on one line, with what it needs: its schedule in words, its last crawl and the tables it changed.
    """

    name: str
    status: str
    tone: str
    database: str
    runs: str
    schedule: str
    last: datetime | None
    seconds: float | None
    created: int | None
    updated: int | None
    deleted: int | None
    targets: list[str]
    error: str
    findings: list[PageFinding] = field(default_factory=list)


@dataclass
class ListedWorkgroup:
    """
    A workgroup and what its queries did in the window.
    """

    name: str
    state: str
    engine: str
    output: str
    limit: int | None
    queries: int
    failed: int
    scanned: int
    cost: float
    largest: int
    error: str
    findings: list[PageFinding] = field(default_factory=list)


@dataclass
class Totals:
    """
    The strip's numbers; None for what wasn't read.
    """

    queries: int | None
    failed: int | None
    scanned: int | None
    cost: float | None
    monthly: float | None
    tables: int | None
    broken_tables: int
    databases: int | None
    crawlers: int | None
    stuck_crawlers: int


@dataclass
class AthenaPage:
    """
    The region's page (see this module's docstring).
    """

    region: str
    days: int
    read_at: datetime
    verdict: region.RegionVerdict
    verdicts: dict[str, region.RegionVerdict]
    answers: dict[str, list[PageAnswer]]
    passing: list[str]
    totals: Totals
    daily: list[cost.DayOfQueries]
    findings: list[PageFinding]
    queries: list[ListedQuery]
    kinds: list[QueryKind]
    causes: list[ListedCause]
    tables: list[ListedTable]
    crawlers: list[ListedCrawler]
    workgroups: list[ListedWorkgroup]
    notes: list[str]
    prices: str


def in_page_words(text: str) -> str:
    """
    A sentence with the notebook calls that hold a placeholder turned into where the page shows the same.
    """
    for call, words in _IN_THE_PAGE:
        text = text.replace(call, words)
    return text


def in_page(findings: list[tuple[str, str]]) -> list[PageFinding]:
    """
    Findings as the page draws them, in its own words.
    """
    return page_findings([(level, in_page_words(text)) for level, text in findings])


def _in_page_answer(answer: QuickAnswer) -> QuickAnswer:
    return replace(answer, headline=in_page_words(answer.headline), points=[in_page_words(p) for p in answer.points])


def listed_query(query: Query, prices: dict[str, Any], kind: int | None = None) -> ListedQuery:
    """
    A past query on one line.
    """
    failure = failure_kind(query.error_message) if did_not_finish(query) else ""
    return ListedQuery(
        id=query.id, sql=one_line(query.sql, SQL_CHARS), state=query.state, workgroup=query.workgroup,
        database=query.database, submitted=query.submitted, seconds=query.seconds, scanned=query.scanned_bytes,
        cost=cost.query_cost(query, prices), tables=sorted(tables_in_sql(query.sql, query.database)),
        reused=query.reused, kind=kind, failure=failure, error=one_line(query.error_message, SQL_CHARS))


def price_words(prices: dict[str, Any]) -> str:
    """
    What the page's costs are worked out from.
    """
    return f"Estimates at {human_money(prices['scanned_tb'])} per TB scanned; failed queries and DDL are free."


class _Reading:
    """
    One Overview turned into the page, what several parts of it need worked out once.
    """

    def __init__(self, overview: Overview, prices: dict[str, Any], now: datetime):
        self.overview, self.prices, self.now = overview, prices, now
        self.queries = overview.history.queries if overview.history else []
        self.shapes = cost.query_shapes(self.queries, prices)
        catalog = overview.catalog
        self.standings = listing.table_standings(catalog, self.queries, prices) if catalog else []
        self.crawlers = listing.crawlers_in_order(catalog.crawlers, now) if catalog else []

    def page(self) -> AthenaPage:
        overview, history = self.overview, self.overview.history
        return AthenaPage(
            region=overview.region, days=overview.days, read_at=self.now,
            verdict=region.region_verdict(overview, self.standings, self.shapes, self.now),
            verdicts=region.tab_verdicts(overview, self.standings, self.shapes, self.now),
            answers={tab: page_answers([_in_page_answer(answer) for answer in answers if answer]) for tab, answers in
                     region_answers(overview, self.standings, self.shapes).items()},
            passing=region.passing_checks(overview, self.standings, self.now), totals=self.totals(),
            daily=cost.cost_days(history, self.shapes[:CHART_KINDS], self.prices) if history else [],
            findings=in_page(overview_findings(overview, self.prices, self.now)), queries=self.listed(),
            kinds=[self.kind(shape) for shape in self.shapes[:MOST_KINDS]], causes=self.causes(),
            tables=[_listed_table(each) for each in self.standings],
            crawlers=[_listed_crawler(each, self.now) for each in self.crawlers],
            workgroups=[_listed_workgroup(each) for each in region.workgroup_lines(overview, self.prices)],
            notes=_notes(overview), prices=price_words(self.prices))

    def totals(self) -> Totals:
        history, catalog, queries = self.overview.history, self.overview.catalog, self.queries
        has_tables = catalog is not None and "databases" not in catalog.errors
        has_crawlers = catalog is not None and "crawlers" not in catalog.errors
        return Totals(
            queries=len(queries) if history else None,
            failed=sum(did_not_finish(query) for query in queries) if history else None,
            scanned=sum(query.scanned_bytes for query in queries) if history else None,
            cost=cost.total_cost(queries, self.prices) if history else None,
            monthly=monthly(history, self.prices) if history else None,
            tables=len(self.standings) if has_tables else None,
            broken_tables=sum(each.status.tone == "bad" for each in self.standings),
            databases=len(catalog.databases) if catalog and has_tables else None,
            crawlers=len(self.crawlers) if has_crawlers else None,
            stuck_crawlers=sum(listing.crawler_status(each, self.now).tone != "ok" for each in self.crawlers))

    def listed(self) -> list[ListedQuery]:
        places = {normalize_sql(shape.sql): place for place, shape in enumerate(self.shapes[:MOST_KINDS])}
        return [listed_query(query, self.prices, places.get(normalize_sql(query.sql))) for query in self.queries]

    def kind(self, shape: QueryShape) -> QueryKind:
        total = sum(each.cost for each in self.shapes)
        database = next((query.database for query in self.queries if query.id == shape.last_id), "")
        history = self.overview.history
        return QueryKind(
            sql=shape.sql.strip(), runs=shape.runs, failed=shape.failed, scanned=shape.scanned_bytes, cost=shape.cost,
            share=shape.cost / total if total else 0.0, last=shape.last, last_id=shape.last_id,
            workgroups=sorted(shape.workgroups), tables=sorted(tables_in_sql(shape.sql, database)),
            steps=region.cheaper_steps(shape, database, self.standings) if shape.cost >= WORTH_CHANGING else [],
            schedule=_schedule_words(cost.schedule_note(history, shape.sql)) if history and shape.cost else "")

    def causes(self) -> list[ListedCause]:
        return [ListedCause(each.kind, each.title, in_page_words(each.meaning), in_page_words(each.fix), each.count,
                            each.message, each.workgroups, [query.id for query in each.queries])
                for each in region.failure_causes(self.queries)]


def _schedule_words(note: str) -> str:
    return note.replace("The costliest ran", "It ran", 1)


def _listed_table(standing: listing.TableStanding) -> ListedTable:
    table = standing.table
    return ListedTable(
        name=table.full_name, database=table.database, is_view=table.is_view, format=table.format,
        keys=[key.name for key in table.partition_keys], projected=table.projection, location=table.location_uri,
        updated=table.updated, status=standing.status.label, tone=standing.status.tone,
        queries=len(standing.queries), cost=standing.cost, columns=len(table.columns) + len(table.partition_keys),
        findings=in_page(standing.findings))


def _listed_crawler(crawler: Crawler, now: datetime) -> ListedCrawler:
    status = listing.crawler_status(crawler, now)
    return ListedCrawler(
        name=crawler.name, status=status.label, tone=status.tone, database=crawler.database,
        runs=listing.schedule_words(crawler), schedule=crawler.schedule, last=crawler.last_start,
        seconds=crawler.last_runtime_s, created=crawler.tables_created, updated=crawler.tables_updated,
        deleted=crawler.tables_deleted, targets=crawler.targets, error=crawler.last_error,
        findings=in_page(listing.crawler_finding(crawler, now)))


def _listed_workgroup(line: region.WorkgroupLine) -> ListedWorkgroup:
    group = line.group
    return ListedWorkgroup(
        name=group.name, state=group.state, engine=group.engine_version, output=group.output_location,
        limit=group.bytes_cutoff, queries=line.queries, failed=line.failed, scanned=line.scanned, cost=line.cost,
        largest=line.largest, error=group.error, findings=in_page(line.findings))


def _notes(overview: Overview) -> list[str]:
    """
    What the page can't show, in words: the parts that couldn't be read, and where the reads stopped.
    """
    notes = [_UNREAD[part].format(code=code) for part, code in overview.errors.items() if part in _UNREAD]
    history, catalog = overview.history, overview.catalog
    if history:
        notes += [f"Workgroup {name}'s queries couldn't be read ({code})." for name, code in history.errors.items()]
    if history and history.truncated:
        notes.append("A workgroup ran more queries than were read: the counts and costs are of its newest ones.")
    if catalog and catalog.unchecked:
        notes.append(f"{catalog.unchecked} tables' folders weren't checked: only the first {catalog.checked} were.")
    for database in catalog.databases if catalog else []:
        if database.error:
            notes.append(f"Database {database.name}'s tables couldn't be listed ({database.error}).")
    return notes


def window_of(since: str, until: str) -> tuple[datetime, datetime]:
    """
    The window an address asks for: since= '7d' or a time (USUAL_SINCE when it says nothing), until= a time or now.
    """
    now = _utcnow()
    start, end = parse_time(since or USUAL_SINCE) or now, parse_time(until) if until else now
    if end is None or start >= end:
        raise ValueError("since= has to be before until= (and in the past).")
    return start, end


def days_between(start: datetime, end: datetime) -> int:
    """
    How many days a window covers, rounded up.
    """
    return max(1, math.ceil((end - start) / timedelta(days=1) - _ALMOST))


class AthenaPages:
    """
    The region's page, kept for OVERVIEW_KEPT so its tabs share one read; one read at a time.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner
        self._kept: dict[tuple[str, str], tuple[float, AthenaPage]] = {}
        self._lock = threading.Lock()

    def overview_page(self, *, since: str = "", until: str = "", refresh: bool = False) -> AthenaPage:
        """
        The page for the queries from `since` to `until`, read again when it's old or `refresh` is set.
        """
        start, end = window_of(since, until)
        with self._lock:
            kept = self._kept.get((since, until))
            if kept and not refresh and time.monotonic() - kept[0] < OVERVIEW_KEPT:
                return kept[1]
            core = self.runner.core(SERVICE)
            overview = core.overview(days=days_between(start, end), since=start, until=end)
            page = _Reading(overview, core.prices, _utcnow()).page()
            self._kept = {key: each for key, each in self._kept.items() if time.monotonic() - each[0] < OVERVIEW_KEPT}
            self._kept[(since, until)] = (time.monotonic(), page)
            return page
