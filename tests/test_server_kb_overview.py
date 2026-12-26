"""
A Bedrock knowledge base's Overview as data (GET /api/bedrock_kb/kbs/<kb>/overview, server/kb_overview.py) and the
pure analysis behind it (bedrock_kb/analysis/overview.py), on demo.py's knowledge bases: support-docs (files failed and
waiting), legacy-faq (FAILED), sales-playbooks (never synced) and hr-policies (all in, one setup warning).
"""

from __future__ import annotations

import importlib.util
import sys
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer._kit.fmt import _utcnow
from aws_analyzer.bedrock_kb import (
    BedrockKBAnalyzer, BedrockKBView, overview_verdict, passing_checks, recent_syncs, tally_files, unlisted_sources,
)
from aws_analyzer.server import kb_overview
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
BASE = "/api/bedrock_kb/kbs"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def core():
    with mock_aws():
        yield BedrockKBAnalyzer(region="us-east-1", **_demo_module().seed_bedrock_kb())


@pytest.fixture
def client(core):
    view = BedrockKBView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"bedrock_kb": view})
    with TestClient(create_app(runner, TOKEN)) as test_client:
        yield test_client


def _overview(client: TestClient, kb: str, **params: object) -> dict:
    answer = client.get(f"{BASE}/{kb}/overview", params=params, headers=HEADERS)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _read(core: BedrockKBAnalyzer, kb: str):
    info = core.describe(kb)
    return info, core.file_inventory(info.id)


def test_files_that_failed_and_wait_for_a_sync_lead_the_verdict(client):
    page = _overview(client, "support-docs")

    assert page["verdict"]["headline"] == "2 files failed to index, and 3 more wait for a sync"
    assert page["verdict"]["tone"] == "bad" and "Last synced" in page["verdict"]["detail"]
    assert page["tally"] == {"total": 44, "current": 37, "failed": 2, "waiting": 3, "unread": 2}
    assert page["all_squares"] is True and len(page["squares"]) == 44
    assert page["squares"][0]["state"] == "failed" and page["squares"][-1]["state"] == "indexed"
    assert page["unlisted"] == ["help-center"]
    assert page["monthly"] == pytest.approx(350.4) and page["cost"][0]["monthly"] == page["monthly"]
    assert page["cost"][1]["per_use"] is True and page["cost"][0]["per_use"] is False
    assert page["findings"][0]["level"] == "warn"
    assert page["sync_steps"][0]["command"].startswith("aws bedrock-agent start-ingestion-job")
    assert "Active" in page["passing"] and "No file failed to index" not in page["passing"]


def test_the_syncs_of_the_last_days_come_oldest_first_with_what_each_did(client):
    page = _overview(client, "support-docs")

    started = [sync["started"] for sync in page["syncs"]]
    assert started == sorted(started) and page["sync_days"] == kb_overview.SYNC_DAYS
    assert {"scanned", "new", "modified", "deleted", "failed", "reasons"} <= set(page["syncs"][0])
    assert page["last_sync"]["status"] == "COMPLETE"
    sources = {source["name"]: source for source in page["sources"]}
    assert sources["help-center"]["keeps_chunks"] is True and sources["docs-s3"]["waiting"] == 3
    assert page["setup"]["vector_store"] == "OpenSearch Serverless" and page["setup"]["store_detail"]


def test_a_failed_knowledge_base_says_so_first(client):
    page = _overview(client, "legacy-faq")

    assert page["verdict"]["tone"] == "bad"
    assert page["verdict"]["headline"].startswith("The knowledge base is FAILED")
    assert page["tally"]["total"] == 0 and page["squares"] == []
    assert page["newest_sync"]["status"] == "FAILED" and page["monthly"] is None
    assert "not estimated" in page["cost"][0]["how"] and page["cost"][0]["per_use"] is False


def test_a_knowledge_base_never_synced_has_nothing_searchable(client):
    page = _overview(client, "sales-playbooks")

    assert page["verdict"]["headline"] == "Nothing is searchable yet" and page["verdict"]["tone"] == "bad"
    assert "never been synced" in page["verdict"]["detail"] and "5 files wait" in page["verdict"]["detail"]
    assert page["last_sync"] is None and page["tally"]["waiting"] == 5


def test_a_knowledge_base_with_every_file_in_names_its_setup_warnings(client):
    page = _overview(client, "hr-policies")

    assert page["verdict"]["headline"] == "Its files are in, with 1 warning about its setup"
    assert page["verdict"]["tone"] == "warn"
    assert {"No file failed to index", "Up to date with S3"} <= set(page["passing"])


def test_the_overview_shares_the_files_tabs_read(client, core, monkeypatch):
    _overview(client, "support-docs")
    monkeypatch.setattr(core, "file_inventory", lambda *args, **kwargs: pytest.fail("read again"))
    assert _overview(client, "support-docs")["from_memory"] is True

    monkeypatch.undo()
    assert _overview(client, "support-docs", refresh="true")["from_memory"] is False


def test_past_the_limit_only_the_files_that_need_something_are_squares(client, monkeypatch):
    monkeypatch.setattr(kb_overview, "SQUARES_MOST", 10)
    page = _overview(client, "support-docs", refresh="true")

    assert page["all_squares"] is False and len(page["squares"]) == 7
    assert all(square["state"] != "indexed" for square in page["squares"])


def test_the_overview_needs_the_token(client):
    assert client.get(f"{BASE}/support-docs/overview").status_code in (401, 403)


def test_the_tally_adds_up_each_state_by_what_it_means(core):
    info, inventory = _read(core, "support-docs")
    tally = tally_files(inventory)

    assert tally.total == tally.current + tally.failed + tally.waiting + tally.unread + tally.others
    assert tally.others == 0


def test_the_verdict_and_checks_come_from_the_reads_alone(core):
    info, inventory = _read(core, "hr-policies")

    assert overview_verdict(info, inventory, 0, _utcnow()).headline == "Up to date"
    assert passing_checks(info, inventory)[0] == "Active"
    assert unlisted_sources(inventory) == []


def test_recent_syncs_leave_out_the_older_ones(core):
    info, _ = _read(core, "support-docs")
    every = recent_syncs(info, _utcnow() - timedelta(days=3650))
    recent = recent_syncs(info, _utcnow() - timedelta(days=1))

    assert len(recent) < len(every)
    assert [job.started for _, job in every] == sorted(job.started for _, job in every)


def test_nim_answers_which_files_arent_found_and_whether_answers_can_be_wrong(client):
    page = _overview(client, "support-docs")
    assert [answer["question"] for answer in page["answers"]] == ["Why aren't some files found?", "Can its answers be wrong?"]
    assert _overview(client, "hr-policies")["answers"] == []
