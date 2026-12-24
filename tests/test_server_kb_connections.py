"""
What a Bedrock knowledge base is connected to (src/aws_analyzer/server/kb_connections.py and the pure analysis behind
it): the map, the checks put on it, a file followed into the index and the region's map, on demo.py's knowledge bases,
agents and OpenSearch collections; and how each part that can't be read comes back as a note.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_kb import BedrockKBAnalyzer, BedrockKBView, KBFile
from aws_analyzer.bedrock_kb.analysis.role import DENIED, UNKNOWN, RoleNeed, decision_of
from aws_analyzer.bedrock_kb.analysis.store_place import store_place
from aws_analyzer.bedrock_kb.analysis.trace import file_trace
from aws_analyzer.opensearch import OpenSearchAnalyzer, OpenSearchView
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
KBS = "/api/bedrock_kb/kbs"
REGION_MAP = "/api/bedrock_kb/connections"
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
COLLECTION = "8k2mq7cxlz0r4ef9wtya"
INDEX = "bedrock-knowledge-base-default-index"
VECTOR_FIELD = "bedrock-knowledge-base-default-vector"
WARRANTY = "s3://support-docs-bucket/policies/warranty.pdf"
NEED = RoleNeed("list docs", "s3:ListBucket", "arn:aws:s3:::docs", "source:1")


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def cores():
    demo = _demo_module()
    with mock_aws():
        yield {"bedrock_kb": BedrockKBAnalyzer(region="us-east-1", **demo.seed_bedrock_kb()),
               "opensearch": OpenSearchAnalyzer(region="us-east-1", **demo.seed_opensearch())}


@pytest.fixture
def get(cores):
    views = {"bedrock_kb": BedrockKBView(cores["bedrock_kb"], mode="html", progress="off"),
             "opensearch": OpenSearchView(cores["opensearch"], mode="html", progress="off")}
    with TestClient(create_app(ReportRunner(Settings(region="us-east-1"), views=views), TOKEN)) as client:
        def read(path: str, **params: object) -> dict:
            answer = client.get(path, params=params, headers={TOKEN_HEADER: TOKEN})
            assert answer.status_code == 200, answer.text
            return answer.json()
        yield read


def _by_key(page: dict) -> dict[str, dict]:
    return {node["key"]: node for node in page["nodes"]}


def _by_name(page: dict, lane: str) -> dict[str, dict]:
    return {node["name"]: node for node in page["nodes"] if node["lane"] == lane}


def _refuses(operation: str):
    def refuse(*args, **kwargs):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, operation)
    return refuse


def _facts(node: dict) -> dict[str, str]:
    return {fact["label"]: fact["value"] for fact in node["facts"]}


def test_the_map_holds_everything_from_the_bucket_to_the_lambda_function(get):
    page = get(f"{KBS}/support-docs/connections")
    nodes = _by_key(page)

    assert page["headline"] == "2 data sources feed OpenSearch Serverless, and 2 agents ask it."
    assert set(_by_name(page, "files")) == {"support-docs-bucket", "help.acme.example"}
    assert _by_name(page, "files")["support-docs-bucket"]["note"] == "2 files failed"
    assert nodes["model"]["name"] == "titan-embed-text" and nodes["index"]["name"] == INDEX
    assert [nodes[f"field:{role}"]["name"] for role in ("text", "metadata", "vector")] == [
        "AMAZON_BEDROCK_TEXT_CHUNK", "AMAZON_BEDROCK_METADATA", VECTOR_FIELD]
    assert set(_by_name(page, "agent")) == {"support-agent", "shop-assistant"}
    assert _facts(_by_name(page, "function")["support-agent-actions"])["Run by"] == "support-agent"
    assert page["role"]["name"] == "AmazonBedrockExecutionRoleForKnowledgeBase_support"
    assert all(node["gone"] for node in page["nodes"] if node["lane"] in ("store", "index", "model"))


def test_every_wire_joins_two_things_on_the_map(get):
    for kb in ("support-docs", "hr-policies", "legacy-faq", "sales-playbooks"):
        page = get(f"{KBS}/{kb}/connections")
        keys = {*_by_key(page), "cuts"}
        assert {end for wire in page["wires"] for end in (wire["start"], wire["end"])} <= keys


def test_a_thing_opens_where_the_page_shows_it(get):
    nodes = _by_key(get(f"{KBS}/support-docs/connections"))
    opens = {(key, each["kind"]): each for key, node in nodes.items() for each in node["opens"]}
    assert opens["store", "store"]["target"] == COLLECTION
    assert opens["index", "documents"]["options"] == {"index": INDEX}
    assert opens["source:D0CS3SRC01", "bucket"]["target"] == "s3://support-docs-bucket/policies/"
    assert any(kind == "function" for _, kind in opens)


def test_an_agent_switched_off_is_drawn_but_not_counted(get):
    page = get(f"{KBS}/hr-policies/connections")
    assert page["headline"].endswith("no agent asks it.")
    assert _by_name(page, "agent")["support-agent"]["tone"] == "warn"
    assert _by_key(page)["field:vector"]["name"] == "the vector itself"


def test_the_checks_say_what_the_index_holds_and_what_the_role_may_do(get):
    checks = get(f"{KBS}/support-docs/connections/checks")
    news = {each["key"]: each for each in checks["news"]}

    assert news["index"]["note"] == "13,420 entries" and news["store"]["name"] == "kb-support"
    assert _facts(news["field:vector"]) == {"Type in the index": "knn_vector", "Dimensions the index takes": "1,024"}
    assert {check["decision"] for check in checks["role"]} == {"allowed"} and not checks["problems"]
    assert "can still refuse it" in checks["role_note"]


def test_a_role_that_may_not_read_the_bucket_is_a_problem(get):
    checks = get(f"{KBS}/legacy-faq/connections/checks")
    assert [check["action"] for check in checks["role"] if check["decision"] == "denied"] == [
        "s3:ListBucket", "s3:GetObject"]
    assert "legacy-faq-bucket" in checks["problems"][0]


def test_an_index_that_does_not_match_the_model_is_a_problem(get, cores, monkeypatch):
    read = cores["opensearch"].index

    def narrower(*args, **kwargs):
        index = read(*args, **kwargs)
        index.vectors[0].dimension = 512
        return index

    monkeypatch.setattr(cores["opensearch"], "index", narrower)
    checks = get(f"{KBS}/support-docs/connections/checks")
    assert "makes 1,024 numbers a chunk" in checks["problems"][0] and "512" in checks["problems"][0]
    assert next(each for each in checks["news"] if each["key"] == "field:vector")["tone"] == "bad"


def test_what_cannot_be_read_is_a_note_and_the_rest_still_shows(get, cores, monkeypatch):
    kb = cores["bedrock_kb"]
    monkeypatch.setitem(kb.client._handlers, "list_agents", _refuses("ListAgents"))
    monkeypatch.setitem(kb._clients["iam"]._handlers, "simulate_principal_policy", _refuses("SimulatePrincipalPolicy"))
    monkeypatch.setattr(cores["opensearch"], "collection", _refuses("BatchGetCollection"))
    page = get(f"{KBS}/support-docs/connections")
    checks = get(f"{KBS}/support-docs/connections/checks")

    assert any("bedrock:ListAgents" in note for note in page["notes"]) and len(page["nodes"]) > 8
    assert "0 agents" not in page["headline"] and "no agent" not in page["headline"]
    assert not checks["role"] and "iam:SimulatePrincipalPolicy" in checks["role_note"]
    assert "couldn't be looked up" in checks["notes"][0]


def test_an_indexed_file_is_followed_all_the_way(get):
    traced = get(f"{KBS}/support-docs/trace", uri=WARRANTY)
    assert traced["trace"]["reached"] == 4 and traced["trace"]["tone"] == "ok" and not traced["sync_command"]
    assert len(traced["page"]["chunks"]["chunks"]) == 5 and traced["cut"].startswith("about ")
    assert {field["role"] for field in traced["fields"]} == {"text", "metadata", "vector"}
    assert traced["model"] == "titan-embed-text" and traced["dims"] == 1024 and traced["index"] == INDEX


def test_a_file_waiting_for_a_sync_stops_in_s3_with_the_command_that_syncs_it(get):
    files = get(f"{KBS}/support-docs/files")["files"]
    new = next(f for f in files if f["state"] == "new")
    traced = get(f"{KBS}/support-docs/trace", uri=new["uri"])
    assert traced["trace"]["reached"] == 1
    assert traced["sync_command"].startswith("aws bedrock-agent start-ingestion-job")


@pytest.mark.parametrize(("state", "reached", "tone"), [
    ("failed", 1, "bad"), ("changed", 4, "warn"), ("deleted", 4, "warn"), ("indexing", 1, ""), ("ignored", 1, "")])
def test_how_far_a_file_got_follows_its_state(state, reached, tone):
    trace = file_trace(KBFile(uri="s3://b/a.pdf", state=state, reason="Encrypted."))
    assert (trace.reached, trace.tone) == (reached, tone)


def test_the_region_shares_a_model_and_shows_the_collection_nothing_uses(get):
    page = get(REGION_MAP)
    assert page["headline"] == "4 knowledge bases and 5 vector databases, 1 of them used by no knowledge base here"
    stores = _by_name(page, "store")
    assert stores["kb-sandbox"]["note"] == "No knowledge base uses it" and not stores["kb-sandbox"]["users"]
    assert stores["kb-support"]["users"] == ["support-docs"]
    assert len(_by_name(page, "model")["titan-embed-text"]["users"]) == 3
    assert {end for wire in page["wires"] for end in (wire["start"], wire["end"])} <= set(_by_key(page))


def test_the_region_says_when_the_collections_cannot_be_listed(get, cores, monkeypatch):
    monkeypatch.setattr(cores["opensearch"], "list_collections", _refuses("ListCollections"))
    page = get(REGION_MAP)
    assert "aoss:ListCollections" in page["notes"][0] and "kb-sandbox" not in _by_name(page, "store")


def test_a_refusal_that_depends_on_a_condition_is_not_known():
    refused = {"EvaluationResults": [{"EvalActionName": "s3:ListBucket", "EvalDecision": "implicitDeny"}]}
    assert decision_of(NEED, refused).decision == DENIED
    refused["EvaluationResults"][0]["MissingContextValues"] = ["aws:SourceVpc"]
    unsure = decision_of(NEED, refused)
    assert unsure.decision == UNKNOWN and unsure.missing == ["aws:SourceVpc"]


def test_a_kind_of_store_it_does_not_know_still_has_its_name():
    assert store_place("", {}) is None
    assert store_place("SOMETHING_NEW", {}).title == "Something New"
