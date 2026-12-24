"""
aws-analyzer serve's Bedrock chat (server/kb_chat.py): the knowledge bases and models to pick from, a question asked as
a job whose answer streams as 'text' events then a 'turn', follow-ups in one conversation, the settings a question is
sent with, Stop, one question at a time, and the words a question that can't be asked gets. On demo.py's fake Bedrock, which streams answers a few words
at a time.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import threading
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_chat import BedrockChatAnalyzer, BedrockChatView
from aws_analyzer.server import kb_chat
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"
WAIT_SECONDS = 10
QUESTION = "How do refunds work?"


def _demo_module():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    module = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def view():
    with mock_aws():
        clients = _demo_module().seed_bedrock_kb()
        yield BedrockChatView(BedrockChatAnalyzer(region="us-east-1", **clients), mode="html", progress="off")


@pytest.fixture
def client(view):
    runner = ReportRunner(Settings(region="us-east-1"), views={"bedrock_chat": view})
    with TestClient(create_app(runner, TOKEN)) as test_client:
        yield test_client


def _kb_id(client: TestClient, name: str = "support-docs") -> str:
    kbs = client.get("/api/bedrock_chat/choices", headers=HEADERS).json()["kbs"]
    return next(kb["id"] for kb in kbs if kb["name"] == name)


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


def _ask(client: TestClient, question: str = QUESTION, **more) -> dict:
    answer = client.post("/api/bedrock_chat/ask", headers=HEADERS, json={"question": question, **more})
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_choices_list_the_knowledge_bases_and_models_with_the_default_as_offered(client):
    choices = client.get("/api/bedrock_chat/choices", headers=HEADERS).json()

    assert [kb["name"] for kb in choices["kbs"]][:2] == ["support-docs", "sales-playbooks"]
    offered = {model["id"] for model in choices["models"]}
    assert choices["default_model"] in offered
    assert choices["default_model"].startswith("us.anthropic.claude-haiku-4-5")
    assert choices["problems"] == []


def test_choices_say_what_couldnt_be_listed_and_offer_the_rest(client, view, monkeypatch):
    def refused(**kwargs):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListKnowledgeBases")

    monkeypatch.setattr(view.core, "knowledge_bases", refused)
    choices = client.get("/api/bedrock_chat/choices", headers=HEADERS).json()

    assert choices["kbs"] == []
    assert choices["models"]
    assert "Couldn't list the knowledge bases: AccessDeniedException" in choices["problems"][0]


def test_an_answer_streams_then_comes_as_a_turn_with_its_citations_and_sources(client, view):
    asked = _ask(client, kb=_kb_id(client))
    events = _events(client, asked["job"]["id"])

    kinds = [kind for kind, _ in events]
    assert kinds.count("text") >= 2
    assert kinds[-2:] == ["turn", "done"]
    texts = [data["text"] for kind, data in events if kind == "text"]
    assert all(data["blocks"][0]["t"] == "p" for kind, data in events if kind == "text")
    assert all(later.startswith(earlier) for earlier, later in zip(texts, texts[1:]))
    turn = events[-2][1]["turn"]
    assert events[-2][1]["chat"] == asked["chat"]
    assert turn["question"] == QUESTION and turn["number"] == 1 and turn["streamed"]
    assert turn["kb"]["name"] == "support-docs" and turn["model"] == "Claude Haiku 4.5"
    assert 0 < turn["grounded"] <= 1 and turn["cited"] == 3
    assert "[1]" in turn["marked"] and "[1]" not in turn["text"]
    blocks = turn["report"]["blocks"]
    assert [block["kind"] for block in blocks] == ["answer", "findings", "sources"]
    assert "html" not in blocks[0]
    inline = [node for paragraph in blocks[0]["blocks"] for node in paragraph.get("children", [])]
    assert any(node["t"] == "mark" for node in inline) and any(node.get("cited") for node in inline)
    sources = blocks[2]["sources"]
    assert not blocks[2]["retrieve_only"] and [source["number"] for source in sources] == [1, 2, 3]
    assert all(source["name"] and source["parts"] and source["snippet"] for source in sources)
    assert view.answers == []


def test_a_follow_up_keeps_the_conversation_and_a_reload_reads_it_back(client):
    kb = _kb_id(client)
    first = _ask(client, kb=kb)
    _events(client, first["job"]["id"])
    second = _ask(client, "And for gift cards?", chat=first["chat"], kb=kb)
    _events(client, second["job"]["id"])

    assert second["chat"] == first["chat"]
    kept = client.get(f"/api/bedrock_chat/chats/{first['chat']}", headers=HEADERS).json()
    assert [turn["question"] for turn in kept["turns"]] == [QUESTION, "And for gift cards?"]
    assert kept["kb"] == kb


def test_another_knowledge_base_starts_the_conversation_over(client):
    first = _ask(client, kb=_kb_id(client))
    _events(client, first["job"]["id"])
    other = _ask(client, chat=first["chat"], kb=_kb_id(client, "sales-playbooks"))
    _events(client, other["job"]["id"])

    kept = client.get(f"/api/bedrock_chat/chats/{first['chat']}", headers=HEADERS).json()
    assert len(kept["turns"]) == 1
    assert kept["turns"][0]["kb"]["name"] == "sales-playbooks"


def test_search_only_comes_as_passages_without_an_answer(client):
    asked = _ask(client, kb=_kb_id(client), retrieve_only=True)
    events = _events(client, asked["job"]["id"])

    assert "text" not in [kind for kind, _ in events]
    turn = events[-2][1]["turn"]
    assert turn["retrieve_only"] and turn["grounded"] is None and turn["sources"] > 0
    passages = turn["report"]["blocks"][-1]
    assert passages["kind"] == "sources" and passages["retrieve_only"] and len(passages["sources"]) == turn["sources"]
    assert "html" not in [block["kind"] for block in turn["report"]["blocks"]]


@pytest.fixture
def held(monkeypatch):
    """
    Holds every answer back at its first piece of text until the test sets the Event.
    """
    release = threading.Event()
    reached = threading.Event()
    seen = kb_chat._TextSender.seen

    def held_seen(self, text: str) -> None:
        reached.set()
        assert release.wait(WAIT_SECONDS)
        seen(self, text)

    monkeypatch.setattr(kb_chat._TextSender, "seen", held_seen)
    yield reached, release
    release.set()


def test_stop_ends_the_answer_and_keeps_nothing_of_it(client, held):
    reached, release = held
    asked = _ask(client, kb=_kb_id(client))
    assert reached.wait(WAIT_SECONDS)
    client.delete(f"/api/jobs/{asked['job']['id']}", headers=HEADERS)
    release.set()
    events = _events(client, asked["job"]["id"])

    assert events[-1] == ("done", {"state": "stopped", "seconds": events[-1][1]["seconds"]})
    assert any(kind == "note" and data["text"].startswith("Stopped") for kind, data in events)
    assert "turn" not in [kind for kind, _ in events]
    kept = client.get(f"/api/bedrock_chat/chats/{asked['chat']}", headers=HEADERS).json()
    assert kept["turns"] == []


def test_a_conversation_answers_one_question_at_a_time(client, held):
    reached, release = held
    asked = _ask(client, kb=_kb_id(client))
    assert reached.wait(WAIT_SECONDS)

    busy = client.post("/api/bedrock_chat/ask", headers=HEADERS, json={"question": "again", "chat": asked["chat"]})
    release.set()
    _events(client, asked["job"]["id"])

    assert busy.status_code == 409
    assert "still answering" in busy.json()["message"]


def test_a_conversation_opened_while_it_answers_names_the_job_to_follow(client, held):
    reached, release = held
    asked = _ask(client, kb=_kb_id(client))
    assert reached.wait(WAIT_SECONDS)

    address = f"/api/bedrock_chat/chats/{asked['chat']}"
    meanwhile = client.get(address, headers=HEADERS).json()
    listed = client.get("/api/jobs", headers=HEADERS).json()["jobs"]
    release.set()
    _events(client, asked["job"]["id"])
    after = client.get(address, headers=HEADERS).json()

    assert meanwhile["asking"] == {"job": asked["job"]["id"], "question": QUESTION, "retrieve_only": False}
    assert meanwhile["turns"] == []
    assert listed == [], "the chat follows it, so it isn't announced as a finished command"
    assert after["asking"] is None and len(after["turns"]) == 1


def test_a_question_that_cant_be_asked_says_why(client):
    empty = client.post("/api/bedrock_chat/ask", headers=HEADERS, json={"question": "  "})
    gone = client.post("/api/bedrock_chat/ask", headers=HEADERS, json={"question": "hi", "chat": "nope"})
    long = client.post("/api/bedrock_chat/ask", headers=HEADERS, json={"question": "x" * 5_000})
    unread = client.get("/api/bedrock_chat/chats/nope", headers=HEADERS)
    no_token = client.post("/api/bedrock_chat/ask", json={"question": "hi"})

    assert (empty.status_code, empty.json()["message"]) == (400, "Type a question first.")
    assert gone.status_code == 404 and "gone" in gone.json()["message"]
    assert long.status_code == 400 and "at most 4,000" in long.json()["message"]
    assert unread.status_code == 404
    assert no_token.status_code == 403


def test_an_unknown_knowledge_base_is_a_note_naming_the_ones_there(client):
    asked = _ask(client, kb="no-such-kb")
    events = _events(client, asked["job"]["id"])

    note = next(data for kind, data in events if kind == "note")
    assert "No knowledge base 'no-such-kb'" in note["text"] and "support-docs" in note["text"]
    assert events[-1][1]["state"] == "failed"


def test_settings_list_every_field_with_its_help_and_the_ones_a_chat_starts_with(client):
    offered = client.get("/api/bedrock_chat/settings", headers=HEADERS).json()

    keys = [each["key"] for each in offered["fields"]]
    assert keys[:2] == ["n", "search_type"]
    passages = offered["fields"][0]
    assert (passages["label"], passages["kind"], passages["low"], passages["common"]) == ("Passages", "integer", 1, True)
    assert passages["doc"].startswith("How many passages")
    assert offered["starting"] == {"n": 5}
    assert next(each for each in offered["fields"] if each["key"] == "search_type")["choices"] == ["HYBRID", "SEMANTIC"]


def test_a_question_is_sent_with_the_pages_settings_converted_as_set_does(client):
    asked = _ask(client, kb=_kb_id(client), settings={"n": "8", "search_type": "semantic", "temperature": "0.1"})
    events = _events(client, asked["job"]["id"])

    turn = events[-2][1]["turn"]
    assert turn["settings"] == {"n": 8, "search_type": "SEMANTIC", "temperature": 0.1}


def test_settings_that_cant_be_sent_say_so_before_anything_is_asked(client):
    answer = client.post("/api/bedrock_chat/ask", headers=HEADERS,
                         json={"question": QUESTION, "settings": {"n": "lots", "temprature": "0.1"}})

    assert answer.status_code == 400
    message = answer.json()["message"]
    assert message.startswith("Check the settings:")
    assert "'temperature'" in message and "n" in message


def _files(client: TestClient, kb: str, **more) -> dict:
    answer = client.get("/api/bedrock_chat/files", headers=HEADERS, params={"kb": kb, **more})
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_the_files_to_pick_from_are_the_indexed_ones_by_path(client, view):
    listed = _files(client, "support-docs")

    assert listed["kb"] == _kb_id(client)
    paths = [file["folder"] + file["name"] for file in listed["files"]]
    assert "refund-policy.pdf" in [file["name"] for file in listed["files"]]
    assert paths == sorted(paths, key=str.lower)
    searchable = {document.uri for document in view.core.files(listed["kb"]).searchable}
    assert {file["uri"] for file in listed["files"]} == searchable


def test_files_that_cant_be_listed_say_why(client, view, monkeypatch):
    def refused(*args, **kwargs):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListDataSources")

    monkeypatch.setattr(view.core, "files", refused)
    answer = client.get("/api/bedrock_chat/files", headers=HEADERS, params={"kb": "support-docs"})

    assert answer.status_code == 400
    assert "Couldn't list the files: AccessDeniedException" in answer.json()["message"]


@pytest.mark.parametrize("retrieve_only", [False, True])
def test_a_question_looks_only_in_the_files_picked_and_in_all_of_them_again_without(client, retrieve_only):
    kb = _kb_id(client)
    refunds = next(file["uri"] for file in _files(client, kb)["files"] if file["name"] == "refund-policy.pdf")
    first = _ask(client, kb=kb, files=[refunds], retrieve_only=retrieve_only)
    narrowed = _events(client, first["job"]["id"])[-2][1]["turn"]
    second = _ask(client, chat=first["chat"], kb=kb, retrieve_only=retrieve_only)
    whole = _events(client, second["job"]["id"])[-2][1]["turn"]

    assert second["chat"] == first["chat"] and whole["number"] == 2
    assert narrowed["files"] == [refunds] and whole["files"] == []
    assert _source_files(narrowed) == {refunds}
    assert len(_source_files(whole)) > 1


def _source_files(turn: dict) -> set[str]:
    return {source["uri"] for source in turn["report"]["blocks"][-1]["sources"]}
