"""
A Bedrock knowledge base's page as data (src/aws_analyzer/server/kb_pages.py, its routes in kb_routes.py): what each
endpoint answers on demo.py's support-docs (a fake Bedrock over moto's buckets), what's kept between reads, the
knowledge bases the page's search lists, and how each kind of problem comes back.
"""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView
from aws_analyzer.server import kb_pages
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
BASE = "/api/bedrock_kb/kbs"
SRC = Path(__file__).resolve().parents[1] / "src"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
WARRANTY = "s3://support-docs-bucket/policies/warranty.pdf"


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


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"{BASE}/{path}", params=params, headers=HEADERS)


def test_files_come_problems_first_with_their_states_counts_and_the_syncs_they_need(client):
    page = _get(client, "support-docs/files").json()

    assert page["kb"]["name"] == "support-docs" and page["kb"]["region"] == "us-east-1"
    states = [f["state"] for f in page["files"]]
    assert states[0] == "failed" and states[-1] == "indexed"
    counts = {count["state"]: count["count"] for count in page["counts"]}
    assert counts["failed"] == 2 and counts["indexed"] == 37 and sum(counts.values()) == len(page["files"])
    assert page["counts"][0]["label"] == "Failed" and page["counts"][0]["tone"] == "bad"
    failed = page["files"][0]
    assert failed["reason"] and failed["state_label"] == "Failed" and failed["type"] == "pdf"
    assert failed["data_source"] == "docs-s3" and not failed["searchable"]
    assert page["findings"][0]["level"] == "warn" and page["findings"][0]["headline"]
    assert page["syncs"] and page["syncs"][0]["command"].startswith("aws bedrock-agent start-ingestion-job")
    assert page["from_memory"] is False


def test_the_file_list_is_kept_until_it_is_read_again(client, core, monkeypatch):
    _get(client, "support-docs/files")
    read = []
    monkeypatch.setattr(core, "file_inventory", lambda *args, **kwargs: read.append(1) or pytest.fail("read again"))
    kept = _get(client, "support-docs/files").json()
    assert kept["from_memory"] is True and not read

    monkeypatch.undo()
    again = _get(client, "support-docs/files", refresh="true").json()
    assert again["from_memory"] is False


def test_a_file_shows_how_it_was_indexed_its_chunks_in_order_and_its_metadata(client):
    page = _get(client, "support-docs/file", uri=WARRANTY).json()

    assert page["file"]["name"] == "warranty.pdf" and page["file"]["state"] == "indexed"
    assert [step["step"] for step in page["steps"]][0] == "Stored in S3"
    assert page["steps"][-1]["step"] == "Now" and page["steps"][-1]["tone"] == "ok"
    chunks = page["chunks"]["chunks"]
    assert [chunk["number"] for chunk in chunks] == [1, 2, 3, 4, 5]
    assert [chunk["page"] for chunk in chunks] == [1, 2, 4, 6, 8]
    assert chunks[0]["rest"][0]["text"].startswith("Warranty policy.") and chunks[0]["tokens"] > 0
    assert chunks[0]["overlap"] == 0 and not chunks[0]["repeated"]
    assert chunks[1]["overlap"] > 0 and chunks[1]["repeated"][0]["text"]
    assert page["chunk_summary"]["count"] == 5 and page["chunk_summary"]["median_tokens"] > 0
    assert page["metadata"]["found"] and page["metadata"]["attributes"]["team"] == "legal"
    assert page["can_ask"] is True


def test_a_file_named_by_its_path_in_the_bucket_is_found_too(client):
    page = _get(client, "support-docs/file", uri="policies/warranty.pdf").json()
    assert page["file"]["uri"] == WARRANTY


def test_a_file_that_failed_has_no_chunks_and_says_why(client):
    files = _get(client, "support-docs/files").json()["files"]
    failed = next(f for f in files if f["state"] == "failed")
    page = _get(client, "support-docs/file", uri=failed["uri"]).json()
    assert page["chunks"] is None and page["can_ask"] is False
    assert page["findings"][0]["level"] == "warn"


def test_a_question_asked_of_a_file_says_where_it_ranks(client):
    page = _get(client, "support-docs/probe", uri=WARRANTY, question="How long does the warranty last?").json()
    assert page["question"] == "How long does the warranty last?"
    assert all(passage["is_this_file"] for passage in page["inside"])
    assert page["across"] and page["findings"]
    assert page["rank"] is None or page["rank"] >= 1


def test_problems_come_back_in_words(client):
    missing_kb = _get(client, "no-such-kb/files")
    assert missing_kb.status_code == 404 and "support-docs" in missing_kb.json()["message"]
    missing_file = _get(client, "support-docs/file", uri="s3://support-docs-bucket/nope.pdf")
    assert missing_file.status_code == 404 and "nope.pdf" in missing_file.json()["message"]
    no_question = _get(client, "support-docs/probe", uri=WARRANTY, question="  ")
    assert no_question.status_code == 400 and "question" in no_question.json()["message"]


def test_a_refused_read_is_a_502_naming_the_error(client, core, monkeypatch):
    def refused(*args, **kwargs):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "not allowed"}}, "GetKnowledgeBase")

    monkeypatch.setattr(core, "describe", refused)
    answer = _get(client, "support-docs/files")
    assert answer.status_code == 502 and "AccessDeniedException" in answer.json()["message"]


def test_the_pages_need_the_token(client):
    assert client.get(f"{BASE}/support-docs/files").status_code == 403


def test_the_search_lists_the_knowledge_bases_each_opening_kb_info(client):
    index = client.get("/api/resources/bedrock_kb", headers=HEADERS).json()
    support = next(r for r in index["resources"] if r["name"] == "support-docs")
    assert support["kind"] == "knowledge base" and support["command"] == "kb_info"
    assert support["arguments"] == {"kb": "support-docs"}
    assert {fact["label"] for fact in support["facts"]} >= {"ID", "Status"}


def test_the_server_loads_bedrock_kb_only_when_a_page_is_asked_for():
    code = "import sys, aws_analyzer.server.app; print('aws_analyzer.bedrock_kb' in sys.modules)"
    environment = {**os.environ, "PYTHONPATH": str(SRC)}
    loaded = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True, env=environment)
    assert loaded.stdout.strip() == "False"


def test_findings_come_worst_first_as_parts():
    found = kb_pages.page_findings([("info", "All good."), ("warn", "Something broke: fix it (see files())")])
    assert [finding.level for finding in found] == ["warn", "info"]
    assert found[0].actions and found[0].actions[0]["command"] == "files"
