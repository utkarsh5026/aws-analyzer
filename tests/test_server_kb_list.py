"""
The region's knowledge base list as data (src/aws_analyzer/server/kb_list.py and its route, over
list_knowledge_bases() and the pure bedrock_kb/analysis/listing.py), on demo.py's knowledge bases: the two steps, each
one's status, the problems-first order, how long a read is kept, what can't be read, and how a bad step comes back.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView
from aws_analyzer.bedrock_kb.analysis.listing import kb_status
from aws_analyzer.bedrock_kb.models import DataSourceInfo, IngestionJob, KnowledgeBaseInfo
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.kb_list import KbLister
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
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


def _list(client: TestClient, **params: object):
    return client.get("/api/bedrock_kb/kbs", params=params, headers={TOKEN_HEADER: TOKEN})


def _by_name(listing: dict) -> dict[str, dict]:
    return {each["name"]: each for each in listing["kbs"]}


def test_the_first_step_lists_the_names_without_describing_any(client, core, monkeypatch):
    monkeypatch.setattr(core, "describe", lambda *args, **kwargs: pytest.fail("described one"))
    answer = _list(client)
    assert answer.status_code == 200, answer.text
    listing = answer.json()
    assert listing["steps"] == ["list"] and listing["region"] == "us-east-1" and not listing["notes"]
    kbs = _by_name(listing)
    assert set(kbs) == {"support-docs", "sales-playbooks", "hr-policies", "legacy-faq"}
    assert kbs["legacy-faq"]["status"] == "Failed"
    assert kbs["support-docs"]["status"] == "" and not kbs["support-docs"]["is_described"]
    assert kbs["support-docs"]["documents"] is None and kbs["support-docs"]["monthly_cost"] is None


def test_the_second_step_says_how_each_one_stands(client):
    listing = _list(client, step="details").json()
    assert listing["steps"] == ["list", "details"]
    kbs = _by_name(listing)
    support = kbs["support-docs"]
    assert (support["status"], support["tone"], support["why"]) == ("Files failed", "bad", "2 files not searchable")
    assert support["documents"] == 48 + 212 and support["failed"] == 2
    assert [source["name"] for source in support["sources"]] == ["docs-s3", "help-center"]
    assert support["vector_store"] == "OpenSearch Serverless" and support["monthly_cost"] == pytest.approx(350.4)
    assert support["last_sync_status"] == "COMPLETE" and support["ref"] == "support-docs"
    sales = kbs["sales-playbooks"]
    assert sales["status"] == "Never synced" and sales["tone"] == "bad" and sales["documents"] is None
    assert sales["monthly_cost"] is None and sales["cost_note"] == "billed by Pinecone, not estimated"
    assert "never been synced" in sales["headline"] and "aws bedrock-agent" not in sales["headline"]
    assert kbs["hr-policies"]["status"] == "Worth a look" and kbs["hr-policies"]["warnings"] == 1


def test_a_failed_one_ranks_first_and_a_setup_warning_last(client):
    kbs = sorted(_list(client, step="details").json()["kbs"], key=lambda each: each["rank"], reverse=True)
    assert [each["name"] for each in kbs] == ["legacy-faq", "support-docs", "sales-playbooks", "hr-policies"]


def test_a_read_is_kept_until_refresh_and_the_details_answer_the_list_too(core):
    lister = KbLister()
    details = lister.read(core, step="details")
    listed = lister.read(core)
    assert listed.from_memory and not details.from_memory and listed.steps == ["list", "details"]
    assert not lister.read(core, refresh=True).from_memory


def _refuse(core: BedrockKBAnalyzer, monkeypatch, operation: str) -> None:
    def refused(**_):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, operation)

    monkeypatch.setattr(core.client, operation, refused, raising=False)


def test_syncs_that_cant_be_read_are_said_above_the_list_and_it_isnt_called_healthy(core, monkeypatch):
    _refuse(core, monkeypatch, "list_ingestion_jobs")
    listing = KbLister().read(core, step="details")
    assert len(listing.notes) == 1
    assert "sync history of 4 knowledge bases" in listing.notes[0].message
    assert "bedrock:ListIngestionJobs" in listing.notes[0].message
    assert {each.status for each in listing.kbs} == {"Not known", "Failed"}


def test_one_that_cant_be_described_says_so_on_its_line(core, monkeypatch):
    _refuse(core, monkeypatch, "get_knowledge_base")
    listing = KbLister().read(core, step="details")
    assert {each.status for each in listing.kbs} == {"Can't read"} and not listing.notes
    assert "bedrock:GetKnowledgeBase" in listing.kbs[0].describe_error


def test_a_step_it_doesnt_know_is_a_bad_request_and_the_list_needs_the_token(client):
    assert _list(client, step="extras").status_code == 400
    assert client.get("/api/bedrock_kb/kbs").status_code in {401, 403}


def _source(name: str, *statuses: str, failed: int = 0) -> DataSourceInfo:
    """
    A data source whose syncs ended in `statuses`, newest first.
    """
    jobs = [IngestionJob(f"{name}-{place}", name, status, scanned=10, failed=failed if status == "COMPLETE" else 0)
            for place, status in enumerate(statuses)]
    done = next((job for job in jobs if job.status == "COMPLETE"), None)
    return DataSourceInfo(name, name, jobs=jobs, last_sync=jobs[0] if jobs else None, last_success=done)


def _status(*sources: DataSourceInfo, warnings: int = 0, state: str = "ACTIVE", kind: str = "VECTOR"):
    status = kb_status(KnowledgeBaseInfo("KB1", status=state, kb_type=kind, data_sources=list(sources)), warnings)
    return status.label, status.tone


def test_every_status_on_its_own():
    assert _status(_source("docs", "COMPLETE")) == ("Healthy", "ok")
    assert _status(_source("docs", "COMPLETE"), warnings=1) == ("Worth a look", "warn")
    assert _status(_source("docs", "COMPLETE", failed=3)) == ("Files failed", "bad")
    assert _status(_source("docs", "FAILED", "COMPLETE")) == ("Sync failed", "warn")
    assert _status(_source("docs", "FAILED")) == ("Sync failed", "bad")
    assert _status(_source("docs", "IN_PROGRESS")) == ("First sync", "warn")
    assert _status(_source("docs")) == ("Never synced", "bad")
    assert _status(_source("docs", "COMPLETE"), _source("wiki")) == ("Never synced", "warn")
    assert _status() == ("Empty", "idle")
    assert _status(kind="KENDRA") == ("Healthy", "ok")
    assert _status(state="CREATING") == ("Creating", "idle")
    assert _status(state="DELETE_UNSUCCESSFUL") == ("Failed", "bad")
