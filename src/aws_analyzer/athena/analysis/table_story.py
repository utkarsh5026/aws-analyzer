"""
What one table's page says, pure: the verdict (does it answer, and what does asking it cost), the checks that passed,
and the SQL worth copying: a cheap first query, loading its partitions, and a partitioned Parquet copy.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ..._kit.fmt import _plural, human_money, human_size
from ..helpers import is_columnar
from ..models import Table
from .cost import scan_cost
from .listing import TableStanding, answers_nothing, lacks_partitions
from .region import RegionVerdict
from .sql import ctas_sql, repair_sql, sample_sql


@dataclass
class Snippet:
    """
    A statement to copy, and what it does.
    """

    title: str
    sql: str


def _size_words(table: Table) -> str:
    location = table.location
    if location is None or location.state != "ok":
        return ""
    at_least = "" if location.complete else "at least "
    return f"{at_least}{human_size(location.size)} in {_plural(location.files, 'file')}"


def _folder_sentence(table: Table) -> str:
    size = _size_words(table)
    return f"Its folder holds {size}." if size else ""


def _broken_verdict(table: Table) -> RegionVerdict:
    state = table.location.state if table.location else ""
    if state == "no bucket":
        why = "the bucket it points at doesn't exist"
    elif state == "empty":
        why = "the folder it points at is empty"
    else:
        keys = " and ".join(key.name for key in table.partition_keys)
        why = f"it's partitioned by {keys}, and the catalog has none of its partitions"
    return RegionVerdict(f"Every query on it returns no rows: {why}.", table.location_uri, "bad")


def _costly_verdict(standing: TableStanding) -> RegionVerdict:
    table, count = standing.table, len(standing.queries)
    ran = f"{'1 query' if count == 1 else f'{count} queries'} cost {human_money(standing.cost)}"
    why = ("it has no partitions, so each query reads all of it" if not table.is_partitioned
           else "some queries don't filter on its partitions, so they read every one")
    return RegionVerdict(f"It costs more than it should: {why}.", f"{ran}. {_folder_sentence(table)}".strip(), "warn")


def table_verdict(standing: TableStanding, prices: dict[str, Any]) -> RegionVerdict:
    """
    The one sentence a table's page opens with.
    """
    table = standing.table
    if answers_nothing(table):
        return _broken_verdict(table)
    if any(level == "warn" for level, _ in standing.findings):
        return _costly_verdict(standing)
    if table.is_view:
        return RegionVerdict("It's a view: a saved query, so asking it costs what the tables under it cost.", "", "")
    if table.location is None or table.location.state != "ok":
        return RegionVerdict("Its folder couldn't be checked, so whether it holds data isn't known.",
                             table.location_uri, "")
    most = human_money(scan_cost(table.location.size, prices))
    return RegionVerdict("It holds data and is set up to be read cheaply." if not standing.findings
                         else "It holds data; it could be cheaper to read.",
                         f"{_size_words(table)}: reading all of it once costs about {most}.",
                         "ok" if not standing.findings else "")


def table_checks(standing: TableStanding) -> list[str]:
    """
    What was checked about a table and found fine.
    """
    table = standing.table
    if table.is_view:
        return []
    is_there = table.location is not None and table.location.state == "ok"
    checks = [
        (is_there, "Its folder holds files"),
        (table.is_partitioned and not lacks_partitions(table), "Its partitions are loaded"),
        (is_columnar(table.format), f"Stored as {table.format}, read by column"),
        (bool(standing.queries) and table.is_partitioned and standing.status.label != "Read in full",
         "Its queries filter on its partitions"),
    ]
    return [words for passed, words in checks if passed]


def table_snippets(table: Table, findings: list[tuple[str, str]]) -> list[Snippet]:
    """
    The SQL to copy for a table: a cheap first query, MSCK REPAIR TABLE when its partitions aren't loaded, and CREATE
    TABLE AS to Parquet when a finding asks for it. Nothing for a view.
    """
    if table.is_view:
        return []
    newest = table.newest_partitions[0] if table.newest_partitions else None
    title = "A first query (reads one partition)" if table.is_partitioned else "A first query"
    snippets = [Snippet(title, sample_sql(table, newest))]
    if lacks_partitions(table) and any("the catalog has no partitions" in text for _, text in findings):
        snippets.append(Snippet("Load its partitions from its folder", repair_sql(table)))
    if any(words in text for _, text in findings for words in ("CREATE TABLE AS", "stored as")):
        snippets.append(Snippet("Copy it to Parquet, partitioned (run it in Athena)", ctas_sql(table)))
    return snippets
