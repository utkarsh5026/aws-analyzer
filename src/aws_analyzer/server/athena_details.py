"""
One thing of Athena's as data: a past query whole (its SQL, why it failed, the results it saved, the Python that runs
it again), a catalog table's page (its verdict, columns, partitions, size, the queries that read it and the SQL worth
copying), and what a new query would read and cost before anyone runs it. All of it is read; no query is run.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .._kit.errors import _Hint
from .._kit.fmt import _utcnow, human_money, human_size
from ..athena.analysis import cost, listing, table_story
from ..athena.analysis.findings import code_findings, detail_findings, table_findings
from ..athena.analysis.region import RegionVerdict
from ..athena.analysis.sql import filters_on, pandas_code, run_code, tables_in_sql
from ..athena.models import Column, QueryDetail, Table, TableReport
from .athena_pages import ListedQuery, days_between, in_page, listed_query, price_words, window_of
from .page_parts import PageFinding

ROWS_SHOWN = 50
MOST_QUERIES = 200
_UNREAD = {
    "statistics": "Its row counts couldn't be read ({code}): it takes athena:GetQueryRuntimeStatistics.",
    "results": "Its saved results couldn't be read ({code}): it takes athena:GetQueryResults, and s3:GetObject on "
               "the result location; the files may also have been deleted.",
    "queries": "The queries that read it couldn't be listed ({code}): it takes athena:ListQueryExecutions.",
}


@dataclass
class SavedRows:
    """
    The first rows a query saved in S3, as text; `truncated` when it saved more.
    """

    columns: list[str]
    types: list[str]
    rows: list[list[str | None]]
    truncated: bool


@dataclass
class QueryPage:
    """
    A past query whole.
    """

    query: ListedQuery
    sql: str
    error: str
    queued_seconds: float
    engine: str
    output: str
    rows_in: int | None
    rows_out: int | None
    results: SavedRows | None
    findings: list[PageFinding]
    boto3: str
    pandas: str
    notes: list[str]


@dataclass
class TableFacts:
    """
    What a table is and what its folder holds.
    """

    name: str
    database: str
    format: str
    is_view: bool
    columns: list[Column]
    keys: list[Column]
    partitions: int | None
    partitions_complete: bool
    projected: bool
    newest_partitions: list[list[str]]
    location: str
    state: str
    size: int
    files: int
    complete: bool
    newest_file: datetime | None
    created: datetime | None
    updated: datetime | None
    view_sql: str


@dataclass
class TablePage:
    """
    A catalog table's page.
    """

    region: str
    days: int
    read_at: datetime
    verdict: RegionVerdict
    passing: list[str]
    table: TableFacts
    findings: list[PageFinding]
    queries: list[ListedQuery]
    query_count: int
    failed: int
    scanned: int
    cost: float
    full_scan_cost: float
    snippets: list[table_story.Snippet]
    notes: list[str]
    prices: str


@dataclass
class PlannedTable:
    """
    A table a new query names: what its folder holds, its partition keys, and whether the query filters on them.
    """

    name: str
    format: str
    size: int | None
    complete: bool
    keys: list[str]
    is_filtered: bool


@dataclass
class PlanPage:
    """
    What a new query would read and cost at most, what to change first, and the Python that runs it.
    """

    verdict: RegionVerdict
    tables: list[PlannedTable]
    most_scanned: int | None
    most_cost: float | None
    findings: list[PageFinding]
    boto3: str
    pandas: str
    notes: list[str] = field(default_factory=list)


def _notes(errors: dict[str, str]) -> list[str]:
    return [_UNREAD[part].format(code=code) for part, code in errors.items() if part in _UNREAD]


def _saved_rows(detail: QueryDetail) -> SavedRows | None:
    results = detail.results
    if results is None or not results.columns:
        return None
    rows = [[None if value is None else str(value) for value in row] for row in results.rows]
    return SavedRows(results.columns, results.types, rows, results.truncated)


def query_page(core: Any, query_id: str) -> QueryPage:
    """
    A past query whole, with the first ROWS_SHOWN rows it saved.
    """
    detail = core.query(query_id, rows=ROWS_SHOWN)
    query, prices = detail.query, core.prices
    return QueryPage(
        query=listed_query(query, prices), sql=query.sql.strip(), error=query.error_message,
        queued_seconds=(query.queued_ms or 0) / 1000, engine=query.engine_version, output=query.output_location,
        rows_in=detail.rows_in, rows_out=detail.rows_out, results=_saved_rows(detail),
        findings=in_page(detail_findings(detail, prices)),
        boto3=run_code(query.sql, database=query.database, workgroup=query.workgroup, region=core.region),
        pandas=pandas_code(query.sql, database=query.database, workgroup=query.workgroup),
        notes=_notes(detail.errors))


def _facts(table: Table) -> TableFacts:
    location = table.location
    return TableFacts(
        name=table.full_name, database=table.database, format=table.format, is_view=table.is_view,
        columns=table.columns, keys=table.partition_keys, partitions=table.partitions,
        partitions_complete=table.partitions_complete, projected=table.projection,
        newest_partitions=table.newest_partitions, location=table.location_uri,
        state=location.state if location else "", size=location.size if location else 0,
        files=location.files if location else 0, complete=location.complete if location else True,
        newest_file=location.newest if location else None, created=table.created, updated=table.updated,
        view_sql=table.view_sql)


def _standing(report: TableReport, prices: dict[str, Any]) -> listing.TableStanding:
    findings = table_findings(report.table, report.queries, prices)
    return listing.TableStanding(report.table, listing.table_status(report.table, findings), findings,
                                 report.queries, cost.total_cost(report.queries, prices))


def table_page(core: Any, name: str, *, since: str = "", until: str = "") -> TablePage:
    """
    A catalog table's page ('sales.orders'), with the queries from `since` to `until` that read it.
    """
    start, end = window_of(since, until)
    try:
        report = core.table_report(name, since=start, until=end)
    except _Hint as exc:
        raise LookupError(str(exc)) from exc
    table, prices = report.table, core.prices
    standing = _standing(report, prices)
    snippets = table_story.table_snippets(table, standing.findings)
    return TablePage(
        region=core.region, days=days_between(start, end), read_at=_utcnow(), verdict=table_story.table_verdict(standing, prices),
        passing=table_story.table_checks(standing), table=_facts(table),
        findings=in_page(_pointing_below(standing.findings, table)),
        queries=[listed_query(query, prices) for query in report.queries[:MOST_QUERIES]],
        query_count=len(report.queries), failed=sum(query.failed for query in report.queries),
        scanned=sum(query.scanned_bytes for query in report.queries), cost=standing.cost,
        full_scan_cost=cost.scan_cost(table.location.size, prices) if table.location else 0.0, snippets=snippets,
        notes=_notes(report.errors), prices=price_words(prices))


def _pointing_below(findings: list[tuple[str, str]], table: Table) -> list[tuple[str, str]]:
    """
    A table's findings on its own page: the SQL they name in table_info() is further down it.
    """
    call = f"table_info('{table.full_name}')"
    return [(level, text.replace(f"(the SQL is in {call})", "(the SQL is on this page)")
             .replace(f"(see {call})", "(the SQL is on this page)" if "CREATE TABLE AS" in text else "").strip())
            for level, text in findings]


def _planned(table: Table, sql: str) -> PlannedTable:
    location = table.location
    is_listed = location is not None and location.state == "ok"
    keys = [key.name for key in table.partition_keys]
    return PlannedTable(table.full_name, table.format or ("view" if table.is_view else ""),
                        location.size if location and is_listed else None,
                        location.complete if location else True, keys, bool(keys) and filters_on(sql, keys))


def _plan_verdict(planned: list[PlannedTable], most: int | None, dollars: float | None) -> RegionVerdict:
    if not planned:
        return RegionVerdict("It names no table that could be read, so what it costs isn't known.", "", "")
    whole = [each.name for each in planned if each.keys and not each.is_filtered]
    if most is None or dollars is None:
        return RegionVerdict("What it reads isn't known: none of its tables' folders could be listed.", "", "")
    at_most = f"At most {human_size(most)}, {human_money(dollars)} a run"
    if whole:
        return RegionVerdict(f"It reads every partition of {whole[0]}: filter on its partitions first.",
                             f"{at_most}.", "warn")
    if any(each.is_filtered for each in planned):
        return RegionVerdict(f"{at_most}, and less: it filters on a partition.", "", "ok")
    return RegionVerdict(f"{at_most}.", "Naming only the columns you need on a Parquet or ORC table reads less.",
                         "ok" if dollars < 1 else "warn")


def plan_page(core: Any, sql: str, *, database: str = "", workgroup: str = "") -> PlanPage:
    """
    What a query that hasn't run would read and cost at most: the tables its SQL names, their folders' sizes and
    whether it filters on their partitions, with the Python that runs it.
    """
    if not sql.strip():
        raise ValueError("Write a query first: SELECT ... FROM database.table")
    tables, missing = core.tables_named(tables_in_sql(sql, database))
    planned = [_planned(table, sql) for table in tables]
    sizes = [each.size for each in planned if each.size is not None]
    most = sum(sizes) if sizes else None
    dollars = cost.scan_cost(most, core.prices) if most is not None else None
    notes = [f"{name} couldn't be read: {why}" for name, why in missing.items()]
    if any(not each.complete for each in planned):
        notes.append("A table's folder holds more files than were listed, so it may read more than this.")
    return PlanPage(
        verdict=_plan_verdict(planned, most, dollars), tables=planned, most_scanned=most, most_cost=dollars,
        findings=in_page(code_findings(sql, tables, core.prices)),
        boto3=run_code(sql, database=database, workgroup=workgroup, region=core.region),
        pandas=pandas_code(sql, database=database, workgroup=workgroup), notes=notes)
