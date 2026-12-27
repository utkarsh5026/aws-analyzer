"""
A Bedrock knowledge base's Syncs and Search tabs as data (src/aws_analyzer/server/kb_syncs.py and kb_search.py, and
the pure verdicts behind them): what each endpoint answers on demo.py's knowledge bases, and how a bad question,
setting or test question comes back.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView
from aws_analyzer.bedrock_kb.analysis.deciding import compare_retrievals
from aws_analyzer.bedrock_kb.analysis.search_story import check_verdict, compare_verdict, search_verdict
from aws_analyzer.bedrock_kb.analysis.syncs import sync_outcome, sync_totals, syncs_verdict, syncs_within
from aws_analyzer.bedrock_kb.models import (
    DataSourceInfo, EvalCase, EvalReport, IngestionJob, KnowledgeBaseInfo, Passage, Retrieval,
)
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
BASE = "/api/bedrock_kb/kbs"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
REFUNDS = "How long do refunds take?"
NOW = datetime(2026, 5, 10, 12, tzinfo=timezone.utc)


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def client():
    with mock_aws():
        core = BedrockKBAnalyzer(region="us-east-1", **_demo_module().seed_bedrock_kb())
        view = BedrockKBView(core, mode="html", progress="off")
        runner = ReportRunner(Settings(region="us-east-1"), views={"bedrock_kb": view})
        with TestClient(create_app(runner, TOKEN)) as test_client:
            yield test_client


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"{BASE}/{path}", params=params, headers={TOKEN_HEADER: TOKEN})


def test_the_syncs_come_newest_first_with_what_each_did_and_the_command_for_the_next(client):
    page = _get(client, "support-docs/syncs").json()
    started = [sync["started"] for sync in page["history"]]
    assert started == sorted(started, reverse=True)
    assert page["verdict"]["headline"] == "The last sync of docs-s3 left 2 files out" and page["verdict"]["tone"] == "warn"
    assert "3 files changed in S3" in page["verdict"]["detail"]
    left_out = next(sync for sync in page["history"] if sync["failed"])
    assert left_out["outcome"] == "2 files left out" and left_out["tone"] == "warn" and left_out["seconds"] > 0
    assert page["totals"]["ran"] == len(page["syncs"]) > 0
    assert page["sync_steps"][0]["command"].startswith("aws bedrock-agent start-ingestion-job")


def test_a_knowledge_base_never_synced_gets_the_command_for_each_source(client):
    page = _get(client, "sales-playbooks/syncs").json()
    assert page["history"] == [] and page["newest_sync"] is None
    assert page["verdict"]["headline"].startswith("It has never been synced")
    assert len(page["sync_steps"]) == len(page["sources"]) > 0


def test_a_search_answers_its_passages_with_the_question_marked_and_their_files(client):
    page = _get(client, "support-docs/search", question=REFUNDS).json()
    assert page["verdict"]["headline"].startswith("refund-policy.pdf, page 3 matches best")
    first = page["passages"][0]
    assert first["rank"] == 1 and first["share"] == 1.0 and first["uri"].startswith("s3://")
    assert any(part["hit"] and part["text"].lower().startswith("refund") for part in first["parts"])
    assert sum(found["passages"] for found in page["files"]) == len(page["passages"]) == page["asked"] == 5
    assert page["searched"] == "Bedrock's default search" and page["cost"] > 0
    assert not any("Scores are relative" in finding["message"] for finding in page["findings"])


def test_a_comparison_ranks_each_passage_under_each_setting(client):
    page = _get(client, "support-docs/compare", question=REFUNDS).json()
    assert [(setting["search"], setting["n"]) for setting in page["settings"]] == [
        ("By meaning", 5), ("By meaning", 10), ("By meaning and keywords", 5), ("By meaning and keywords", 10)]
    assert page["verdict"]["headline"].startswith("Both searches find the same passages")
    assert "10 passages instead of 5 add" in page["verdict"]["detail"]
    assert all(len(passage["ranks"]) == 4 for passage in page["passages"])
    assert page["passages"][0]["ranks"][0] == 1 and page["passages"][-1]["ranks"][0] is None


def test_test_questions_come_missed_first(client):
    cases = json.dumps([[REFUNDS, "refund-policy.pdf"], ["Can I change my address?", "nowhere.md"]])
    page = _get(client, "support-docs/check", cases=cases).json()
    assert page["verdict"]["headline"] == "1 of 2 questions doesn't find the right file in the top 5"
    assert page["verdict"]["tone"] == "bad" and page["hit_rate"] == 0.5
    assert [case["rank"] for case in page["cases"]] == [None, 1]
    assert page["cases"][0]["first"] and "search_type=" not in page["findings"][0]["message"]


@pytest.mark.parametrize(("path", "params", "words"), [
    ("search", {"question": " "}, "Type a question first"),
    ("search", {"question": "x" * 1_001}, "at most 1,000 characters"),
    ("search", {"question": "x", "n": 0}, "1 to 50 passages"),
    ("compare", {"question": ""}, "Type a question first"),
    ("check", {"cases": "[["}, "couldn't be read"),
    ("check", {"cases": '["one"]'}, "a question per line"),
    ("check", {"cases": json.dumps([["q", "f"]] * 51)}, "At most 50 test questions"),
])
def test_what_cant_be_asked_is_a_bad_request_in_words(client, path, params, words):
    answer = _get(client, f"support-docs/{path}", **params)
    assert answer.status_code == 400 and words in answer.json()["message"]


def test_the_tabs_need_the_token(client):
    for path in ("syncs", "search?question=x", "compare?question=x", "check"):
        assert client.get(f"{BASE}/support-docs/{path}").status_code == 403


def _job(status: str, days: float, **counts: int) -> IngestionJob:
    started = NOW - timedelta(days=days)
    return IngestionJob(f"{status}{days}", "D1", status, started, started + timedelta(minutes=2), **counts)


def _syncs(*jobs: IngestionJob, waiting: int = 0) -> tuple[str, str]:
    source = DataSourceInfo("D1", "docs", last_sync=jobs[0] if jobs else None)
    verdict = syncs_verdict(KnowledgeBaseInfo("KB", data_sources=[source]), list(jobs), waiting, NOW)
    return verdict.headline, verdict.tone


def test_every_syncs_verdict_on_its_own():
    done, failed = _job("COMPLETE", 1), _job("FAILED", 0.5)
    assert _syncs() == ("It has never been synced, so nothing is searchable", "bad")
    assert _syncs(_job("IN_PROGRESS", 0.1), done) == ("A sync of docs is running now", "")
    assert _syncs(failed, done) == ("The last sync of docs failed", "bad")
    assert _syncs(_job("COMPLETE", 1, failed=1)) == ("The last sync of docs left 1 file out", "warn")
    assert _syncs(done, waiting=2) == ("2 files changed in S3 since the last sync", "warn")
    assert _syncs(done) == ("The last syncs took in every file", "ok")
    assert syncs_verdict(KnowledgeBaseInfo("KB"), [], 0, NOW).headline.startswith("It has no data source")


def test_the_totals_count_only_the_window():
    jobs = [_job("COMPLETE", 1, new=2, deleted=1), _job("FAILED", 2), _job("COMPLETE", 40, new=9)]
    totals = sync_totals(syncs_within(jobs, NOW - timedelta(days=30)))
    assert (totals.ran, totals.failed, totals.changed, totals.typical_seconds) == (2, 1, 3, 120.0)
    assert sync_outcome(_job("STOPPED", 1)) == ("Stopped", "warn")


def _run(kind: str, n: int, *chunks: str) -> Retrieval:
    found = [Passage(rank, chunk, uri=f"s3://b/{chunk}.md", chunk_id=chunk) for rank, chunk in enumerate(chunks, 1)]
    return Retrieval("KB", "q", found, n=n, search_type=kind)


def test_a_comparisons_verdict_says_whether_keywords_matter():
    meaning = {"SEMANTIC n=5": _run("SEMANTIC", 5, "a", "b")}
    more = compare_verdict(compare_retrievals({**meaning, "HYBRID n=5": _run("HYBRID", 5, "a", "c")}))
    assert more.headline == "Adding keywords finds 1 passage that meaning alone misses" and "c.md" in more.detail
    order = compare_verdict(compare_retrievals({**meaning, "HYBRID n=5": _run("HYBRID", 5, "b", "a")}))
    assert order.headline.endswith("in a different order")
    alone = compare_verdict(compare_retrievals(meaning))
    assert alone.headline == "Only one kind of search runs on this vector store: by meaning"
    assert compare_verdict(compare_retrievals({})).tone == "bad"


def test_a_search_and_a_check_say_when_all_or_nothing_was_found():
    assert search_verdict(_run("HYBRID", 5), 1).tone == "bad"
    assert search_verdict(_run("HYBRID", 5, "a"), 0).detail == "1 passage from 1 file."
    found = EvalReport(cases=[EvalCase("q", "a", 1), EvalCase("r", "b", 3)])
    assert check_verdict(found).headline == "All 2 questions found their file" and check_verdict(found).tone == "ok"
