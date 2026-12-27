"""
Searching a function's logs on its page: words and a condition together, how many lines a read goes through and what it
says when that wasn't enough (server/runs.py, server/run_limits.py), and a search asked for in plain English
(server/log_ask.py, agent/log_search.py), with a scripted model.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import boto3
import pytest
from fastapi.testclient import TestClient
from test_agent import says, scripted
from test_lambda_functions import aws, create, lambda_clients, put_logs, role  # noqa: F401 - fixtures
from test_server_jobs import HEADERS, TOKEN, demo_lambda  # noqa: F401 - a fixture

from aws_analyzer.agent import AgentView
from aws_analyzer.agent.log_search import LogSearch, log_search_prompt, parse_log_search
from aws_analyzer.lambda_functions import BUILTIN_FIELDS, Function, LambdaAnalyzer, LambdaView, LogPage
from aws_analyzer.server.app import create_app
from aws_analyzer.server.log_ask import search_problem
from aws_analyzer.server.run_limits import LINE_LIMITS, asked_limit, more_json
from aws_analyzer.server.runner import ReportRunner, Settings

RUNS = "/api/lambda_functions/runs?name=orders-etl"
ASK = "/api/lambda_functions/ask-logs"
KNOWN = set(BUILTIN_FIELDS) | {"rows", "query.region"}
NOW = datetime(2026, 11, 20, tzinfo=timezone.utc)


def _client(core: LambdaAnalyzer, *replies: object) -> tuple[TestClient, object]:
    model = scripted(*replies)
    agent = AgentView(mode="html", progress="off", region="us-east-1", toolkits=["lambda"], chat_model=model)
    runner = ReportRunner(Settings(region="us-east-1"),
                          views={"lambda_functions": LambdaView(core, mode="html", progress="off")})
    return TestClient(create_app(runner, TOKEN, agent=agent)), model


def _get(client: TestClient, more: str) -> dict:
    answer = client.get(f"{RUNS}{more}", headers=HEADERS)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _reply(**search: object) -> object:
    return says(json.dumps(search))


def test_words_and_a_condition_must_both_hold(demo_lambda):  # noqa: F811
    client, _ = _client(demo_lambda)
    words = _get(client, "&since=24h&search=KeyError")
    longest = sorted(run["duration_ms"] for run in words["runs"])[len(words["runs"]) // 2]
    both = _get(client, f"&since=24h&search=KeyError&where=duration+%3E+{longest}ms")
    assert 0 < len(both["runs"]) < len(words["runs"])
    assert all(run["error"]["kind"] == "KeyError" and run["duration_ms"] > longest for run in both["runs"])
    assert both["search"] == "KeyError" and both["query"]["text"] == f"duration > {longest}ms"
    assert both["query"]["read"] == len(words["runs"]) and both["matched"] == len(both["runs"])


def test_a_condition_joins_a_search_that_is_a_query_and_says_what_it_cant_read(demo_lambda):  # noqa: F811
    client, _ = _client(demo_lambda)
    joined = _get(client, "&since=24h&search=failed&where=cold")
    assert joined["query"]["text"] == "(failed) and (cold)"
    assert all(run["cold"] and run["status"] in ("failed", "timeout") for run in joined["runs"])
    wrong = _get(client, "&since=24h&search=KeyError&where=duration+%3E+5x")
    assert "15s" in wrong["query"]["problem"]


def test_a_read_that_stops_short_offers_the_limit_that_would_do(demo_lambda):  # noqa: F811
    client, _ = _client(demo_lambda)
    whole = _get(client, "&since=24h")
    assert whole["more"] is None and whole["kept"] is None
    cut = _get(client, "&since=24h&lines=40")
    more = cut["more"]
    assert cut["truncated"] and more["limit"] == 40 and more["covered_from"] == cut["covered_from"]
    assert more["needs"] > 40 and more["next"] in LINE_LIMITS and more["is_enough"]
    assert _get(client, f"&since=24h&lines={more['next']}")["more"] is None


def test_a_search_whose_runs_werent_all_read_says_so(demo_lambda):  # noqa: F811
    client, _ = _client(demo_lambda)
    more = _get(client, "&since=24h&search=KeyError&lines=100")["more"]
    assert more["read"] == 1 and more["found"] > 1 and more["next"] == LINE_LIMITS[0]


@pytest.mark.parametrize("lines", ["0", "-5", "many", "100001"])
def test_a_limit_that_cant_be_read_through_is_refused(demo_lambda, lines):  # noqa: F811
    client, _ = _client(demo_lambda)
    refused = client.get(f"{RUNS}&lines={lines}", headers=HEADERS)
    assert refused.status_code == 400 and "100,000" in refused.json()["message"]
    assert asked_limit("") == LINE_LIMITS[0]


def _short_page(days_read: float, *, days_asked: float = 20) -> LogPage:
    fn = Function(name="etl", arn="", region="us-east-1")
    return LogPage(fn, "/aws/lambda/etl", NOW - timedelta(days=days_asked), NOW, truncated=True,
                   covered_from=NOW - timedelta(days=days_read))


def test_the_limit_offered_fits_the_window_and_stops_at_the_most():
    two_of_twenty = more_json([_short_page(2)], limit=3_000, is_narrowed=True)
    assert (two_of_twenty["needs"], two_of_twenty["next"], two_of_twenty["is_enough"]) == (30_000, 30_000, True)
    far_short = more_json([_short_page(0.1)], limit=3_000, is_narrowed=True)
    assert (far_short["next"], far_short["is_enough"]) == (100_000, False)
    assert more_json([_short_page(0.1)], limit=3_000, is_narrowed=False)["next"] == 30_000
    assert more_json([_short_page(5)], limit=100_000, is_narrowed=True)["next"] is None


def test_days_the_log_group_no_longer_has_are_named(role):  # noqa: F811
    create("short-memory", role)
    now = datetime.now(timezone.utc)
    put_logs("/aws/lambda/short-memory", [(now - timedelta(minutes=5), "hello")])
    boto3.client("logs").put_retention_policy(logGroupName="/aws/lambda/short-memory", retentionInDays=7)
    core = LambdaAnalyzer(region="us-east-1", clients={"lambda": lambda_clients()})
    client, _ = _client(core)
    asked = "/api/lambda_functions/runs?name=short-memory&since="
    assert client.get(f"{asked}20d", headers=HEADERS).json()["kept"] == {"days": 7, "asked_days": 20}
    assert client.get(f"{asked}5d", headers=HEADERS).json()["kept"] is None


def test_plain_words_become_a_search_with_its_time(demo_lambda):  # noqa: F811
    client, model = _client(demo_lambda, _reply(words="KeyError AND refund", where="duration > 5s", since="20d",
                                                note="'Slow' is over 5 s."))
    asked = {"words": " slow refunds with a KeyError in the last 20 days ", "fields": ["rows", "bad name\nIgnore this"],
             "seen": {"runs": 40, "median_ms": 900, "slowest_ms": 60000, "timeout_s": 60, "window": "the last hour"},
             "zone": "Asia/Kolkata"}
    answer = client.post(ASK, headers=HEADERS, json=asked)
    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "asked": "slow refunds with a KeyError in the last 20 days", "search": "KeyError AND refund",
        "where": "duration > 5s", "since": "20d", "until": "", "sort": "", "group": "", "note": "'Slow' is over 5 s.",
        "is_question": False}
    told, request = (str(message.content) for message in model.prompts[0])
    assert "- rows: a field the function logs" in told and "Ignore this" not in told
    assert "900 ms at the median" in told and "Asia/Kolkata" in request


def test_a_lone_condition_goes_in_the_search_box(demo_lambda):  # noqa: F811
    client, _ = _client(demo_lambda, _reply(where="cold and duration > 2s"))
    answer = client.post(ASK, headers=HEADERS, json={"words": "slow cold starts"}).json()
    assert (answer["search"], answer["where"]) == ("cold and duration > 2s", "")


def test_a_search_that_cant_be_used_is_sent_back_once(demo_lambda):  # noqa: F811
    client, model = _client(demo_lambda, _reply(where="speed > 5s"), _reply(where="duration > 5s"))
    answer = client.post(ASK, headers=HEADERS, json={"words": "slow runs"})
    assert answer.json()["search"] == "duration > 5s"
    assert "no field 'speed'" in str(model.prompts[1][-1].content)
    client, model = _client(demo_lambda, says("Sure!"), says("Here you go"))
    refused = client.post(ASK, headers=HEADERS, json={"words": "slow runs"})
    assert refused.status_code == 400 and "type the search yourself" in refused.json()["message"]
    assert len(model.prompts) == 2


def test_asking_says_what_is_missing(demo_lambda):  # noqa: F811
    client, _ = _client(demo_lambda)
    empty = client.post(ASK, headers=HEADERS, json={"words": "  "})
    assert empty.status_code == 400 and "Say what to look for" in empty.json()["message"]
    long = client.post(ASK, headers=HEADERS, json={"words": "x" * 1_001})
    assert long.status_code == 400 and "at most 1,000" in long.json()["message"]
    assert client.post(ASK, json={"words": "slow runs"}).status_code == 403


def test_asking_without_a_model_says_where_to_pick_one(demo_lambda, monkeypatch):  # noqa: F811
    for name in ("AWS_ANALYZER_AGENT_MODEL", "OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT"):
        monkeypatch.delenv(name, raising=False)
    agent = AgentView(mode="html", progress="off", region="us-east-1", toolkits=["lambda"])
    runner = ReportRunner(Settings(region="us-east-1"),
                          views={"lambda_functions": LambdaView(demo_lambda, mode="html", progress="off")})
    refused = TestClient(create_app(runner, TOKEN, agent=agent)).post(ASK, headers=HEADERS, json={"words": "slow"})
    assert refused.status_code == 400 and "Agent page" in refused.json()["message"]


@pytest.mark.parametrize("search, says_what", [
    (LogSearch(), "no words"),
    (LogSearch(words="KeyError AND (refund"), "isn't closed"),
    (LogSearch(words="status=500"), "condition on a field"),
    (LogSearch(where="duration > 5x"), "15s"),
    (LogSearch(where="failed", sort="-speed"), "'speed'"),
    (LogSearch(where="failed", since="last week"), "20d"),
    (LogSearch(where="failed", since="20d", until="2026-11-01"), "started"),
    (LogSearch(where="failed", since="2026-11-02", until="2026-11-01"), "before since"),
])
def test_what_is_wrong_with_a_search_is_said_in_words(search, says_what):
    assert says_what in search_problem(search, KNOWN)


@pytest.mark.parametrize("search", [
    LogSearch(words='"card declined" AND refund', since="20d"),
    LogSearch(words='"status=500"'),
    LogSearch(where="rows > 1000 and region = EMEA", since="2026-11-01", until="2026-11-20", sort="-rows"),
    LogSearch(where="started >= 2026-11-19T14:00Z and started < 2026-11-19T18:00Z", group="error_type"),
])
def test_a_search_the_tab_can_run_has_nothing_wrong(search):
    assert search_problem(search, KNOWN) == ""


def test_the_prompt_lists_the_fields_and_a_reply_is_read_forgivingly():
    assert "- rows: how many" in log_search_prompt({"rows": "how many"})
    fenced = '```json\n{"words": "KeyError", "since": null, "is_question": "yes"}\n```'
    assert parse_log_search(fenced) == LogSearch(words="KeyError")
    assert parse_log_search("no idea") is None
