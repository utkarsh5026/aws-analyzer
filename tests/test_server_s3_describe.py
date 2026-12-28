"""
S3's search in plain English (src/aws_analyzer/server/s3_describe.py over agent/search_writer.py): the search a sentence
becomes, a search the browser can't read mended once, an order that's a ranking instead, and what's said when there's no
model or it fails. A scripted model answers; nothing is read from AWS.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from aws_analyzer.agent import AgentView
from aws_analyzer.agent.search_writer import SEARCH_PROMPT, parse_search_reply
from aws_analyzer.s3.analysis.name_query import KIND_PROBLEM, parse_name_query
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from fake_search_writer import REPLIES
from test_agent import scripted

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
WORDS = "big csv files nobody has touched in a month"


@pytest.fixture(autouse=True)
def _nothing_kept(monkeypatch):
    for name in ("AWS_ANALYZER_HISTORY", "AWS_ANALYZER_MCP", "AWS_ANALYZER_MODEL_FILE"):
        monkeypatch.setenv(name, "off")


def _client(model=None) -> TestClient:
    view = AgentView(mode="html", progress="off", toolkits=["s3"], region="us-east-1", chat_model=model)
    return TestClient(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, agent=view))


def _model(*replies: dict | str):
    texts = [reply if isinstance(reply, str) else json.dumps(reply) for reply in replies]
    return scripted(*[AIMessage(content=text) for text in texts])


def _asked(client: TestClient, words: str = WORDS):
    return client.post("/api/s3/describe", headers=HEADERS, json={"words": words})


def test_a_sentence_becomes_a_search_with_how_it_was_read():
    model = _model({"search": ".csv >1GB older:30d", "where": "bucket",
                    "readings": [{"words": "big", "means": "over 1 GB"}]})
    answer = _asked(_client(model))
    assert answer.status_code == 200, answer.text
    assert answer.json() == {"search": ".csv >1GB older:30d", "where": "bucket", "sort": "", "left_out": "",
                             "ranking": "", "readings": [{"words": "big", "means": "over 1 GB"}]}


def test_the_model_is_sent_the_words_and_no_files():
    model = _model({"search": ".csv"})
    _asked(_client(model))
    system, human = model.prompts[0]
    assert system.content == SEARCH_PROMPT
    assert human.content.startswith("[Asked ") and human.content.endswith(f"\n\n{WORDS}")


def test_a_search_the_browser_cant_read_is_mended_once():
    model = _model({"search": ".csv newer:lastweek"}, {"search": ".csv newer:7d"})
    assert _asked(_client(model)).json()["search"] == ".csv newer:7d"
    assert "'lastweek' isn't a time" in model.prompts[1][-1].content

    still_wrong = _model({"search": ".csv newer:lastweek"}, "I can't do that.")
    assert _asked(_client(still_wrong)).json()["search"] == ".csv newer:lastweek"


def test_folders_can_be_asked_for_by_what_they_hold():
    model = _model({"search": "has:is:folder newer:4h"}, {"search": "has:newer:4h"})
    assert _asked(_client(model), "folders whose files are 4 hours old").json()["search"] == "has:newer:4h"
    assert "has: takes a term about files" in model.prompts[1][-1].content


def test_every_search_the_prompt_shows_can_be_read():
    examples = [line.split(" -> ")[1].split(" (sort")[0] for line in SEARCH_PROMPT.splitlines() if " -> " in line]
    assert len(examples) >= 6
    for example in examples:
        query = parse_name_query(example)
        assert query.is_about_folders and all(term.kind != KIND_PROBLEM for term in query.terms), example


@pytest.mark.parametrize("reply, search, ranking", [
    ({"search": "", "sort": "largest"}, "", "largest"),
    ({"search": "is:file", "sort": "oldest"}, "", "oldest"),
    ({"search": "", "sort": "smallest"}, "is:file", ""),
    ({"search": ".csv", "sort": "largest"}, ".csv", ""),
])
def test_only_an_order_is_a_ranking(reply, search, ranking):
    answer = _asked(_client(_model(reply))).json()
    assert (answer["search"], answer["ranking"]) == (search, ranking)


def test_what_cant_be_answered_is_said_in_words(monkeypatch):
    for name in ("OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_DEPLOYMENT", "AWS_ANALYZER_AGENT_MODEL"):
        monkeypatch.delenv(name, raising=False)
    no_model = _asked(_client())
    assert no_model.status_code == 409
    assert "none is set up" in no_model.json()["message"]
    client = _client(_model("Sure! Which files?"))
    assert _asked(client, "  ").status_code == 400
    assert _asked(client, "x" * 501).status_code == 400
    talked = _asked(client)
    assert talked.status_code == 502
    assert "didn't answer with a search" in talked.json()["message"]


def test_a_model_that_fails_says_why():
    failed = _asked(_client(scripted(RuntimeError("the quota is used up"))))
    assert failed.status_code == 502
    assert "quota is used up" in failed.json()["message"]


def test_a_reply_is_read_forgivingly():
    fenced = 'Here:\n```json\n{"search": " .csv ", "where": "Everywhere", "sort": "Largest", "readings": "none"}\n```'
    draft = parse_search_reply(fenced)
    assert (draft.search, draft.where, draft.sort, draft.readings) == (".csv", "here", "largest", [])
    assert parse_search_reply("no json").is_empty
    odd = parse_search_reply('{"search": 4, "readings": [{"words": "big"}, 7, {"words": "old", "means": "over a year"}]}')
    assert odd.search == "" and [each.words for each in odd.readings] == ["old"]


def test_the_pages_examples_are_ones_the_demo_knows():
    page = Path(__file__).resolve().parents[1].joinpath("web/src/lib/describe.ts").read_text()
    examples = page.split("EXAMPLES = [")[1].split("];")[0].split('"')[1::2]
    assert len(examples) == 4 and set(examples) <= set(REPLIES)
