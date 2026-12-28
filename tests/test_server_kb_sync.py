"""
Syncs started from a knowledge base's page and followed until they end (src/aws_analyzer/server/kb_sync_start.py,
bedrock_kb/start.py and the pure sentences in bedrock_kb/analysis/syncs.py), on demo.py's knowledge bases, whose fake
Bedrock runs a sync by the clock.
"""

from __future__ import annotations

import importlib.util
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView
from aws_analyzer.bedrock_kb.analysis.syncs import sync_plan, sync_story
from aws_analyzer.bedrock_kb.models import FileInventory, IngestionJob, KBFile
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.notifications import follower
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
BASE = "/api/bedrock_kb/kbs"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
STARTED = datetime(2026, 5, 10, 12, tzinfo=timezone.utc)


@pytest.fixture
def demo():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def core(demo):
    with mock_aws():
        yield BedrockKBAnalyzer(region="us-east-1", **demo.seed_bedrock_kb())


@pytest.fixture
def client(core):
    view = BedrockKBView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"bedrock_kb": view})
    with TestClient(create_app(runner, TOKEN)) as test_client:
        yield test_client


def _get(client: TestClient, path: str, **params: object) -> dict:
    answer = client.get(f"{BASE}/{path}", params=params, headers=HEADERS)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _step(client: TestClient, kb: str, name: str) -> dict:
    return next(step for step in _get(client, f"{kb}/syncs")["sync_steps"] if step["data_source"] == name)


def _start(client: TestClient, kb: str, data_source_id: str):
    return client.post(f"{BASE}/{kb}/sync", json={"data_source": data_source_id}, headers=HEADERS)


def _follow(client: TestClient, kb: str, look: dict) -> dict:
    return _get(client, f"{kb}/sync", data_source=look["data_source_id"], id=look["sync"]["id"])


def _refuse(core: BedrockKBAnalyzer, monkeypatch, code: str, message: str) -> None:
    def refuse(**_):
        raise ClientError({"Error": {"Code": code, "Message": message}}, "StartIngestionJob")

    monkeypatch.setitem(core.client._handlers, "start_ingestion_job", refuse)


def test_each_data_source_says_how_many_files_are_synced_and_what_its_next_sync_does(client):
    steps = _get(client, "support-docs/syncs")["sync_steps"]

    assert [(step["data_source"], step["needs_sync"]) for step in steps] == [("docs-s3", True), ("help-center", False)]
    assert steps[0]["plan"] == {"total": 44, "current": 37, "new": 1, "changed": 1, "deleted": 1, "failed": 2,
                                "unread": 2, "expected": 5, "is_partial": False}
    assert steps[0]["running"] == "" and steps[0]["last_synced"]
    assert steps[1]["plan"] is None
    never = _step(client, "sales-playbooks", "crm-exports")
    assert never["needs_sync"] is True and never["last_synced"] is None and never["plan"]["new"] == 5


def test_a_sync_is_started_followed_and_its_files_counted_once_its_done(client, demo, monkeypatch):
    monkeypatch.setattr(demo, "SYNC_SECONDS", 1000.0)
    step = _step(client, "support-docs", "docs-s3")

    answer = _start(client, "support-docs", step["data_source_id"])

    assert answer.status_code == 200, answer.text
    look = answer.json()
    assert look["is_running"] is True and look["expected"] == 5 and look["handled"] == 0
    assert look["verdict"]["headline"] == "The sync of docs-s3 has started"
    page = _get(client, "support-docs/syncs")
    assert page["verdict"]["headline"] == "A sync of docs-s3 is running now"
    assert _step(client, "support-docs", "docs-s3")["running"] == look["sync"]["id"]

    monkeypatch.setattr(demo, "SYNC_SECONDS", 0.0001)
    done = _follow(client, "support-docs", look)

    assert done["is_running"] is False and done["handled"] == done["expected"] == 5
    assert done["verdict"]["headline"] == "docs-s3 synced, but 2 files failed"
    after = _step(client, "support-docs", "docs-s3")
    assert after["plan"]["current"] == 39 and after["plan"]["expected"] == 2 and after["running"] == ""


def test_a_sync_started_here_is_told_when_its_done_whatever_page_is_open(client, demo, monkeypatch):
    monkeypatch.setattr(follower, "ASK_FIRST", 0.05)
    monkeypatch.setattr(follower, "ASK_MOST", 0.05)
    monkeypatch.setattr(demo, "SYNC_SECONDS", 1000.0)
    _start(client, "support-docs", _step(client, "support-docs", "docs-s3")["data_source_id"])
    [going] = client.get("/api/notifications", headers=HEADERS).json()["under_way"]
    assert (going["source"], going["title"]) == ("sync", "support-docs: sync of docs-s3")

    monkeypatch.setattr(demo, "SYNC_SECONDS", 0.0001)
    until = time.monotonic() + 5
    while client.get("/api/notifications", headers=HEADERS).json()["under_way"] and time.monotonic() < until:
        time.sleep(0.02)
    [told] = client.get("/api/notifications", headers=HEADERS).json()["notifications"]
    assert told["title"].startswith("support-docs: sync of docs-s3 is done") and "2 left out" in told["title"]
    assert told["href"] == "#/bedrock_kb/@kb/support-docs?tab=syncs"


def test_the_first_sync_makes_every_file_bedrock_reads_searchable(client, demo, monkeypatch):
    monkeypatch.setattr(demo, "SYNC_SECONDS", 0.0001)
    step = _step(client, "sales-playbooks", "crm-exports")
    done = _follow(client, "sales-playbooks", _start(client, "sales-playbooks", step["data_source_id"]).json())

    assert done["verdict"] == {"headline": "crm-exports is synced: 4 added", "detail": "4 files looked at.", "tone": "ok"}
    assert _get(client, "sales-playbooks/overview")["tally"]["current"] == 4
    assert _step(client, "sales-playbooks", "crm-exports")["needs_sync"] is False


def test_a_second_sync_while_one_runs_is_refused_in_words(client, demo, monkeypatch):
    monkeypatch.setattr(demo, "SYNC_SECONDS", 1000.0)
    step = _step(client, "support-docs", "docs-s3")
    _start(client, "support-docs", step["data_source_id"])

    again = _start(client, "support-docs", step["data_source_id"])

    assert again.status_code == 409 and "ongoing ingestion job" in again.json()["message"]
    assert again.json()["message"].endswith("Wait for the sync that's running to finish.")


def test_a_missing_permission_a_quota_and_an_unknown_source_say_what_to_do(client, core, monkeypatch):
    ds_id = _step(client, "support-docs", "docs-s3")["data_source_id"]
    unknown = _start(client, "support-docs", "NOPE000000")
    assert unknown.status_code == 400 and "no data source" in unknown.json()["message"]

    _refuse(core, monkeypatch, "AccessDeniedException", "User: arn:aws:iam::1:user/bo is not authorized to "
            "perform: bedrock:StartIngestionJob on resource: arn:aws:bedrock:us-east-1:1:knowledge-base/X")
    denied = _start(client, "support-docs", ds_id)
    assert denied.status_code == 502 and "bedrock:StartIngestionJob" in denied.json()["message"]

    _refuse(core, monkeypatch, "ServiceQuotaExceededException", "Limit reached")
    busy = _start(client, "support-docs", ds_id)
    assert busy.status_code == 400 and "Too many syncs are running" in busy.json()["message"]


def test_starting_a_sync_needs_the_pages_token(client, core, monkeypatch):
    monkeypatch.setitem(core.client._handlers, "start_ingestion_job", lambda **_: pytest.fail("started"))
    answer = client.post(f"{BASE}/support-docs/sync", json={"data_source": "x"})
    assert answer.status_code in (401, 403)


def _job(status: str, **counts: int) -> IngestionJob:
    return IngestionJob("J1", "D1", status, STARTED, STARTED + timedelta(minutes=2), **counts)


def test_how_a_sync_stands_in_a_sentence():
    def headline(job: IngestionJob, expected: int | None = None) -> str:
        return sync_story(job, "docs", expected).headline

    going = _job("IN_PROGRESS", scanned=48, new=1, modified=1)
    assert headline(going, 5) == "Syncing docs: 2 of about 5 files done"
    assert headline(going, 1) == headline(going) == "Syncing docs: 2 files done"
    assert "48 files looked at, 1 added, 1 updated." in sync_story(going, "docs").detail
    same = sync_story(_job("COMPLETE", scanned=48), "docs")
    assert same.headline == "docs is synced: nothing had changed"
    assert same.detail == "48 files looked at, 48 already up to date."
    failed = _job("FAILED")
    failed.failure_reasons = ["The role can't read the bucket."]
    assert sync_story(failed, "docs").detail == "The role can't read the bucket. Searches use what earlier syncs indexed."
    assert headline(_job("STOPPED", new=2)) == "The sync of docs was stopped"


def test_a_plan_counts_one_source_and_says_when_files_couldnt_all_be_read():
    files = [KBFile(uri=f"s3://b/{state}", data_source_id="D1", state=state) for state in ("new", "partial", "indexed")]
    inventory = FileInventory("KB", files=[*files, KBFile(uri="s3://c/x", data_source_id="D2", state="new")],
                              kinds={"D1": "S3", "D2": "S3", "D3": "WEB"}, truncated={"D1": ["files"]})
    plan = sync_plan(inventory, "D1")
    assert (plan.total, plan.current, plan.expected, plan.is_partial) == (3, 1, 2, True)
    assert sync_plan(inventory, "D2").is_partial is False and sync_plan(inventory, "D3") is None
