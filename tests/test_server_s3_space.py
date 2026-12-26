"""
What takes a folder's space: the summary built a file at a time (s3/analysis/summary.py's SummaryBuilder), the pure
sentence, findings and checks about it (s3/analysis/space.py), the page built from it, and POST /api/s3/space on moto.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer, S3View, summarize_objects
from aws_analyzer.s3.analysis.landscape import LandscapeBuilder, field_verdict
from aws_analyzer.s3.analysis.space import cold_saving, leading_part, space_checks, space_findings, space_verdict
from aws_analyzer.s3.analysis.summary import SummaryBuilder
from aws_analyzer.s3.models import ObjectInfo
from aws_analyzer.s3.prices import S3_PRICES
from aws_analyzer.server import s3_look_jobs, s3_space
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.jobs import Job
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.s3_space import SpaceAsked, read_space, space_page

TOKEN = "t0ken-for-tests"
BUCKET = "acme-lake"
ROOT = f"s3://{BUCKET}/"
NOW = datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc)
MB = 1024 * 1024
GB = 1024 * MB


def _file(key: str, *, size: int = MB, days: float = 1, storage_class: str = "STANDARD") -> ObjectInfo:
    return ObjectInfo(BUCKET, key, size, NOW - timedelta(days=days), storage_class)


def _summary(files: list[ObjectInfo], uri: str = ROOT):
    return summarize_objects(files, uri, now=NOW)


def _landscape(files: list[ObjectInfo]) -> LandscapeBuilder:
    landscape = LandscapeBuilder(ROOT, now=NOW)
    for file in files:
        landscape.add(file)
    return landscape


def test_files_added_in_any_order_give_the_same_summary():
    files = [_file("raw/a.csv", size=5), _file("raw/b.json", size=9, days=2), _file("c.csv", size=1, days=400), _file("raw/", size=0)]
    builder = SummaryBuilder(ROOT, now=NOW)
    for file in reversed(files):
        builder.add(file)
    backwards, forwards = builder.result(), _summary(files)
    backwards.scan_seconds = forwards.scan_seconds = 0.0
    assert backwards == forwards
    assert forwards.object_count == 3 and forwards.folder_markers == 1
    assert [file.key for file in forwards.largest] == ["raw/b.json", "raw/a.csv", "c.csv"]


def test_the_verdict_names_the_folder_with_most_of_the_space_and_what_old_files_would_save():
    summary = _summary([_file("raw/old.csv", size=900 * GB, days=200), _file("clean/new.csv", size=100 * GB)])
    verdict = space_verdict(summary)
    assert leading_part(summary)[0] == "raw/"
    assert verdict.headline == "raw/ holds 90% of the 1000.0 GB"
    assert "900.0 GB hasn't changed in 90 days" in verdict.detail and "a month less" in verdict.detail
    assert verdict.tone == "warn"
    assert cold_saving(summary) == pytest.approx(900 * (S3_PRICES["STANDARD"] - S3_PRICES["STANDARD_IA"]))


def test_the_verdict_of_an_even_an_empty_and_a_half_read_folder():
    even = _summary([_file("a/x"), _file("b/y"), _file("c/z")])
    assert space_verdict(even).headline == "3.0 MB in 3 files" and space_verdict(even).tone == "ok"
    assert space_verdict(_summary([])).headline == "There are no files here"
    half = _summary([_file("a/x"), _file("b/y"), _file("c/z")])
    half.truncated = True
    assert space_verdict(half).headline == "3.0 MB in 3 files read so far"


def test_a_finding_names_the_rule_to_try_and_leaves_the_limit_to_the_page():
    summary = _summary([_file("raw/old.csv", size=2 * GB, days=200)])
    summary.truncated = True
    messages = [message for _, message in space_findings(summary)]
    assert any(f"what_if('{ROOT}', move_after=90, to='STANDARD_IA')" in message for message in messages)
    assert not any("Scan stopped" in message for message in messages)
    assert summary.truncated


def test_checks_pass_only_when_every_file_was_read():
    summary = _summary([_file("a/x"), _file("b/y")])
    assert "No empty files" in space_checks(summary) and len(space_checks(summary)) == 5
    archived = _summary([_file("a/x", size=0), _file("b/y", storage_class="GLACIER")])
    assert "No empty files" not in space_checks(archived)
    assert "Everything readable right away" not in space_checks(archived)
    summary.truncated = True
    assert space_checks(summary) == []


def test_the_page_says_where_each_folder_opens_and_what_each_class_costs():
    summary = _summary([_file("raw/a.csv", size=GB), _file("b.csv"), _file("raw/c", storage_class="NEW_CLASS")])
    page = space_page(summary, _landscape([]), prices=S3_PRICES, has_own_prices=False, is_stopped=False)
    assert [(part.name, part.uri) for part in page.folders] == [("raw/", f"{ROOT}raw/"), ("", "")]
    costs = {part.name: part.cost_month for part in page.classes}
    assert costs["STANDARD"] > 0 and costs["NEW_CLASS"] is None
    assert page.is_whole and page.other_folders == 0
    assert page.largest[0].uri == f"{ROOT}raw/a.csv"


def test_the_page_answers_what_someone_asks_next():
    old = _summary([_file("raw/old.csv", size=900 * GB, days=200)])
    page = space_page(old, _landscape([]), prices=S3_PRICES, has_own_prices=False, is_stopped=False)
    assert [answer.question for answer in page.answers] == [
        "Why does it cost this?", "Is it safe to move the old files?"]


def test_the_field_says_how_few_files_hold_half_and_how_much_is_old():
    few = field_verdict(_landscape([_file("a", size=6 * GB, days=200), *[_file(f"b{n}", size=GB) for n in range(4)]]))
    assert few.headline == "1 file holds half of the 10.0 GB here"
    assert few.detail == "There are 5 in all. 6.0 GB of it, 60%, hasn't changed in over 3 months."
    even = field_verdict(_landscape([_file("a"), _file("b")]))
    assert even.headline == "1 file holds half of the 2.0 MB here"
    assert field_verdict(_landscape([_file("a", size=0)])).headline == "There are no files here with anything in them"


@pytest.fixture
def core():
    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket=BUCKET)
        for key in ["raw/a.csv", "raw/b.csv", "clean/c.parquet", "top.txt"]:
            client.put_object(Bucket=BUCKET, Key=key, Body=b"x" * 100)
        yield S3Analyzer(region="us-east-1")


@pytest.fixture
def client(core):
    view = S3View(core, mode="html", progress="off")
    app = create_app(ReportRunner(Settings(region="us-east-1"), views={"s3": view}), TOKEN)
    with TestClient(app, headers={TOKEN_HEADER: TOKEN}) as page:
        yield page


def _events(client, body: dict) -> tuple[dict, dict]:
    """
    A read started and followed to its end: what each kind of event said last, and the job's summary.
    """
    started = client.post("/api/s3/space", json=body)
    assert started.status_code == 200, started.text
    said: dict[str, dict] = {}
    with client.websocket_connect(f"/api/jobs/{started.json()['id']}/socket") as socket:
        socket.send_json({"token": TOKEN})
        while "done" not in said:
            message = socket.receive_json()
            said[message["kind"]] = message["data"]
    return said, started.json()


def test_the_space_of_a_bucket_comes_back_from_a_job(client):
    said, _ = _events(client, {"uri": ROOT})
    space = said["space"]
    assert space["files"] == 4 and space["size"] == 400 and space["is_whole"] and not space["is_stopped"]
    assert {part["name"]: part["files"] for part in space["folders"]} == {"raw/": 2, "clean/": 1, "": 1}
    assert space["verdict"]["headline"] == "raw/ holds 50% of the 400 B"
    assert 0 < said["progress"]["files"] <= 4


def test_a_folder_inside_it_is_read_alone(client):
    said, _ = _events(client, {"uri": f"s3://{BUCKET}/raw", "limit": None})
    assert said["space"]["uri"] == f"{ROOT}raw/" and said["space"]["files"] == 2


def test_a_missing_bucket_is_a_note_and_no_bucket_is_refused(client):
    said, _ = _events(client, {"uri": "s3://no-such-bucket/"})
    assert "space" not in said and said["note"]["level"] == "warn" and "no-such-bucket" in said["note"]["text"]
    refused = client.post("/api/s3/space", json={"uri": ""})
    assert refused.status_code == 400 and "Open a bucket" in refused.text


def test_a_stopped_or_capped_read_keeps_what_it_read(core, monkeypatch):
    """
    Listed by one thread, a page at a time: pages that come back together are all kept, so several threads can go
    past the limit by the pages already asked for.
    """
    job = Job("s3", "space", "space", {}, shown=False)
    monkeypatch.setattr(s3_space, "PROGRESS_EVERY", 0)
    monkeypatch.setattr(s3_look_jobs, "PROGRESS_EVERY", 0)
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out.PAGE_KEYS", 1)
    monkeypatch.setattr("aws_analyzer.s3.analyzer.fan_out._pool_size", lambda client: 1)
    capped, landscape = read_space(core, SpaceAsked(uri=ROOT, limit=2), job)
    assert capped.truncated and capped.object_count == 2
    assert sum(cell.files for cell in landscape.cells.values()) == capped.object_count
    job.stop.set()
    stopped, _ = read_space(core, SpaceAsked(uri=ROOT), job)
    assert stopped.truncated and stopped.object_count == 0


def test_an_error_nobody_expected_is_a_note_and_the_job_ends(client, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("boom")

    monkeypatch.setattr(s3_space, "read_space", broken)
    said, _ = _events(client, {"uri": ROOT})
    assert "RuntimeError: boom" in said["note"]["text"] and said["done"]["state"] == "failed"


def test_a_refused_listing_says_which_permission(client, monkeypatch):
    def refused(*args, **kwargs):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "ListObjectsV2")

    monkeypatch.setattr(s3_space, "read_space", refused)
    said, _ = _events(client, {"uri": ROOT})
    assert said["note"]["code"] == "AccessDenied" and "s3:ListBucket" in said["note"]["text"]
