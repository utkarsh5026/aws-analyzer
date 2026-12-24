"""
The pure sums behind the S3 browser's Analytics: files placed by size, age and folder with a lifecycle rule worked out
on their ages (landscape.py), old versions and the rule that clears them (retention.py), the folders copies tie
together (copies.py), two folders side by side (sync.py) and tables that don't line up (contents.py).
"""

from __future__ import annotations

import json
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer, group_duplicates, simulate_lifecycle_objects
from aws_analyzer.s3.analysis.contents import contents_verdict, file_state, kind_totals, table_shapes
from aws_analyzer.s3.analysis.copies import copies_verdict, folder_ties, spare_folders, why_kept
from aws_analyzer.s3.analysis.landscape import LandscapeBuilder, RuleTried, rule_effect
from aws_analyzer.s3.analysis.retention import (
    VersionBuilder,
    cleaning_rules,
    retention_effect,
    retention_rule,
    versions_verdict,
)
from aws_analyzer.s3.analysis.sync import copy_ways, file_differences, folder_sides, side_names, sync_verdict
from aws_analyzer.s3.analysis.details import FileDetails
from aws_analyzer.s3.models import CompareResult, FileDetailsReport, ObjectInfo, ObjectVersion
from aws_analyzer.server.page_parts import page_json
from aws_analyzer.server.s3_space import folder_landscape

BUCKET = "lake"
ROOT = f"s3://{BUCKET}/"
NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)
MB = 1024 * 1024
GB = 1024 * MB
RULE_CASES = Path(__file__).resolve().parents[1] / "web" / "src" / "lib" / "lifecycleRule.cases.json"
RULES = [
    RuleTried(30, "STANDARD_IA"),
    RuleTried(60, "GLACIER_IR", 365),
    RuleTried(90, "DEEP_ARCHIVE"),
    RuleTried(delete_after=30),
]


def _file(key: str, *, size: int = MB, days: float = 1, storage_class: str = "STANDARD", etag: str = "") -> ObjectInfo:
    return ObjectInfo(BUCKET, key, size, NOW - timedelta(days=days), storage_class, etag or f'"{key}"')


def _files() -> list[ObjectInfo]:
    chance = random.Random(7)
    classes = ["STANDARD", "STANDARD", "STANDARD_IA", "GLACIER_IR", "GLACIER"]
    return [
        _file(f"f{number}", size=chance.choice([10, 200 * 1024, 5 * MB, 3 * GB]), days=chance.uniform(0, 700),
              storage_class=chance.choice(classes))
        for number in range(60)
    ]


def _landscape(files: list[ObjectInfo], uri: str = ROOT) -> LandscapeBuilder:
    landscape = LandscapeBuilder(uri, now=NOW)
    for file in files:
        landscape.add(file)
    return landscape


@pytest.mark.parametrize("rule", RULES)
def test_a_rule_on_the_ages_saves_what_it_saves_on_the_files(rule):
    files = _files()
    effect = rule_effect(_landscape(files).bins, rule)
    impact = simulate_lifecycle_objects(files, ROOT, move_after=rule.move_after, to=rule.to or None,
                                        delete_after=rule.delete_after, now=NOW)
    assert effect.cost_before == pytest.approx(impact.cost_before)
    assert effect.cost_after == pytest.approx(impact.cost_after)
    assert effect.one_time_cost == pytest.approx(impact.one_time_cost)


def _rule_cases() -> dict:
    landscape = _landscape(_files())
    cases = []
    for rule in RULES:
        effect = rule_effect(landscape.bins, rule)
        cases.append({
            "rule": {"moveAfter": rule.move_after, "to": rule.to or "STANDARD_IA", "deleteAfter": rule.delete_after},
            "moved": effect.moved.count, "deleted": effect.deleted.count, "tooSmall": effect.too_small.count,
            "before": effect.cost_before, "after": effect.cost_after, "once": effect.one_time_cost,
        })
    sent = page_json(folder_landscape(landscape, ROOT))
    return {"rates": sent["rates"], "rows": sent["by_age"], "cases": cases}


def _rounded(value):
    if isinstance(value, float):
        return round(value, 6)
    if isinstance(value, dict):
        return {key: _rounded(each) for key, each in value.items()}
    return [_rounded(each) for each in value] if isinstance(value, (list, tuple)) else value


def test_the_page_is_tested_on_the_same_sums():
    """
    lifecycleRule.test.ts checks the page's own sums against this file. After a price or a sum changes, write it again:
    python -c "import sys; sys.path[:0] = ['src', 'tests']; import test_s3_landscape as t; t.write_rule_cases()"
    """
    assert _rounded(json.loads(RULE_CASES.read_text())) == _rounded(json.loads(json.dumps(_rule_cases())))


def write_rule_cases() -> None:
    RULE_CASES.write_text(json.dumps(_rule_cases(), indent=1) + "\n")


def test_files_land_in_their_folder_their_cell_and_their_ranking():
    files = [_file("raw/a/big.csv", size=6 * GB, days=400), _file("raw/a/b/deep.csv", days=2), _file("raw/new.csv", days=0.1),
             _file("top.txt", size=10, days=100), _file("raw/a/", size=0)]
    landscape = _landscape(files)
    assert {place: found.files for place, found in landscape.places.items()} == {
        ("raw/", "a/"): 2, ("raw/", ""): 1, ("", ""): 1}
    assert sum(cell.files for cell in landscape.cells.values()) == 4
    assert [file.key for file in landscape.largest][:1] == ["raw/a/big.csv"]
    assert [file.key for file in landscape.newest][:1] == ["raw/new.csv"]
    assert [file.key for file in landscape.oldest][:2] == ["raw/a/big.csv", "top.txt"]


def _version(key: str, days: float, *, size: int = GB, is_latest: bool = False, is_marker: bool = False) -> ObjectVersion:
    return ObjectVersion(key, f"{key}-{days}", is_latest, NOW - timedelta(days=days), 0 if is_marker else size, is_marker,
                         "STANDARD")


def _versions() -> VersionBuilder:
    builder = VersionBuilder(ROOT, now=NOW)
    builder.add_page([_version("gone", 50, is_latest=True, is_marker=True), _version("gone", 90)])
    builder.add_page([_version("kept", 1, is_latest=True), _version("kept", 10), _version("kept", 40), _version("kept", 80)])
    builder.add_page([_version("only-marker", 5, is_latest=True, is_marker=True)])
    return builder


def test_old_versions_are_told_from_current_ones_and_from_what_deletes_left():
    story = _versions().result()
    assert (story.current.count, story.replaced.count, story.deleted.count) == (1, 3, 1)
    assert (story.markers, story.deleted_keys, story.lone_markers, story.keys_with_old) == (2, 1, 1, 2)
    assert [history.key for history in story.histories] == ["kept", "gone"]


def test_a_rule_counts_days_from_when_a_version_was_replaced_and_leaves_the_newest():
    story = _versions().result()
    assert retention_effect(story, days=30).files == 2
    assert retention_effect(story, days=10).files == 3
    assert retention_effect(story, days=10, keep=1).files == 2
    assert retention_effect(story, days=10, keep=1).cost == pytest.approx(story.cost_old / 2)
    rule = retention_rule("raw/", days=30, keep=3)
    assert rule["NoncurrentVersionExpiration"] == {"NoncurrentDays": 30, "NewerNoncurrentVersions": 3}


def test_only_an_enabled_rule_over_the_folder_already_clears_old_versions():
    rule = {**retention_rule("raw/", days=30), "ID": "clear"}
    assert [each["ID"] for each in cleaning_rules([rule], "raw/2026/")] == ["clear"]
    assert cleaning_rules([rule], "logs/") == []
    assert cleaning_rules([{**rule, "Status": "Disabled"}], "raw/") == []


def test_the_verdict_on_old_versions():
    story = _versions().result()
    warned = versions_verdict(story, "Enabled", is_cleaned=False)
    assert warned.tone == "warn" and "80%" in warned.headline and "No rule clears them" in warned.detail
    assert versions_verdict(story, "Enabled", is_cleaned=True).tone == "ok"
    empty = VersionBuilder(ROOT, now=NOW).result()
    assert "Versioning is off" in versions_verdict(empty, "", is_cleaned=False).detail
    assert "Versioning is on" in versions_verdict(empty, "Enabled", is_cleaned=False).detail


def test_copies_tie_folders_and_the_kept_file_is_not_in_the_backup():
    files = [_file("backup/a.csv", etag='"1"', days=5), _file("raw/a.csv", etag='"1"', days=3),
             _file("backup/b.csv", etag='"2"'), _file("raw/b.csv", etag='"2"'), _file("raw/own.csv", size=7)]
    report = group_duplicates(files, ROOT)
    [tie] = folder_ties(report)
    assert (tie.source, tie.target, tie.copies.count) == ("raw/", "backup/", 2)
    assert [folder.folder for folder in spare_folders(report)] == ["backup/"]
    assert "copies" in why_kept(report.groups[0], {"backup/"})
    verdict = copies_verdict(report)
    assert "stored more than once" in verdict.headline and "backup/" in verdict.detail
    assert copies_verdict(group_duplicates([_file("a")], ROOT)).tone == "ok"


def _compared() -> CompareResult:
    new, old = _file("a/x.csv", days=1), _file("b/x.csv", days=9, size=2 * MB)
    return CompareResult(
        f"{ROOT}a/", f"{ROOT}b/", [_file("a/new/y.csv")], [_file("b/z.csv")], [(new, old)], identical=1,
        same=[_file("a/new/same.csv")],
    )


def test_two_folders_side_by_side():
    result = _compared()
    sides = {side.folder: side for side in folder_sides(result)}
    assert sides["new/"].only_a.count == 1 and sides["new/"].same.count == 1 and sides["new/"].off == 1
    assert sides[""].different.count == 1 and sides[""].only_b.count == 1
    changed = next(each for each in file_differences(result) if each.kind == "different")
    assert (changed.path, changed.newer) == ("x.csv", "a")
    there, back = copy_ways(result)
    assert (there.files, there.writes_over_newer) == (2, 0) and (back.files, back.writes_over_newer) == (2, 1)
    assert there.command == "aws s3 sync s3://lake/a/ s3://lake/b/ --dryrun"
    assert side_names(result.uri_a, result.uri_b) == ("a", "b")
    assert sync_verdict(result).headline == "3 files differ between a and b"
    assert sync_verdict(CompareResult(ROOT, "s3://copy/", identical=2)).tone == "ok"


def _table(key: str, columns: list[str]) -> FileDetails:
    return FileDetails(key, 100, BUCKET, format="csv", facts={"columns": columns, "rows": 10})


def test_tables_that_do_not_line_up():
    usual = ["id", "amount"]
    files = [_table("s/1.csv", usual), _table("s/2.csv", usual), _table("s/3.csv", ["id", "total"]), _table("t/1.csv", usual)]
    report = FileDetailsReport(ROOT, files=files)
    [folder] = table_shapes(report)
    assert folder.folder == "s/" and folder.odd == ["s/3.csv"]
    assert folder.columns == ["id", "amount", "total"] and folder.shapes[0].is_usual
    states = {file.key: file_state(file, set(folder.odd)) for file in files}
    assert states["s/3.csv"] == "drifted" and states["s/1.csv"] == "ok"
    [kind] = kind_totals(report, states)
    assert (kind.files, kind.problems, kind.totals["rows"]) == (4, 1, 40)
    assert contents_verdict(report, states).tone == "warn"


def test_the_rules_of_a_bucket_without_any_are_none():
    with mock_aws():
        core = S3Analyzer(region="us-east-1")
        core.client.create_bucket(Bucket=BUCKET)
        assert core.lifecycle_rules(BUCKET) == []
