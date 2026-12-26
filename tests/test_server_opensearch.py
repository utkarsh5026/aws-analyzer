"""
The OpenSearch pages as data (src/aws_analyzer/server/os_*.py over the pure opensearch/analysis/), on demo.py's domains
and Serverless collections: the list's two steps, a store's page with one it can't look inside, an index, a sample of
documents, one document, a search, typed filters, and how each problem comes back in words.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.opensearch import OpenSearchAnalyzer, OpenSearchView
from aws_analyzer.opensearch.analysis.capacity import group_of, region_capacity, shared_words
from aws_analyzer.opensearch.analysis.documents import document_states, sample_verdict
from aws_analyzer.opensearch.analysis.filter_text import parse_where
from aws_analyzer.opensearch.analysis.listing import store_status
from aws_analyzer.opensearch.analysis.overview import idle_findings, store_verdict
from aws_analyzer.opensearch.analysis.vectors import check_vectors
from aws_analyzer.opensearch.http import OpenSearchError
from aws_analyzer.opensearch.models import (
    Collection, Domain, IndexInfo, Overview, Sample, StoreReport, VectorField,
)
from aws_analyzer.opensearch.prices import OPENSEARCH_PRICES
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.resources import opensearch_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
KB_INDEX = "bedrock-knowledge-base-default-index"


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def seeds():
    with mock_aws():
        yield _demo_module().seed_opensearch()


@pytest.fixture
def core(seeds):
    return OpenSearchAnalyzer(region="us-east-1", **seeds)


@pytest.fixture
def client(core):
    view = OpenSearchView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"opensearch": view})
    with TestClient(create_app(runner, TOKEN)) as test_client:
        yield test_client


def _get(client: TestClient, part: str, **params: object):
    return client.get(f"/api/opensearch/{part}", params=params, headers={TOKEN_HEADER: TOKEN})


def _read(client: TestClient, part: str, **params: object) -> dict:
    answer = _get(client, part, **params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _by_name(listing: dict) -> dict[str, dict]:
    return {each["name"]: each for each in listing["stores"]}


def _messages(page: dict, level: str = "warn") -> list[str]:
    return [finding["message"] for finding in page["findings"] if finding["level"] == level]


def _denied(operation: str) -> ClientError:
    return ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, operation)


def _refuse(operation: str):
    def refused(*args: object, **kwargs: object):
        raise _denied(operation)

    return refused


def test_the_first_step_lists_the_names_without_describing_any(client, core, monkeypatch):
    monkeypatch.setattr(core, "overview", lambda *args, **kwargs: pytest.fail("described them"))
    listing = _read(client, "stores")
    assert listing["steps"] == ["list"] and listing["capacity"] is None and not listing["notes"]
    stores = _by_name(listing)
    assert list(stores)[:3] == ["kb-support", "kb-sandbox", "app-logs"]
    assert set(stores) >= {"vectors-prod", "search-legacy", "rag-dev"}
    assert not stores["vectors-prod"]["is_described"] and stores["vectors-prod"]["status"] == ""


def test_the_second_step_says_how_each_one_stands(client):
    listing = _read(client, "stores", step="details")
    stores = _by_name(listing)
    legacy, sandbox = stores["search-legacy"], stores["kb-sandbox"]
    assert (legacy["status"], legacy["tone"], legacy["warnings"]) == ("Open to anyone", "bad", 1)
    assert legacy["headline"].startswith("Anyone on the internet")
    assert max(stores.values(), key=lambda each: each["rank"]) is legacy
    assert sandbox["kind_words"] == "Serverless · vector search" and sandbox["runs_on"] == "1 OCU"
    assert stores["app-logs"]["reach"] == "VPC only" and stores["vectors-prod"]["runs_on"] == "3 nodes"
    capacity = listing["capacity"]
    assert capacity["minimum"] == 5 and capacity["limit"] == 20
    assert capacity["monthly"] > capacity["monthly_minimum"]


def test_the_list_is_kept_until_it_is_refreshed(client):
    _read(client, "stores", step="details")
    assert _read(client, "stores")["from_memory"] and _read(client, "stores")["steps"] == ["list", "details"]
    assert not _read(client, "stores", step="details", refresh=True)["from_memory"]
    assert _get(client, "stores", step="everything").status_code == 400


def test_what_the_list_could_not_read_is_said_with_its_permission(client, core, monkeypatch):
    monkeypatch.setattr(core, "collection_summaries", _refuse("ListCollections"))
    listing = _read(client, "stores", step="details")
    assert "aoss:ListCollections" in listing["notes"][0]["message"] and listing["capacity"] is None
    assert set(_by_name(listing)) == {"vectors-prod", "search-legacy", "rag-dev"}


def test_a_domain_page_leads_with_what_is_wrong_inside_it(client):
    page = _read(client, "store", store="vectors-prod")
    assert page["verdict"]["tone"] == "bad" and "more memory" in page["verdict"]["headline"]
    assert page["numbers"]["missing"] == 27_000 and page["numbers"]["vector_indexes"] == 3
    assert [part["label"] for part in page["cost_parts"]] == ["Data nodes", "Master nodes", "Storage"]
    assert any(message.startswith("In support-docs, 27,000 of") for message in _messages(page))
    statuses = {index["name"]: index["status"]["label"] for index in page["indexes"]}
    assert statuses == {"app-logs-2026.10": "No vectors", "legacy-faq": "Worth a look", "product-search": "Fine",
                        "support-docs": "Vectors missing"}
    assert page["capacity"] is None


def test_a_collection_page_says_what_it_costs_and_what_passed(client):
    page = _read(client, "store", store="kb-support")
    assert page["store"]["is_serverless"] and page["verdict"] == {
        "headline": "Ready to search", "detail": "1 index with vectors, 13,420 documents.", "tone": "ok"}
    assert "Every document has its vector" in page["passing"]
    assert page["cost"]["monthly"] == pytest.approx(350.4) and page["capacity"]["minimum"] == 5


def test_an_empty_collection_still_costs(client):
    page = _read(client, "store", store="kb-sandbox")
    assert page["verdict"]["headline"].startswith("It's empty, and still costs")
    assert "delete-collection --id p1vn4s8hjw2d6ugq0ezc" in _messages(page)[0]


def test_a_page_is_read_once_for_all_its_tabs(client, core, monkeypatch):
    _read(client, "store", store="vectors-prod")
    monkeypatch.setattr(core, "indexes", lambda *args, **kwargs: pytest.fail("read again"))
    monkeypatch.setattr(core, "index", lambda *args, **kwargs: pytest.fail("read again"))
    index = _read(client, "index", store="vectors-prod", index="support-docs")
    assert index["vectors"][0]["dimension"] == 1024 and index["vectors"][0]["models"]
    assert "client.search(index='support-docs'" in index["query"]
    assert {each["path"] for each in index["filters"]} >= {"lang", "metadata.page", "text"}


def test_a_store_that_does_not_answer_still_has_a_page(client, core, monkeypatch):
    def unreachable(store: object, **kwargs: object):
        raise OpenSearchError(store, "/_cat/indices", None, "ConnectTimeoutError", "timed out")

    monkeypatch.setattr(core, "indexes", unreachable)
    page = _read(client, "store", store="app-logs")
    assert page["numbers"] is None and page["indexes"] == [] and page["settings"]
    said = "".join(part.get("text", "") for part in page["unread"])
    assert "network policy logs-vpc" in said and page["verdict"]["tone"] == "warn"


def test_a_name_that_is_not_there_is_a_404_with_the_closest(client):
    answer = _get(client, "store", store="vectors-prd")
    assert answer.status_code == 404 and "Did you mean 'vectors-prod'?" in answer.json()["message"]
    assert "overview()" not in answer.json()["message"]
    missing = _get(client, "index", store="vectors-prod", index="suport-docs")
    assert missing.status_code == 404 and "Did you mean 'support-docs'?" in missing.json()["message"]
    assert "The Indexes tab lists them" in missing.json()["message"]


def test_a_sample_shows_each_document_and_its_vector(client):
    page = _read(client, "documents", store="vectors-prod", index="support-docs", n=20)
    assert len(page["documents"]) == 20 and page["total"] == 1_840_500 and page["field"] == "embedding"
    first = page["documents"][0]
    assert first["text"] and first["source"].startswith("s3://") and first["state"] in ("fine", "missing", "repeat")
    assert page["check"]["dimensions"][0][0] == 1024


def test_a_typed_filter_finds_the_documents_without_a_vector(client):
    page = _read(client, "documents", store="vectors-prod", index="support-docs", where="embedding is missing")
    assert page["where"] == "embedding is missing" and set(page["states"]) == {"missing"}
    assert page["verdict"]["tone"] == "warn"
    assert _get(client, "documents", store="vectors-prod", index="support-docs", where="what").status_code == 400
    typo = _get(client, "documents", store="vectors-prod", index="support-docs", where="langg = de")
    assert typo.status_code == 400 and "'lang'" in typo.json()["message"]


def test_one_document_comes_whole_without_its_thousand_numbers(client):
    page = _read(client, "document", store="vectors-prod", index="support-docs", id="art-00000")
    assert page["id"] == "art-00000" and "Refunds go back" in page["text"]
    assert "1,024 dims" in page["fields"]["embedding"] and page["vectors"][0]["dimensions"] == 1024
    assert len(page["vectors"][0]["starts"]) == 6
    assert _get(client, "document", store="vectors-prod", index="support-docs", id="nope").status_code == 404


def test_a_question_finds_the_nearest_documents(client):
    page = _read(client, "search", store="kb-support", index=KB_INDEX, question="how do refunds work?", k=4)
    assert len(page["hits"]) == 4 and "refunds" in page["hits"][0]["source"]
    assert page["verdict"]["headline"].endswith("squared L2 distance 0.48")
    assert page["embedding"]["cost"] is not None and "client.search" in page["python"]
    assert all(0 <= hit["share"] <= 1 and hit["fields"] == [] for hit in page["hits"])


def test_a_search_like_a_document_leaves_it_out(client):
    page = _read(client, "search", store="vectors-prod", index="support-docs", like="art-00000", k=3,
                 where="lang = en")
    assert "art-00000" not in [hit["id"] for hit in page["hits"]] and page["embedding"] is None
    assert page["where"] == "lang = 'en'"


def test_a_search_needs_one_thing_to_look_for(client):
    neither = _get(client, "search", store="kb-support", index=KB_INDEX)
    both = _get(client, "search", store="kb-support", index=KB_INDEX, question="a", like="b")
    assert neither.status_code == both.status_code == 400 and "Type a question" in neither.json()["message"]


def test_the_pages_need_the_token(client):
    for part in ("stores", "store?store=x", "index?store=x&index=y", "documents?store=x&index=y",
                 "document?store=x&index=y&id=z", "search?store=x&index=y"):
        assert client.get(f"/api/opensearch/{part}").status_code == 403, part


def test_the_search_finds_collections_and_domains(core, monkeypatch):
    kinds = {each.name: each.kind for each in opensearch_resources(core)}
    assert kinds["kb-support"] == "collection" and kinds["vectors-prod"] == "domain"
    monkeypatch.setattr(core, "collection_summaries", _refuse("ListCollections"))
    assert {each.kind for each in opensearch_resources(core)} == {"domain"}
    monkeypatch.setattr(core, "domain_names", _refuse("ListDomainNames"))
    with pytest.raises(ClientError):
        opensearch_resources(core)


@pytest.mark.parametrize(("typed", "where"), [
    ("", None),
    ("lang = en", {"lang": "en"}),
    ("year >= 2024; score < 0.5", {"year": (">=", 2024), "score": ("<", 0.5)}),
    ("draft = true", {"draft": True}),
    ("code = '42'", {"code": "42"}),
    ("title contains refund policy", {"title": ("contains", "refund policy")}),
    ("path starts with s3://acme/", {"path": ("prefix", "s3://acme/")}),
    ("lang in en, de", {"lang": ["en", "de"]}),
    ("embedding is missing; url is set", {"embedding": ("missing",), "url": ("exists",)}),
    ("url = https://a.b/?x=1", {"url": "https://a.b/?x=1"}),
    ("{'lang': 'en', 'year': ('>=', 2024)}", {"lang": "en", "year": (">=", 2024)}),
])
def test_filters_are_read_as_typed(typed, where):
    assert parse_where(typed) == where


@pytest.mark.parametrize("typed", ["lang", "lang = en; lang = de", "{'lang': en}", "{'lang'}"])
def test_a_filter_that_cannot_be_read_says_how_to_write_it(typed):
    with pytest.raises(ValueError, match="filter|condition"):
        parse_where(typed)


def test_statuses_put_the_worst_first():
    assert store_status(Collection("a", status="FAILED"), 0).tone == "bad"
    assert store_status(Collection("a", status="CREATING"), 0).label == "Creating"
    assert store_status(Domain("a", errors={"describe": "AccessDenied"}), 0).label == "Can't read"
    assert store_status(Domain("a", status="Active"), 2).label == "Worth a look"
    assert store_status(Domain("a"), 0, is_described=False).label == ""


def test_collections_that_share_ocus_are_not_charged_twice():
    pair = [Collection(name, id=name, kind="SEARCH", status="ACTIVE") for name in ("one", "two")]
    capacity = region_capacity(Overview("us-east-1", collections=pair), OPENSEARCH_PRICES)
    group = group_of(pair[0], capacity)
    assert capacity.minimum == 2 and group.names == ["one", "two"] and capacity.used is None
    assert shared_words(pair[0], group).endswith("shared with two")
    found = idle_findings(pair[0], StoreReport(pair[0]), group.monthly, group)
    assert found[0][0] == "info" and "deleting it alone saves nothing" in found[0][1]
    assert region_capacity(Overview("us-east-1"), OPENSEARCH_PRICES) is None


def test_the_verdict_on_one_that_never_started():
    failed = Collection("a", status="FAILED", failure="KMS key disabled")
    assert store_verdict(failed, None, warnings=1).detail == "KMS key disabled"
    assert store_verdict(Collection("a", status="ACTIVE"), None, warnings=0).tone == "warn"


def _sample(vectors: list[object], excludes: list[str] | None = None) -> Sample:
    info = IndexInfo("notes", vectors=[VectorField("v", 2)], source_excludes=excludes or [])
    docs = [{"_id": str(i), **({"v": vector} if vector is not None else {})} for i, vector in enumerate(vectors)]
    check = check_vectors([vector for vector in vectors if vector is not None], "v")
    return Sample("a", "notes", docs, {"v": check}, info=info)


def test_each_document_says_how_its_vector_looks():
    sample = _sample([[1.0, 0.0], None, [0.0, 0.0], [1.0, 0.0], ["x", 1]])
    states = document_states(sample, sample.info.vectors[0])
    assert states == ["fine", "missing", "zeros", "repeat", "broken"]
    assert sample_verdict(sample, states).tone == "warn"


def test_vectors_left_out_of_what_comes_back_are_not_called_missing():
    sample = _sample([None, None], excludes=["v"])
    states = document_states(sample, sample.info.vectors[0])
    assert states == ["", ""] and sample_verdict(sample, states).tone == ""


def test_a_stores_and_an_indexs_page_answer_what_someone_asks_next(client):
    page = _read(client, "store", store="vectors-prod")
    assert [answer["question"] for answer in page["answers"]] == ["Why can't it find some documents?", "Is it serious?"]
    [cost] = _read(client, "store", store="kb-sandbox")["answers"]
    assert cost["question"] == "Why does it cost this?"
    index = _read(client, "index", store="vectors-prod", index="support-docs")
    assert index["answers"][0]["question"] == "Why can't it find some documents?"
