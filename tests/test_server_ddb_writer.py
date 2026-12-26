"""
A table's Query writer (src/aws_analyzer/server/ddb_writer.py and its routes, over agent/query_writer.py), on demo.py's
tables in moto and the scripted model of tests/fake_query_writer.py: a request answered with a query that was tried and
its code, one that goes on from it, a pasted query put right, what a read finds, and what can't be asked.
"""

from __future__ import annotations

import json
import threading

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.agent import AgentView
from aws_analyzer.dynamodb import DynamoDBAnalyzer, DynamoDBView
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from test_server_agent import _demo_module, _events, _turn

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
REGION = "us-east-1"
WRITER = "/api/dynamodb/writer/orders"
WANTED = "failed orders, newest first"


@pytest.fixture
def demo(monkeypatch):
    for name in ("AWS_ANALYZER_HISTORY", "AWS_ANALYZER_MCP", "AWS_ANALYZER_MODEL_FILE"):
        monkeypatch.setenv(name, "off")
    with mock_aws():
        module = _demo_module()
        module.seed_dynamodb()
        yield module


def _client_of(view: AgentView) -> TestClient:
    tables = DynamoDBView(DynamoDBAnalyzer(region=REGION), mode="html", progress="off")
    return TestClient(create_app(ReportRunner(Settings(region=REGION), views={"dynamodb": tables}), TOKEN, agent=view))


@pytest.fixture
def client(demo):
    view = AgentView(mode="html", progress="off", region=REGION, toolkits=["lambda"], chat_model=demo._demo_model())
    with _client_of(view) as made:
        yield made


def _write(client: TestClient, words: str = WANTED, **more: object) -> dict:
    answer = client.post(WRITER, headers=HEADERS, json={"words": words, **more})
    assert answer.status_code == 200, answer.text
    return _turn(_events(client, answer.json()["job"]["id"]))


def test_a_request_becomes_a_query_that_was_tried_with_its_code(client):
    turn = _write(client)

    draft = turn["draft"]
    step = draft["steps"][0]
    assert (step["operation"], step["index"], step["is_partial"]) == ("query", "by-status", False)
    assert step["by"].startswith('status = "failed" AND created >= "')
    assert step["found"] == step["examined"] > 0
    assert [snippet["label"] for snippet in step["snippets"]] == ["Python", "AWS CLI", "JavaScript"]
    assert "KeyConditionExpression" in step["snippets"][0]["code"]
    names = [call["name"] for call in turn["calls"]]
    assert set(names[:2]) == {"table_details", "table_shape"} and names[2:] == ["try_query", "show_query"]
    assert not turn["problem"]


def test_the_next_request_goes_on_from_the_query_before(client):
    first = _write(client)
    second = _write(client, "Make it cheaper")

    assert [call["name"] for call in second["calls"]] == ["try_query", "show_query"]
    assert second["draft"]["changes"]
    assert second["draft"]["steps"][0]["read"] == first["draft"]["steps"][0]["read"] + 1
    assert second["draft"]["steps"][0]["found"] == 5
    kept = client.get(WRITER, headers=HEADERS).json()
    assert [turn["number"] for turn in kept["turns"]] == [1, 2]
    assert kept["busy"] is None


def test_a_pasted_query_comes_back_with_what_was_wrong_and_why(client):
    turn = _write(client, "", code='table.query(KeyConditionExpression=Key("status").eq("failed"))',
                  error="ValidationException: Query condition missed key schema element: pk")

    assert turn["code"].startswith("table.query")
    problem = turn["draft"]["problems"][0]
    assert "keys are pk and sk" in problem["what"] and problem["why"] and problem["fix"]


def test_a_question_that_dynamodb_cant_answer_alone_gets_steps_and_a_program(client):
    draft = _write(client, "Which customers spent the most?")["draft"]

    assert len(draft["steps"]) == 2
    assert "defaultdict" in draft["program"]


def test_a_question_about_the_query_is_only_explained(client):
    _write(client)
    turn = _write(client, "Why is it built this way?")

    assert turn["draft"] is None and turn["answer"]


def test_no_items_values_reach_the_model(client):
    calls = _write(client)["calls"]

    told = json.dumps([call["result"] for call in calls])
    assert "gift wrap" not in told and "example.com" not in told


def test_what_a_read_finds_is_read_for_the_page(client):
    read = _write(client)["draft"]["steps"][0]["read"]

    page = client.get(f"{WRITER}/rows", params={"read": read}, headers=HEADERS).json()

    created = [row["cells"]["created"]["text"] for row in page["rows"]]
    assert created and created == sorted(created, reverse=True)
    assert all(row["key"] for row in page["rows"])


def test_a_limited_read_shows_no_more_than_it_asks_for(client):
    _write(client)
    read = _write(client, "Make it cheaper")["draft"]["steps"][0]["read"]

    page = client.get(f"{WRITER}/rows", params={"read": read}, headers=HEADERS).json()

    assert len(page["rows"]) == 5 and page["next"] == ""


def test_a_new_conversation_forgets_the_queries(client):
    _write(client)

    assert client.post(f"{WRITER}/new", headers=HEADERS).json()["turns"] == []
    gone = client.get(f"{WRITER}/rows", params={"read": 1}, headers=HEADERS)
    assert gone.status_code == 404


@pytest.mark.parametrize("asked, status, words", [
    ({}, 400, "Say what you want"),
    ({"error": "ValidationException"}, 400, "Paste the query"),
    ({"words": "x" * 5000}, 400, "too long"),
])
def test_what_cant_be_asked_is_said(client, asked, status, words):
    answer = client.post(WRITER, headers=HEADERS, json=asked)

    assert answer.status_code == status and words in answer.json()["message"]


def test_a_table_that_isnt_there_is_a_404(client):
    answer = client.post("/api/dynamodb/writer/nowhere", headers=HEADERS, json={"words": WANTED})

    assert answer.status_code == 404


def test_one_request_at_a_time(client, demo, monkeypatch):
    import fake_query_writer

    let_go = threading.Event()
    real = fake_query_writer.next_step
    monkeypatch.setattr(fake_query_writer, "next_step", lambda messages: let_go.wait(10) and real(messages))
    view = AgentView(mode="html", progress="off", region=REGION, toolkits=["lambda"], chat_model=demo._demo_model())
    with _client_of(view) as held:
        first = held.post(WRITER, headers=HEADERS, json={"words": WANTED}).json()["job"]
        second = held.post(WRITER, headers=HEADERS, json={"words": WANTED})
        let_go.set()
        assert second.status_code == 409
        assert _turn(_events(held, first["id"]))["draft"]


def test_without_a_model_it_says_how_to_get_one(demo, monkeypatch):
    for name in ("AWS_ANALYZER_AGENT_MODEL", "OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT"):
        monkeypatch.delenv(name, raising=False)
    with _client_of(AgentView(mode="html", progress="off", region=REGION, toolkits=["lambda"])) as made:
        setup = made.get(WRITER, headers=HEADERS).json()
        answer = made.post(WRITER, headers=HEADERS, json={"words": WANTED})

    assert setup["model"]["ready"] is False and setup["model"]["hint"]
    assert answer.status_code == 400
