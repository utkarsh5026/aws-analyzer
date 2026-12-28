"""
aws-analyzer serve's agent (server/agent_chat.py and agent_sessions.py): what the page opens with (the model, the
toolkits, questions to start from), a question that starts a session, its job's steps streamed as 'step' events then a
'turn' with its answer, citations, findings and the page's own commands, sessions side by side, and the words a question
that can't be asked gets. On demo.py's Lambda functions in moto and its scripted model.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import threading
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.agent import AgentView
from aws_analyzer.agent.answers import AgentStep, ToolCall
from aws_analyzer.server.agent_chat import AgentChats, call_link
from aws_analyzer.server.agent_sessions import _JobTurn
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.jobs import Job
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


def _start(client: TestClient, question: str = QUESTION, **asked) -> dict:
    answer = client.post("/api/agent/sessions", headers=HEADERS, json={"question": question, **asked})
    assert answer.status_code == 200, answer.text
    return answer.json()


def _ask(client: TestClient, question: str = QUESTION) -> dict:
    return _start(client, question)["job"]


def _sessions(client: TestClient) -> dict[str, dict]:
    listed = client.get("/api/agent/sessions", headers=HEADERS).json()["sessions"]
    return {session["id"]: session for session in listed}


@contextmanager
def _held_model(seeded):
    """
    Holds every model call until the block ends.
    """
    model_class = type(seeded["chat_model"])
    answering, release = model_class._generate, threading.Event()

    def held(self, *args, **kwargs):
        release.wait(WAIT_SECONDS)
        return answering(self, *args, **kwargs)

    model_class._generate = held
    try:
        yield
    finally:
        release.set()
        model_class._generate = answering


def _turn(events: list[tuple[str, dict]]) -> dict:
    return next(data["turn"] for kind, data in events if kind == "turn")


def test_setup_names_the_model_the_toolkits_and_questions_to_start_from(client):
    setup = client.get("/api/agent/setup", headers=HEADERS).json()

    assert setup["model"]["ready"] is True
    assert "lambda" in [toolkit["name"] for toolkit in setup["toolkits"]]
    assert setup["suggestions"]
    assert all("lambda" in suggestion["services"] for suggestion in setup["suggestions"])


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


def test_a_session_keeps_its_answers_for_a_page_that_opens_later(client):
    started = _start(client, about="lambda_functions|orders-etl")
    _events(client, started["job"]["id"])

    opened = client.get(f"/api/agent/sessions/{started['session']['id']}", headers=HEADERS).json()

    assert [turn["question"] for turn in opened["turns"]] == [QUESTION]
    assert opened["busy"] is None and opened["model"]["ready"] is True
    line = opened["session"]
    assert (line["state"], line["title"], line["questions"]) == ("done", QUESTION, 1)
    assert line["about"] == "lambda_functions|orders-etl"
    assert line["more"] and "**" not in line["more"]


def test_a_follow_up_goes_on_in_its_session(client):
    started = _start(client)
    _events(client, started["job"]["id"])
    address = f"/api/agent/sessions/{started['session']['id']}"

    asked = client.post(f"{address}/ask", headers=HEADERS, json={"question": "And why?"}).json()
    _events(client, asked["job"]["id"])

    turns = client.get(address, headers=HEADERS).json()["turns"]
    assert [turn["question"] for turn in turns] == [QUESTION, "And why?"]
    assert turns[1]["calls"][0]["ref"] == len(turns[0]["calls"]) + 1
    assert len(_sessions(client)) == 1


def test_sessions_work_side_by_side_and_the_fourth_waits(client, seeded):
    with _held_model(seeded):
        started = [_start(client, f"Which Lambda failed? ({number})") for number in range(4)]
        ids = [each["session"]["id"] for each in started]
        while_held = _sessions(client)
        again = client.post(f"/api/agent/sessions/{ids[0]}/ask", headers=HEADERS, json={"question": "And now?"})
        opened = client.get(f"/api/agent/sessions/{ids[0]}", headers=HEADERS).json()
    turns = [_turn(_events(client, each["job"]["id"])) for each in started]

    assert [while_held[each]["state"] for each in ids] == ["working"] * 3 + ["queued"]
    assert again.status_code == 409 and "still answering" in again.json()["message"]
    assert opened["busy"]["arguments"]["question"] == "Which Lambda failed? (0)"
    assert [turn["question"] for turn in turns] == [f"Which Lambda failed? ({number})" for number in range(4)]
    first = turns[0]["numbers"]
    assert all(turn["numbers"]["operations"] == first["operations"] for turn in turns)
    assert all([call["ref"] for call in turn["calls"]] == [1, 2, 3, 4] for turn in turns)


def test_a_queued_question_stopped_never_runs(client, seeded):
    with _held_model(seeded):
        started = [_start(client, f"Question {number}") for number in range(4)]
        queued = started[-1]
        client.delete(f"/api/jobs/{queued['job']['id']}", headers=HEADERS)
        events = _events(client, queued["job"]["id"])
        opened = client.get(f"/api/agent/sessions/{queued['session']['id']}", headers=HEADERS).json()
    for each in started[:-1]:
        _events(client, each["job"]["id"])

    assert events[-1] == ("done", events[-1][1]) and events[-1][1]["state"] == "stopped"
    assert (opened["unanswered"], opened["problem"]) == ("Question 3", "Stopped before it started.")
    assert opened["turns"] == [] and opened["session"]["state"] == "stopped"


def test_a_session_is_renamed_and_deleted(client):
    started = _start(client)
    _events(client, started["job"]["id"])
    address = f"/api/agent/sessions/{started['session']['id']}"

    renamed = client.patch(address, headers=HEADERS, json={"title": " Nightly  failures "}).json()
    empty = client.patch(address, headers=HEADERS, json={"title": " "})
    left = client.delete(address, headers=HEADERS).json()
    gone = client.get(address, headers=HEADERS)

    assert renamed["session"]["title"] == "Nightly failures"
    assert empty.status_code == 400 and "can't be empty" in empty.json()["message"]
    assert left["sessions"] == []
    assert gone.status_code == 404 and "gone" in gone.json()["message"]


def test_the_days_limit_is_shown_and_changed(client):
    untouched = client.get("/api/agent/sessions", headers=HEADERS).json()
    _events(client, _ask(client)["id"])
    day = client.get("/api/agent/sessions", headers=HEADERS).json()["day"]
    changed = client.post("/api/agent/limits", headers=HEADERS, json={"usd": 25}).json()
    refused = client.post("/api/agent/limits", headers=HEADERS, json={"usd": 0})

    assert untouched == {"sessions": [], "day": None}
    assert (day["usd_limit"], day["at_once"]) == (10.0, 3)
    assert changed["usd_limit"] == 25
    assert refused.status_code == 400 and "above 0" in refused.json()["message"]


def test_its_notification_opens_the_session(client):
    started = _start(client)
    _events(client, started["job"]["id"])

    kept = client.get("/api/notifications", headers=HEADERS).json()

    assert f"#/agent/{started['session']['id']}" in json.dumps(kept)


@pytest.mark.parametrize(("path", "body", "says"), [
    ("", {"question": "   "}, "Type a question"),
    ("/{id}/resume", {"choice": "go"}, "Nothing is waiting"),
    ("/{id}/resume", {"choice": "maybe"}, "Pick one of"),
])
def test_what_cant_be_asked_says_why(client, path, body, says):
    started = _start(client)
    _events(client, started["job"]["id"])
    address = "/api/agent/sessions" + path.format(id=started["session"]["id"])

    answer = client.post(address, headers=HEADERS, json=body)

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
    answer = client.post("/api/agent/sessions", headers=HEADERS,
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
    answer = client.post("/api/agent/sessions", headers=HEADERS, json=body)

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


def test_a_question_asked_from_a_page_tells_the_model_what_it_shows(client):
    answer = client.post("/api/agent/sessions", headers=HEADERS, json={"question": QUESTION, "focus": FUNCTION_FOCUS})
    assert answer.status_code == 200, answer.text

    turn = _turn(_events(client, answer.json()["job"]["id"]))

    assert turn["focus"] == ["orders-etl", "Code tab", "handler.py"]
    sent = client.app.state.agent_sessions.board.all()[0].answers[-1].focus
    assert sent.service == "lambda" and sent.value("file") == "handler.py"
    assert "browser tab" in sent.place


def test_every_service_on_the_page_can_be_asked_about():
    from aws_analyzer.server.agent_chat import FOCUS_PLACES, FOCUS_SERVICE_OF
    from aws_analyzer.server.catalog import SERVICES

    shown_inside_another = {"bedrock_chat"}
    assert set(FOCUS_SERVICE_OF) == {service.key for service in SERVICES} - shown_inside_another
    assert set(FOCUS_PLACES) == set(FOCUS_SERVICE_OF.values())


def test_a_page_that_says_something_is_wrong_is_asked_about_that_first(client):
    page = {"service": "lambda_functions", "kind": "function", "parts": [{"key": "function", "value": "orders-etl"}],
            "says": "3 of its 40 runs failed.", "tone": "bad"}

    bad = client.post("/api/agent/focus", headers=HEADERS, json=page).json()
    fine = client.post("/api/agent/focus", headers=HEADERS, json={**page, "tone": "ok"}).json()

    assert bad["reads"]
    assert bad["questions"][0] == "Why does orders-etl fail, and what should I change?"
    assert fine["questions"][0] == "How is orders-etl doing, and what should I fix first?"
    assert bad["chips"] == ["orders-etl"]
    assert 'The page says: "3 of its 40 runs failed."' in bad["told"]


@pytest.mark.parametrize("service", ["glue", "dynamodb"])
def test_a_service_the_agent_has_no_tools_for_is_asked_about_what_its_page_says(client, service):
    page = {"service": service, "kind": "table", "parts": [{"key": "table", "value": "sessions"}]}

    silent = client.post("/api/agent/focus", headers=HEADERS, json=page).json()
    speaking = client.post("/api/agent/focus", headers=HEADERS, json={**page, "says": "It turned away 12."}).json()

    assert not silent["reads"] and silent["questions"] == []
    assert speaking["questions"] == ["What does this page tell me, and what should I do first?"]


def test_a_saved_answer_keeps_what_the_page_said():
    from aws_analyzer._kit.focus import Focus, FocusPart
    from aws_analyzer.agent.chats import _focus

    record = {"service": "dynamodb", "kind": "table", "parts": [{"key": "table", "value": "a", "text": "a"}],
              "says": "It turned away 12."}
    assert _focus(record) == Focus("dynamodb", "table", parts=(FocusPart("table", "a", "a"),), says="It turned away 12.")


@pytest.mark.parametrize(("focus", "says"), [
    ({"service": "lightsail", "kind": "box"}, "can't look at 'lightsail' pages"),
    ({"service": "s3", "kind": "Folder!"}, "isn't a name"),
    ({"service": "s3", "kind": "folder", "parts": [{"key": "folder", "value": "x"}] * 13}, "at most 12 parts"),
])
def test_a_focus_the_agent_cant_take_says_why(client, focus, says):
    answer = client.post("/api/agent/focus", headers=HEADERS, json=focus)

    assert answer.status_code == 400
    assert says in answer.json()["message"]


def test_a_helpers_work_is_sent_with_its_task_and_what_it_reported(seeded):
    view = AgentView(mode="html", progress="off", toolkits=["lambda"], subagents=True, **seeded)
    with TestClient(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, agent=view)) as client:
        turn = _turn(_events(client, _ask(client, "Look into each Lambda that failed, side by side")["id"]))

    helpers = [call for call in turn["calls"] if call["helper"]]
    assert [call["helper"]["title"] for call in helpers] == ["Lambda", "Lambda"]
    first = helpers[0]["helper"]
    assert first["services"] == ["lambda"] and first["task"].startswith("Find out why") and first["conclusion"]
    refs = {call["ref"] for call in helpers}
    assert {call["within"] for call in turn["calls"] if call["name"] == "function_errors"} == refs


def test_a_sessions_line_counts_the_helpers_at_work():
    listener = _JobTurn(None, Job("agent", "ask", "ask()", {}), SimpleNamespace(doing=""))
    helper, step = ToolCall("investigate", {"service": "lambda", "task": "Look"}), ToolCall("find_functions")

    listener.step(AgentStep("tool", call=helper))
    listener.step(AgentStep("tool", call=step))
    assert len(listener.helping) == 1 and listener.session.doing == "Finding functions"

    listener.step(AgentStep("tool_done", call=helper))
    assert not listener.helping


def test_the_served_agent_has_helpers_unless_told_otherwise():
    for wanted in (True, False):
        chats = AgentChats(ReportRunner(Settings(region="us-east-1", agent_helpers=wanted)))
        assert (chats.view.core.investigator_kit is not None) is wanted


def test_a_file_named_with_an_at_sign_reaches_the_model_and_lets_it_suggest_a_change():
    from aws_analyzer.agent.prompt import looking_at
    from aws_analyzer.agent.toolkits.code_tools import is_about_code
    from aws_analyzer.server.agent_chat import FocusRequest, page_focus

    named = {"key": "mentioned_file", "value": "src/db.py:20-30", "text": "@src/db.py:20-30"}
    focus = page_focus(FocusRequest(service="lambda_functions", kind="code", parts=[named]))
    assert "mentioned file: @src/db.py:20-30 (src/db.py:20-30)" in looking_at(focus)
    assert is_about_code(focus)


def _asked_about(lines: str) -> dict:
    parts = [{"key": "function", "value": "orders-etl", "text": "orders-etl"}]
    parts += [{"key": "lines", "value": lines, "text": lines}] if lines else []
    return {"service": "lambda_functions", "kind": "code", "region": "us-east-1", "parts": parts}


def _ask_about(client: TestClient, question: str, lines: str) -> dict:
    asked = client.post("/api/agent/sessions", headers=HEADERS, json={
        "question": question, "service": "lambda_functions", "target": "orders-etl", "focus": _asked_about(lines)})
    assert asked.status_code == 200, asked.text
    return _turn(_events(client, asked.json()["job"]["id"]))


def test_a_question_about_lines_picked_in_the_editor_can_suggest_a_change_to_them(client):
    turn = _ask_about(client, "Make this faster", "etl.py:20-22")
    [change] = turn["suggested"]
    assert (change["file"], change["start"], len(change["old"])) == ("etl.py", 20, 4)
    assert change["old"][0].strip() == "for row in rows:"
    assert "batch_writer()" in change["new"][0]
    assert "etl.py:20-22" in turn["focus"]


def test_a_question_about_no_lines_has_no_change_to_suggest(client):
    assert _ask_about(client, QUESTION, "")["suggested"] == []
