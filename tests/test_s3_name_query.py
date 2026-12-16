"""
The S3 browser's search language as the server reads it (web/src/lib/nameQuery.test.ts checks the page's copy).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import pytest

from aws_analyzer.s3.analysis.name_query import KIND_PROBLEM, parse_name_query, split_terms
from aws_analyzer.s3.explorer.navigator import _types_of

NOW = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)


@dataclass
class Item:
    """
    An entry as the search sees it.
    """

    name: str
    key: str = ""
    kind: str = "file"
    size: int | None = 0
    modified: object = None
    storage_class: str = ""
    archived: bool = False
    types: list[str] = field(default_factory=list)


def _file(key: str, *, size: int = 0, days_old: float = 1, storage: str = "", archived: bool = False) -> Item:
    """
    A file at `key`, its types from its name.
    """
    name = key.rsplit("/", 1)[-1]
    return Item(name, key, size=size, modified=NOW - timedelta(days=days_old), storage_class=storage,
                archived=archived, types=sorted(_types_of(name)))


ENTRIES = [
    _file("raw/report.csv", size=2_000, days_old=2),
    _file("raw/report.json", size=500, days_old=40),
    _file("tmp/report.json", size=10, days_old=1),
    _file("raw/q3 report.csv.gz", size=200 * 1024**2, days_old=100, storage="GLACIER", archived=True),
    _file("raw/part-0001.parquet", size=5_000, days_old=3, storage="STANDARD_IA"),
    Item("reports/", "raw/reports/", kind="folder", size=None),
]


def _found(text: str) -> list[str]:
    """
    The keys a search finds among ENTRIES.
    """
    query = parse_name_query(text, NOW)
    return [each.key for each in ENTRIES if query.matches(each)]


def test_splitting_keeps_phrases_and_regexes_whole():
    assert split_terms('a, "q3 report" /a b/ -x') == ["a", '"q3 report"', "/a b/", "-x"]


@pytest.mark.parametrize(("text", "keys"), [
    ("report .csv", ["raw/report.csv", "raw/q3 report.csv.gz"]),
    ('"q3 report"', ["raw/q3 report.csv.gz"]),
    ("part-*", ["raw/part-0001.parquet"]),
    (r"/^part-\d+/", ["raw/part-0001.parquet"]),
    ("report -in:tmp/ .json", ["raw/report.json"]),
    ("is:folder", ["raw/reports/"]),
    (">100MB", ["raw/q3 report.csv.gz"]),
    ("<=10B", ["tmp/report.json"]),
    ("newer:7d is:file", ["raw/report.csv", "tmp/report.json", "raw/part-0001.parquet"]),
    ("older:30d", ["raw/report.json", "raw/q3 report.csv.gz"]),
    ("before:2026-11-10", ["raw/report.json", "raw/q3 report.csv.gz"]),
    ("class:ia class:glacier", ["raw/q3 report.csv.gz", "raw/part-0001.parquet"]),
    ("is:archived", ["raw/q3 report.csv.gz"]),
    (".json, .parquet", ["raw/report.json", "tmp/report.json", "raw/part-0001.parquet"]),
])
def test_finding(text, keys):
    assert _found(text) == keys


def test_a_term_that_cant_be_read_finds_everything_and_says_why():
    query = parse_name_query("/[/ newer:soon .csv", NOW)
    problems = [each for each in query.terms if each.kind == KIND_PROBLEM]
    assert len(problems) == 2
    assert "regular expression" in problems[0].problem
    assert "isn't a time" in problems[1].problem
    assert _found("/[/ newer:soon .csv") == _found(".csv")


def test_only_problems_ask_for_nothing():
    assert not parse_name_query("/[/", NOW)
    assert not parse_name_query("  ", NOW)
    assert parse_name_query("-tmp", NOW)


def test_modified_may_be_iso_text():
    entry = Item("a.csv", "a.csv", modified="2026-12-15T00:00:00+00:00", types=["csv"])
    assert parse_name_query("newer:2d", NOW).matches(entry)
    assert not parse_name_query("older:2d", NOW).matches(entry)
