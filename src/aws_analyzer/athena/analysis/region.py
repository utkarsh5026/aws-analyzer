"""
What a region's Athena and Glue page says, pure: the verdict (one sentence, the numbers behind it and where to look),
the checks that passed, each kind of query with what would make it cheaper, why queries failed in plain words, and what
each workgroup spent. All of it comes from the Overview already read; nothing here reads AWS.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from ..._kit.fmt import _plural, _share, human_money, human_size
from ..models import FailureGroup, Overview, Query, QueryShape, Workgroup
from .cost import total_cost
from .failures import did_not_finish, failure_kind, group_failures
from .findings import COSTLY, FAILED_SHARE, crawler_findings, workgroup_findings
from .listing import TableStanding, answers_nothing, crawler_status
from .sql import filters_on, tables_in_sql

MOST_NAMED = 3
_FAILED_AT_LEAST = 3
_REPEATED = 3
_MOST_OF_THE_BILL = 0.5
_SHORT_NAMES = {"HIVE_": "", "S3_": "S3 "}


@dataclass
class RegionVerdict:
    """
    The page's first sentence (`headline`), the numbers behind it (`detail`), its tone ('bad', 'warn', 'ok', or ''
    when there's nothing to judge) and the tab that shows more ('failures', 'tables', 'costs', 'crawlers' or '').
    """

    headline: str
    detail: str
    tone: str
    tab: str = ""


@dataclass
class FailureCause:
    """
    Why some queries didn't finish: Athena's code (`kind`) and its words (`title`), what it means and what to do,
    how many queries it stopped, the newest message, and the queries, newest first.
    """

    kind: str
    title: str
    meaning: str
    fix: str
    count: int
    message: str
    workgroups: list[str]
    queries: list[Query] = field(default_factory=list)


@dataclass
class WorkgroupLine:
    """
    A workgroup with what its queries did in the window: how many, how many didn't finish, what they scanned and
    cost, the largest scan, and its findings.
    """

    group: Workgroup
    queries: int = 0
    failed: int = 0
    scanned: int = 0
    cost: float = 0.0
    largest: int = 0
    findings: list[tuple[str, str]] = field(default_factory=list)


def named(names: list[str]) -> str:
    """
    'a', 'a and b', 'a, b and c', or 'a, b and 3 more'.
    """
    if len(names) > MOST_NAMED:
        return f"{', '.join(names[:MOST_NAMED - 1])} and {len(names) - MOST_NAMED + 1} more"
    if len(names) > 1:
        return f"{', '.join(names[:-1])} and {names[-1]}"
    return names[0] if names else ""


def _queries_words(count: int) -> str:
    return "1 query" if count == 1 else f"{count:,} queries"


def failure_title(kind: str) -> str:
    """
    Athena's code in words: 'TABLE_NOT_FOUND' -> 'Table not found', 'HIVE_BAD_DATA' -> 'Bad data'.
    """
    for prefix, words in _SHORT_NAMES.items():
        if kind.startswith(prefix):
            rest = kind[len(prefix):].replace("_", " ").lower()
            return f"{words}{rest}" if words else rest.capitalize()
    return "Another error" if kind == "OTHER" else kind.replace("_", " ").capitalize()


def failure_causes(queries: list[Query]) -> list[FailureCause]:
    """
    Why queries failed (or hit their workgroup's scan limit), the most common first, each with its queries.
    """
    stopped = [query for query in queries if did_not_finish(query)]
    return [_cause_of(group, stopped) for group in group_failures(stopped)]


def _cause_of(group: FailureGroup, stopped: list[Query]) -> FailureCause:
    mine = [query for query in stopped if failure_kind(query.error_message) == group.kind]
    return FailureCause(group.kind, failure_title(group.kind), group.meaning, group.fix, group.count, group.message,
                        sorted(group.workgroups), mine)


def failed_share(overview: Overview) -> float:
    """
    The share of the window's queries that failed or hit a scan limit, 0 when there were none.
    """
    queries = overview.history.queries if overview.history else []
    return _share(sum(did_not_finish(query) for query in queries), len(queries))


def _failing(overview: Overview) -> str:
    queries = overview.history.queries if overview.history else []
    causes = failure_causes(queries)
    count = sum(cause.count for cause in causes)
    if count < _FAILED_AT_LEAST or failed_share(overview) < FAILED_SHARE:
        return ""
    top = causes[0]
    return (f"{count} of {_queries_words(len(queries))} failed, {top.count} of them with "
            f"'{top.title.lower()}'")


def _broken(standings: list[TableStanding]) -> str:
    broken = [each.table.full_name for each in standings if answers_nothing(each.table)]
    if not broken:
        return ""
    return f"queries on {named(broken)} return no rows"


def _spending(shapes: list[QueryShape]) -> str:
    total = sum(shape.cost for shape in shapes)
    if not shapes or shapes[0].cost < COSTLY or shapes[0].cost < total * _MOST_OF_THE_BILL:
        return ""
    top = shapes[0]
    ran = "in one run" if top.runs == 1 else f"over {top.runs} runs"
    return f"one query is {top.cost / total:.0%} of what queries cost, {human_money(top.cost)} {ran}"


def _crawling(overview: Overview, now: datetime) -> str:
    crawlers = overview.catalog.crawlers if overview.catalog else []
    stuck = [each.name for each in crawlers if crawler_status(each, now).tone in ("bad", "warn")]
    if not stuck:
        return ""
    return f"{_plural(len(stuck), 'crawler')} {'needs' if len(stuck) == 1 else 'need'} a look ({named(stuck)})"


def _sentence(text: str) -> str:
    return f"{text[:1].upper()}{text[1:]}."


def region_verdict(overview: Overview, standings: list[TableStanding], shapes: list[QueryShape],
                   now: datetime) -> RegionVerdict:
    """
    The one sentence the page opens with: failing queries first, then tables that answer nothing, a query that makes
    most of the bill, and crawlers that stopped; the others that hold go in the line under it.
    """
    problems = [
        ("failures", "bad", _failing(overview)),
        ("tables", "bad", _broken(standings)),
        ("costs", "warn", _spending(shapes)),
        ("crawlers", "warn", _crawling(overview, now)),
    ]
    found = [(tab, tone, text) for tab, tone, text in problems if text]
    if not found:
        return _calm_verdict(overview)
    tab, tone, first = found[0]
    detail = " ".join(_sentence(text) for _, _, text in found[1:])
    return RegionVerdict(_sentence(first), detail or _counted(overview), tone, tab)


def tab_verdicts(overview: Overview, standings: list[TableStanding], shapes: list[QueryShape],
                 now: datetime) -> dict[str, RegionVerdict]:
    """
    What each tab opens with: 'costs', 'failures', 'tables' and 'crawlers'.
    """
    return {"costs": _costs_verdict(overview, shapes), "failures": _failures_verdict(overview),
            "tables": _tables_verdict(standings), "crawlers": _crawlers_verdict(overview, now)}


def _costs_verdict(overview: Overview, shapes: list[QueryShape]) -> RegionVerdict:
    total = sum(shape.cost for shape in shapes)
    unlimited = [group.name for group in overview.workgroups if not group.bytes_cutoff and not group.error]
    limits = f"No limit on what one query may scan in {named(unlimited)}." if unlimited else ""
    if not total:
        return RegionVerdict("Queries cost nothing here.", "None of them scanned data Athena bills for.", "")
    spending = _spending(shapes)
    if spending:
        return RegionVerdict(_sentence(spending), limits, "warn", "costs")
    return RegionVerdict(f"Queries cost {human_money(total)}, and no single one makes most of it.", limits,
                         "ok" if total < COSTLY else "")


def _failures_verdict(overview: Overview) -> RegionVerdict:
    queries = overview.history.queries if overview.history else []
    causes = failure_causes(queries)
    if not causes:
        return RegionVerdict("No query failed.", f"{_queries_words(len(queries))} read.", "ok" if queries else "")
    count = sum(cause.count for cause in causes)
    top = causes[0]
    share = failed_share(overview)
    is_bad = share >= FAILED_SHARE and count >= _FAILED_AT_LEAST
    return RegionVerdict(f"{count} of {_queries_words(len(queries))} failed ({share:.0%}).",
                         f"The most common, {top.title.lower()}: {top.meaning}.", "bad" if is_bad else "warn")


def _tables_verdict(standings: list[TableStanding]) -> RegionVerdict:
    whole = [each.table.full_name for each in standings if each.status.label == "Read in full"]
    detail = f"Queries read more than they need of {named(whole)}." if whole else ""
    broken = _broken(standings)
    if broken:
        return RegionVerdict(_sentence(broken), detail, "bad")
    if whole:
        return RegionVerdict(detail, "Partitions and filters on them make those queries cheaper.", "warn")
    if not standings:
        return RegionVerdict("The catalog has no tables here.", "", "")
    return RegionVerdict("Every table checked holds data, and none is read in full.",
                         f"{_plural(len(standings), 'table')}.", "ok")


def _crawlers_verdict(overview: Overview, now: datetime) -> RegionVerdict:
    crawlers = overview.catalog.crawlers if overview.catalog else []
    if not crawlers:
        return RegionVerdict("There are no crawlers here.", "Tables can also be made with CREATE EXTERNAL TABLE.", "")
    stuck = _crawling(overview, now)
    if not stuck:
        return RegionVerdict("Every crawler's last crawl worked.", f"{_plural(len(crawlers), 'crawler')}.", "ok")
    has_failed = any(crawler_status(each, now).tone == "bad" for each in crawlers)
    return RegionVerdict(_sentence(stuck), "New folders and columns don't reach their tables until they run.",
                         "bad" if has_failed else "warn")


def _counted(overview: Overview) -> str:
    queries = overview.history.queries if overview.history else []
    tables = overview.catalog.tables if overview.catalog else []
    return f"{_queries_words(len(queries))} in {_plural(overview.days, 'day')}, {_plural(len(tables), 'table')}."


def _calm_verdict(overview: Overview) -> RegionVerdict:
    if overview.history is None and overview.errors:
        return RegionVerdict("Athena's queries couldn't be read.", "What was read is below.", "")
    has_tables = bool(overview.catalog and overview.catalog.tables)
    if not (overview.history and overview.history.queries):
        words = "No query ran here" if has_tables else "Nothing here yet: no query ran and the catalog has no tables"
        return RegionVerdict(f"{words}.", _counted(overview), "")
    return RegionVerdict("Queries finish, their tables hold data, and nothing costs more than it should.",
                         _counted(overview), "ok")


def passing_checks(overview: Overview, standings: list[TableStanding], now: datetime) -> list[str]:
    """
    What was checked and found fine, only for what was read.
    """
    history, groups = overview.history, [g for g in overview.workgroups if not g.error]
    checked = [each.table for each in standings if each.table.location]
    crawlers = overview.catalog.crawlers if overview.catalog else []
    checks = [
        (bool(history and history.queries), failed_share(overview) < FAILED_SHARE, "Queries finish"),
        (bool(checked), not any(answers_nothing(table) for table in checked), "Every table checked holds data"),
        (bool(standings), not any(each.status.label == "Read in full" for each in standings),
         "No costly full scans"),
        (bool(groups), all(group.bytes_cutoff for group in groups), "Every workgroup limits a query's scan"),
        (bool(groups), all(group.output_location for group in groups), "Every workgroup says where results go"),
        (bool(groups), not any("version 2" in group.engine_version for group in groups), "No old engine versions"),
        (bool(crawlers), not crawler_findings(crawlers, now), "Crawlers run on time"),
    ]
    return [words for was_read, passed, words in checks if was_read and passed]


def workgroup_lines(overview: Overview, prices: dict[str, Any]) -> list[WorkgroupLine]:
    """
    Every workgroup with what its queries did and cost, the one that spent the most first.
    """
    queries = overview.history.queries if overview.history else []
    lines = [_workgroup_line(group, [q for q in queries if q.workgroup == group.name], overview, prices)
             for group in overview.workgroups]
    return sorted(lines, key=lambda line: (-line.cost, -line.queries, line.group.name))


def _workgroup_line(group: Workgroup, mine: list[Query], overview: Overview,
                    prices: dict[str, Any]) -> WorkgroupLine:
    return WorkgroupLine(group, len(mine), sum(did_not_finish(q) for q in mine), sum(q.scanned_bytes for q in mine),
                         total_cost(mine, prices), max((q.scanned_bytes for q in mine), default=0),
                         workgroup_findings([group], overview.history, prices))


def cheaper_steps(shape: QueryShape, database: str, standings: list[TableStanding]) -> list[str]:
    """
    What would make a kind of query cheaper, in the order worth trying: fix the tables it reads whole, name only the
    columns it needs, and reuse its last result when it runs again and again.
    """
    reads = tables_in_sql(shape.sql, database)
    steps = []
    for standing in standings:
        table = standing.table
        if table.full_name not in reads or table.is_view:
            continue
        if not table.is_partitioned:
            steps.append(f"Partition {table.full_name}: it has no partitions, so each run reads all of it"
                         f"{_format_words(standing)}.")
        elif not filters_on(shape.sql, [key.name for key in table.partition_keys]):
            keys = " and ".join(key.name for key in table.partition_keys)
            steps.append(f"Filter {table.full_name} on {keys}, so a run reads only the partitions it needs.")
    if shape.select_star:
        steps.append("Name the columns it needs instead of SELECT *: a Parquet or ORC table then reads only those.")
    if shape.runs >= _REPEATED:
        average = human_size(shape.scanned_bytes / shape.runs)
        steps.append(f"Turn on query result reuse, or keep its answer in a table with CREATE TABLE AS: it ran "
                     f"{shape.runs} times, reading {average} each.")
    return steps


def _format_words(standing: TableStanding) -> str:
    is_row_format = standing.table.format in ("CSV", "JSON", "Text")
    return f". Store it as Parquet while you do, since {standing.table.format} is read whole" if is_row_format else ""
