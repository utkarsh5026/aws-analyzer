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


PASSPHRASE = "orange kettle by the window"


@pytest.fixture
def locked_app(seeded, tmp_path, monkeypatch):
    from aws_analyzer.agent import passphrase

    monkeypatch.setattr(passphrase, "SCRYPT_N", 2**10)
    locked = AgentView(mode="html", progress="off", toolkits=["lambda"], remember_model=tmp_path / "model.json",
                       **seeded)
    locked.core.set_passphrase(PASSPHRASE)
    locked.core.lock()
    return create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, agent=locked)


def test_a_locked_agent_shows_a_browser_only_that_its_locked(locked_app):
    with TestClient(locked_app) as browser:
        setup = browser.get("/api/agent/setup", headers=HEADERS).json()
        assert setup["lock"] == {"has_passphrase": True, "open": False, "minutes": 30, "wait": 0}
        assert setup["turns"] == [] and setup["busy"] is None

        refused = browser.post("/api/agent/ask", headers=HEADERS, json={"question": QUESTION})
        assert refused.status_code == 423
        assert browser.get("/api/agent/conversation", headers=HEADERS).status_code == 423
        assert browser.post("/api/agent/model", headers=HEADERS, json={"provider": "bedrock"}).status_code == 423


def test_a_wrong_passphrase_is_401_then_429_with_retry_after(locked_app):
    from aws_analyzer.agent.passphrase import FREE_TRIES

    with TestClient(locked_app) as browser:
        for _ in range(FREE_TRIES):
            wrong = browser.post("/api/agent/unlock", headers=HEADERS, json={"passphrase": "not it at all"})
            assert wrong.status_code == 401
        waiting = browser.post("/api/agent/unlock", headers=HEADERS, json={"passphrase": "not it at all"})
        assert waiting.status_code == 429
        again = browser.post("/api/agent/unlock", headers=HEADERS, json={"passphrase": PASSPHRASE})
        assert again.status_code == 429
        assert int(again.headers["Retry-After"]) >= 1


def test_each_browser_unlocks_for_itself_and_the_others_dont_see_its_questions(locked_app):
    with TestClient(locked_app) as mine, TestClient(locked_app) as theirs:
        opened = mine.post("/api/agent/unlock", headers=HEADERS, json={"passphrase": PASSPHRASE})
        assert opened.status_code == 200 and opened.json()["lock"]["open"] is True
        assert "httponly" in opened.headers["set-cookie"].lower()

        job = _ask(mine)
        assert theirs.post("/api/agent/ask", headers=HEADERS, json={"question": QUESTION}).status_code == 423
        assert job["id"] not in [each["id"] for each in theirs.get("/api/jobs", headers=HEADERS).json()["jobs"]]
        assert theirs.get(f"/api/jobs/{job['id']}", headers=HEADERS).status_code == 404
        assert theirs.get(f"/api/jobs/{job['id']}/events?token={TOKEN}").status_code == 404

        assert _turn(_events(mine, job["id"]))["answer"]
        assert theirs.get("/api/agent/setup", headers=HEADERS).json()["turns"] == []

        after = mine.post("/api/agent/lock", headers=HEADERS, json={}).json()
        assert after["lock"]["open"] is False
        assert mine.post("/api/agent/ask", headers=HEADERS, json={"question": QUESTION}).status_code == 423
