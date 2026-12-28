"""
The S3 browser's search language as the server reads it (web/src/lib/nameQuery.test.ts checks the page's copy).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import pytest

from aws_analyzer.s3.analysis.folder_contents import FolderTally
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
    files: int | None = None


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
    ("after:2026-12-14T11:00 before:2026-12-14T13:00Z", ["raw/report.csv"]),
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


def _folders(text: str, *, one_level: bool = False, prefix: str = "raw/") -> list[str]:
    """
    The folders below `prefix` a search finds, by what WRITTEN puts in them.
    """
    query = parse_name_query(text, NOW)
    assert query.is_about_folders
    items = [{"Key": key, "Size": size, "LastModified": NOW - timedelta(hours=hours)} for key, size, hours in WRITTEN]
    tally = FolderTally(query, prefix, one_level=one_level, as_searched=lambda item: _file(
        item["Key"], size=item["Size"], days_old=(NOW - item["LastModified"]).total_seconds() / 86400))
    tally.add(items[::2])
    tally.add(items[1::2])
    folders = {key: Item(key.rstrip("/").rsplit("/", 1)[-1], key, "folder", held.size, held.newest, files=held.files)
               for key, held in tally.held().items()}
    return sorted(key for key, folder in folders.items() if query.matches(folder))


WRITTEN = [
    ("raw/top.csv", 10, 1),
    ("raw/events/", 0, 900),
    ("raw/events/new/a.csv", 1024**3, 3),
    ("raw/events/new/b.json", 10, 100),
    ("raw/events/old/c.csv", 10, 1000),
    ("raw/fresh/d.json", 10, 1),
    ("raw/fresh/e.json", 10, 3),
    ("raw/empty/", 0, 1),
]


@pytest.mark.parametrize(("text", "keys"), [
    ("has:newer:4h", ["raw/events/new/", "raw/fresh/"]),
    ("is:folder newer:4h", ["raw/events/new/", "raw/fresh/"]),
    ("only:newer:4h", ["raw/fresh/"]),
    ("has:older:2h has:newer:4h", ["raw/events/new/", "raw/fresh/"]),
    ("only:older:2h only:newer:4h", []),
    ("has:.csv has:newer:4h", ["raw/events/new/"]),
    ("has:.json has:>1MB", []),
    ("is:folder .csv", ["raw/events/new/", "raw/events/old/"]),
    ("-has:.csv", ["raw/empty/", "raw/fresh/"]),
    ("-only:.json", ["raw/events/new/", "raw/events/old/"]),
    ("only:-.json", ["raw/events/old/"]),
    ("is:folder older:30d", ["raw/events/old/"]),
    ("is:folder >1GB", ["raw/events/new/"]),
    ("files:0", ["raw/empty/"]),
    ("files:>=2 fresh", ["raw/fresh/"]),
    ('has:"b.json" in:events/', ["raw/events/new/"]),
])
def test_folders_are_found_by_the_files_right_in_them(text, keys):
    assert _folders(text) == keys


@pytest.mark.parametrize(("text", "keys"), [
    ("has:newer:4h", ["raw/events/", "raw/fresh/"]),
    ("has:older:30d", ["raw/events/"]),
    ("files:3", ["raw/events/"]),
    ("files:0", ["raw/empty/"]),
])
def test_one_level_counts_a_folder_with_everything_below_it(text, keys):
    assert _folders(text, one_level=True) == keys


def test_contents_terms_are_split_and_read_whole():
    assert split_terms('has:"q3 report" -only:/a b/ has: x') == ['has:"q3 report"', "-only:/a b/", "has:", "x"]
    for text in ("has:", "has:in:raw/", "only:is:file", "has:has:.csv", "files:many", "has:newer:soon"):
        assert not parse_name_query(text, NOW), text


@pytest.mark.parametrize("text", ["newer:4h", "is:folder raw", "is:file >1GB", "-is:folder newer:4h", ".csv"])
def test_other_searches_need_no_folder_counted(text):
    assert not parse_name_query(text, NOW).is_about_folders
