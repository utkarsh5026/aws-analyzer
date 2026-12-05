"""
aws-analyzer serve's agent (server/agent_chat.py): what the page opens with (the model, the toolkits, questions to
start from), a question asked as a job whose steps stream as 'step' events then a 'turn' with its answer, citations,
findings and the page's own commands, one question at a time, a new conversation, and the words a question that can't
be asked gets. On demo.py's Lambda functions in moto and its scripted model.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.agent import AgentView
from aws_analyzer.server.agent_chat import call_link
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
QUESTION = "Which Lambda failed in the last 24 hours, and why?"
WAIT_SECONDS = 20


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def seeded(monkeypatch):
    for name in ("AWS_ANALYZER_HISTORY", "AWS_ANALYZER_MCP", "AWS_ANALYZER_MODEL_FILE"):
        monkeypatch.setenv(name, "off")
    with mock_aws():
        yield _demo_module().seed_agent()


@pytest.fixture
def view(seeded):
    return AgentView(mode="html", progress="off", toolkits=["lambda"], **seeded)


@pytest.fixture
def client(view):
    runner = ReportRunner(Settings(region="us-east-1"))
    with TestClient(create_app(runner, TOKEN, agent=view)) as test_client:
        yield test_client


def _events(client: TestClient, job_id: str) -> list[tuple[str, dict]]:
    with client.stream("GET", f"/api/jobs/{job_id}/events?token={TOKEN}") as stream:
        body = "".join(stream.iter_text())
    events, kind = [], ""
    for line in body.splitlines():
        if line.startswith("event: "):
            kind = line[len("event: "):]
        elif line.startswith("data: "):
            events.append((kind, json.loads(line[len("data: "):])))
    return events


def _ask(client: TestClient, question: str = QUESTION) -> dict:
    answer = client.post("/api/agent/ask", headers=HEADERS, json={"question": question})
    assert answer.status_code == 200, answer.text
    return answer.json()["job"]


def _turn(events: list[tuple[str, dict]]) -> dict:
    return next(data["turn"] for kind, data in events if kind == "turn")


def test_setup_names_the_model_the_toolkits_and_questions_to_start_from(client):
    setup = client.get("/api/agent/setup", headers=HEADERS).json()

    assert setup["model"]["ready"] is True
    assert "lambda" in [toolkit["name"] for toolkit in setup["toolkits"]]
    assert setup["suggestions"]
    assert all("lambda" in suggestion["services"] for suggestion in setup["suggestions"])
    assert setup["turns"] == []
    assert setup["busy"] is None


def test_a_question_streams_its_steps_then_the_answer_with_its_citations(client):
    job = _ask(client)

    events = _events(client, job["id"])
    kinds = [kind for kind, _ in events]
    assert "step" in kinds
    assert kinds.index("step") < kinds.index("turn")
    assert kinds[-1] == "done"

    turn = _turn(events)
    assert turn["question"] == QUESTION
    assert turn["error"] is None
    assert turn["answer"]
    assert {call["state"] for call in turn["calls"]} == {"ok"}
    refs = {call["ref"] for call in turn["calls"]}
    cited = {ref for finding in turn["findings"] for ref in finding.get("evidence", [])}
    assert cited and cited <= refs
    links = [finding["link"] for finding in turn["findings"] if finding.get("link")]
    assert links and links[0]["service"] == "lambda_functions"


def test_the_answer_comes_with_questions_to_ask_next(client):
    turn = _turn(_events(client, _ask(client)["id"]))

    assert turn["follow_ups"]
    assert all(question != QUESTION for question in turn["follow_ups"])


def test_the_answer_is_kept_for_a_page_that_opens_later(client):
    _events(client, _ask(client)["id"])

    setup = client.get("/api/agent/setup", headers=HEADERS).json()

    assert [turn["question"] for turn in setup["turns"]] == [QUESTION]


def test_a_new_conversation_starts_empty(client):
    _events(client, _ask(client)["id"])

    conversation = client.post("/api/agent/new", headers=HEADERS, json={}).json()

    assert conversation["turns"] == []


def test_one_question_at_a_time(client, seeded):
    model_class = type(seeded["chat_model"])
    answering = model_class._generate
    release = threading.Event()

    def held(self, *args, **kwargs):
        release.wait(WAIT_SECONDS)
        return answering(self, *args, **kwargs)

    model_class._generate = held
    try:
        first = _ask(client)
        second = client.post("/api/agent/ask", headers=HEADERS, json={"question": "And now?"})
        busy = client.get("/api/agent/setup", headers=HEADERS).json()["busy"]
    finally:
        release.set()
        model_class._generate = answering
    _events(client, first["id"])

    assert second.status_code == 409
    assert "still answering" in second.json()["message"]
    assert busy["arguments"]["question"] == QUESTION


@pytest.mark.parametrize(("path", "body", "says"), [
    ("/api/agent/ask", {"question": "   "}, "Type a question"),
    ("/api/agent/resume", {"choice": "go"}, "Nothing is waiting"),
    ("/api/agent/resume", {"choice": "maybe"}, "Pick one of"),
])
def test_what_cant_be_asked_says_why(client, path, body, says):
    answer = client.post(path, headers=HEADERS, json=body)

    assert answer.status_code == 400
    assert says in answer.json()["message"]


def test_the_api_needs_the_token(client):
    assert client.get("/api/agent/setup").status_code in {401, 403}


def test_a_view_call_becomes_the_page_command_it_opens():
    link = call_link("LambdaView().errors('orders-etl', since='24h')")

    assert link["service"] == "lambda_functions"
    assert link["command"] == "errors"
    assert link["args"]["since"] == "24h"
    assert "orders-etl" in link["args"].values()
    assert call_link("not a call at all") is None


def test_setup_and_the_commands_route_list_what_it_can_run(client):
    setup = client.get("/api/agent/setup", headers=HEADERS).json()
    listed = client.get("/api/agent/commands", headers=HEADERS).json()

    assert listed["commands"] == setup["commands"]
    names = [command["name"] for command in listed["commands"]]
    assert names[:4] == ["health", "explain", "cost", "security"]
    assert "why-failing" in names and "where-space-goes" not in names
    failing = next(command for command in listed["commands"] if command["name"] == "why-failing")
    assert failing["services"] == ["lambda_functions"]
    assert failing["usage"] == {"lambda_functions": "/why-failing [function]"}
    assert listed["kinds"]["lambda_functions"] == "function" and listed["kinds"]["s3"] == "bucket"


def test_a_command_runs_on_the_pages_service_and_thing(client):
    answer = client.post("/api/agent/ask", headers=HEADERS,
                         json={"question": "/why-failing", "service": "lambda_functions", "target": "orders-etl"})
    assert answer.status_code == 200, answer.text

    turn = _turn(_events(client, answer.json()["job"]["id"]))

    assert turn["question"] == "/why-failing orders-etl"
    assert turn["command"] == "why-failing"
    assert turn["error"] is None and turn["answer"]


@pytest.mark.parametrize(("body", "says"), [
    ({"question": "/explain-code"}, "is about one function"),
    ({"question": "/nope"}, "no command /nope"),
    ({"question": "/health", "service": "athena"}, "no commands for 'athena'"),
])
def test_a_command_that_cant_run_says_why_before_it_starts(client, body, says):
    answer = client.post("/api/agent/ask", headers=HEADERS, json=body)

    assert answer.status_code == 400
    assert says in answer.json()["message"]


FUNCTION_FOCUS = {"service": "lambda_functions", "kind": "code", "region": "us-east-1",
                  "parts": [{"key": "function", "value": "orders-etl", "text": "orders-etl"},
                            {"key": "tab", "value": "code", "text": "Code tab"},
                            {"key": "file", "value": "handler.py", "text": "handler.py"}]}


def test_a_pages_focus_comes_back_with_questions_worth_asking(client):
    answer = client.post("/api/agent/focus", headers=HEADERS, json=FUNCTION_FOCUS)
    assert answer.status_code == 200, answer.text

    shown = answer.json()

    assert shown["chips"] == ["orders-etl", "Code tab", "handler.py"]
    assert shown["questions"][0] == "What does handler.py do?"
    assert "function's page" in shown["told"] and "orders-etl" in shown["told"]


def test_a_question_asked_from_a_page_tells_the_model_what_it_shows(client, view):
    answer = client.post("/api/agent/ask", headers=HEADERS, json={"question": QUESTION, "focus": FUNCTION_FOCUS})
    assert answer.status_code == 200, answer.text

    turn = _turn(_events(client, answer.json()["job"]["id"]))

    assert turn["focus"] == ["orders-etl", "Code tab", "handler.py"]
    sent = view.core.history[-1].focus
    assert sent.service == "lambda" and sent.value("file") == "handler.py"
    assert "browser tab" in sent.place


@pytest.mark.parametrize(("focus", "says"), [
    ({"service": "athena", "kind": "query"}, "can't look at 'athena' pages"),
    ({"service": "s3", "kind": "Folder!"}, "isn't a name"),
    ({"service": "s3", "kind": "folder", "parts": [{"key": "folder", "value": "x"}] * 9}, "at most 8 parts"),
])
def test_a_focus_the_agent_cant_take_says_why(client, focus, says):
    answer = client.post("/api/agent/focus", headers=HEADERS, json=focus)

    assert answer.status_code == 400
    assert says in answer.json()["message"]
