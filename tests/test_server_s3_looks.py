"""
The looks of the S3 browser's Analytics as the page reads them (server/s3_looks.py), over acme's warehouse in moto
(fake_s3_lake.py): copies, old versions, two folders compared, what's inside the files, every bucket, and the command
that adds a lifecycle rule beside the ones a bucket has.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

import fake_s3_lake
from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
ROOT = fake_s3_lake.ROOT


@pytest.fixture(scope="module")
def core():
    with mock_aws():
        fake_s3_lake.seed(datetime.now(timezone.utc))
        yield S3Analyzer(region="us-east-1")


@pytest.fixture(scope="module")
def client(core):
    view = S3View(core, mode="html", progress="off")
    app = create_app(ReportRunner(Settings(region="us-east-1"), views={"s3": view}), TOKEN)
    with TestClient(app, headers={TOKEN_HEADER: TOKEN}) as page:
        yield page


def _said(client, look: str, uri: str, **options: str) -> dict:
    """
    What a look's job said, by kind of event, the last of each.
    """
    started = client.post(f"/api/s3/looks/{look}", json={"uri": uri, "options": options})
    assert started.status_code == 200, started.text
    said: dict[str, dict] = {}
    with client.websocket_connect(f"/api/jobs/{started.json()['id']}/socket") as socket:
        socket.send_json({"token": TOKEN})
        while "done" not in said:
            message = socket.receive_json()
            said[message["kind"]] = message["data"]
    return said


def test_copies_come_with_the_folders_that_hold_them(client):
    page = _said(client, "duplicates", ROOT)["duplicates"]
    body = page["body"]
    assert "stored more than once" in page["verdict"]["headline"] and page["verdict"]["tone"] == "warn"
    assert body["group_count"] == len(body["groups"]) == 24 and body["files_read"] == 0
    assert body["groups"][0]["files"][0]["key"] == "orders/customers.csv"
    assert {"exports/finance/", "scratch/ana/"} <= {each["folder"] for each in body["spare_folders"]}
    assert body["unsure"]["count"] > 0
    assert "'etag' or 'hash'" in _said(client, "duplicates", ROOT, method="guess")["note"]["text"]


def test_old_versions_come_with_each_files_history(client):
    body = _said(client, "versions", ROOT)["versions"]["body"]
    assert body["versioning"] == "Enabled" and body["is_whole"] and body["cleaned_by"] == []
    assert body["deleted_keys"] == 4 and body["keys_with_old"] == 7
    first = body["histories"][0]
    assert first["key"] == "reports/dashboard.parquet" and first["versions"][0]["is_current"]
    assert sum(row[3] for row in body["by_age"]) == body["replaced"]["size"] + body["deleted"]["size"]


def test_the_lake_names_each_month_once_whatever_the_date():
    for day in range(366):
        now = datetime(2026, 1, 1) + timedelta(days=day)
        folders = [fake_s3_lake.month_folder(now, month) for month in range(fake_s3_lake.MONTHS)]
        assert len(set(folders)) == fake_s3_lake.MONTHS and folders[0] == f"{now:%Y/%m}"


def test_two_folders_come_side_by_side(client):
    page = _said(client, "compare", f"{ROOT}orders/", other=f"{ROOT}backup/orders")["compare"]
    assert page["verdict"]["headline"] == "7 files differ between orders and backup/orders"
    assert page["body"]["names"] == ["orders", "backup/orders"] and page["body"]["only_a"]["count"] == 5
    assert "Name the other folder" in _said(client, "compare", ROOT)["note"]["text"]


def test_what_is_inside_the_files_says_which_would_trip_a_job(client):
    body = _said(client, "inside", f"{ROOT}samples/")["inside"]["body"]
    states = {file["key"].rsplit("/", 1)[-1]: file["state"] for file in body["files"]}
    assert states["renewal.pdf"] == "misnamed" and states["2026-12.csv"] == "drifted" and states["_SUCCESS"] == "empty"
    [folder] = body["shapes"]
    assert folder["folder"] == "samples/sales/" and [len(shape["files"]) for shape in folder["shapes"]] == [8, 3, 1]
    capped = _said(client, "inside", f"{ROOT}samples/", limit="3")["inside"]["body"]
    assert len(capped["files"]) == 3 and not capped["is_whole"]
    assert "whole number" in _said(client, "inside", ROOT, limit="lots")["note"]["text"]


def test_every_bucket_is_sized_without_listing_a_file(client):
    [bucket] = _said(client, "buckets", "")["buckets"]["body"]["buckets"]
    assert bucket["name"] == fake_s3_lake.BUCKET


def test_a_look_that_is_not_there_and_no_bucket_are_refused(client):
    assert client.post("/api/s3/looks/nope", json={"uri": ROOT}).status_code == 404
    assert client.post("/api/s3/looks/versions", json={"uri": ""}).status_code == 400
    assert "no-such-bucket" in _said(client, "versions", "s3://no-such-bucket/")["note"]["text"]


def _rules_in(command: str) -> list[dict]:
    return json.loads(command[command.index("'") + 1 : command.rindex("'")])["Rules"]


def test_the_command_for_a_rule_keeps_the_ones_the_bucket_has(client):
    asked = {"uri": f"{ROOT}events/", "move_after": 60, "to": "GLACIER_IR", "delete_after": 730}
    code = client.get("/api/s3/lifecycle", params=asked).json()
    kept, added = _rules_in(code["command"])
    assert kept["ID"] == "scratch-uploads" and [each["id"] for each in code["keeps"]] == ["scratch-uploads"]
    assert added["Filter"] == {"Prefix": "events/"} and added["Expiration"] == {"Days": 730}
    old = client.get("/api/s3/lifecycle", params={"uri": ROOT, "old_days": 14, "old_keep": 2}).json()
    assert _rules_in(old["command"])[1]["NoncurrentVersionExpiration"] == {
        "NoncurrentDays": 14, "NewerNoncurrentVersions": 2}


def test_rules_that_cannot_be_read_are_said_not_dropped(client, core, monkeypatch):
    def refused(bucket):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "GetBucketLifecycleConfiguration")

    monkeypatch.setattr(core, "lifecycle_rules", refused)
    code = client.get("/api/s3/lifecycle", params={"uri": ROOT, "move_after": 30, "to": "STANDARD_IA"}).json()
    assert code["unread"] == "AccessDenied" and code["keeps"] == []
