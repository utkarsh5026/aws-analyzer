"""
An API Gateway API's page's other tabs as data (src/aws_analyzer/server/api_tabs.py and its route, over the pure
apigateway/analysis/failures.py, timing.py, routing.py and stages.py), on fake_apigateway's acme APIs in moto: why
calls failed and what to do, how long they take against the limit, every call the access log recorded, who may call
each route and what it reaches, the stages side by side with the commands that fix them, and how an API without an
access log, a missing API and an unknown tab come back.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fake_apigateway import cloudwatch, now_utc, seed
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.apigateway import APIGatewayAnalyzer, APIGatewayView
from aws_analyzer.apigateway.analysis import (
    call_slices, case_state, slice_minutes, stage_rows, throttle_command, window_words,
)
from aws_analyzer.apigateway.models import Api, Call, ErrorGroup, Stage
from aws_analyzer.lambda_functions import LambdaAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"
NOW = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def client():
    with mock_aws():
        ids = seed(now_utc())
        core = APIGatewayAnalyzer(region=REGION, clients={"cloudwatch": cloudwatch(ids)},
                                  lambda_core=LambdaAnalyzer(region=REGION))
        core.max_workers = 1
        view = APIGatewayView(core, mode="html", progress="off")
        runner = ReportRunner(Settings(region=REGION), views={"apigateway": view})
        yield TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _tab(client: TestClient, tab: str, api: str, **params: object) -> dict:
    answer = client.get(f"/api/apigateway/api-tabs/{tab}/{api}", params=params, headers={TOKEN_HEADER: TOKEN})
    assert answer.status_code == 200, answer.text
    return answer.json()


def test_errors_name_the_worst_cause_and_what_to_do(client):
    tab = _tab(client, "errors", "orders-api")
    assert tab["verdict"]["headline"] == ("57 calls failed in the last 24 hours, and 36 of them are POST /orders "
                                          "running out of time")
    assert tab["verdict"]["tone"] == "bad"
    assert (tab["calls"], tab["failed"], tab["server_errors"], tab["refused"]) == (297, 57, 37, 20)
    assert tab["server_words"] == "504 ×36 · 502 ×1"
    first = tab["cases"][0]
    assert first["title"] == "POST /orders runs out of time" and first["state"] == "still failing"
    assert first["function"] == "orders-etl" and len(first["times"]) == first["count"] == 36
    assert first["lambda_request"] and len(first["newest_calls"]) == 5
    assert any("SQS queue" in step for step in first["steps"])
    assert sum(each["calls"] for each in tab["slices"]) == tab["calls"]
    assert "No throttled calls" not in tab["passing"]


def test_errors_without_an_access_log_say_what_cloudwatch_counted(client):
    tab = _tab(client, "errors", "orders-api", stage="dev")
    assert tab["log"]["state"] == "none"
    assert tab["verdict"]["headline"] == "dev keeps no access log, so which calls failed isn't known"
    assert "update-stage" in tab["findings"][0]["message"]
    assert tab["cases"] == [] and tab["slices"] == []


def test_performance_shows_every_call_against_the_limit(client):
    tab = _tab(client, "performance", "orders-api")
    assert tab["verdict"]["headline"] == "36 calls ran into the 29s limit, all on POST /orders"
    assert tab["at_limit"] == 36 and len(tab["calls"]) == 297 and tab["median_ms"] == 231
    slowest = tab["routes"][0]
    assert slowest["route"] == "POST /orders" and slowest["tone"] == "bad" and slowest["function_timeout_s"] == 60
    assert [part["part"] for part in tab["split"]] == ["authorizer", "backend", "API Gateway"]
    assert tab["backend_share"] > 0.9
    messages = [finding["message"] for finding in tab["findings"]]
    assert any(message.startswith("POST /orders runs out of time") for message in messages)
    assert any("update-function-configuration" in message for message in messages)


def test_calls_come_newest_first_with_what_calls_each_route(client):
    tab = _tab(client, "calls", "orders-api")
    calls = tab["calls"]
    assert len(calls) == 297 and calls[0]["time"] >= calls[-1]["time"]
    assert calls[0]["function"] == "orders-etl" and calls[0]["at_limit"]
    assert tab["commands"]["GET /health"].startswith("curl -sS")


def test_routes_say_who_may_call_each_and_what_it_reaches(client):
    tab = _tab(client, "routes", "orders-api")
    cards = {card["line"]["key"]: card for card in tab["routes"]}
    assert set(cards) == {"POST /orders", "GET /orders", "GET /orders/{id}", "DELETE /orders/{id}", "GET /health"}
    assert cards["POST /orders"]["sentence"] == ("Callers signed in through Cognito acme-users can call it; API "
                                                 "Gateway runs the Lambda function orders-etl and waits 29s for it.")
    assert "--aws-sigv4" in cards["DELETE /orders/{id}"]["command"]
    guards = {guard["label"]: guard["routes"] for guard in tab["guards"]}
    assert guards["IAM"] == ["DELETE /orders/{id}"] and len(guards["Cognito acme-users"]) == 3
    assert tab["verdict"]["tone"] == "bad"


def test_stages_side_by_side_with_their_fixes(client):
    tab = _tab(client, "stages", "orders-api")
    assert tab["stages"] == ["prod", "dev"]
    assert tab["verdict"]["headline"] == "prod is set up; dev has 3 settings to change"
    rows = {row["setting"]: row for row in tab["rows"]}
    assert rows["Throttle"]["differs"] and rows["Throttle"]["values"][1]["tone"] == "warn"
    fixes = {fix["title"]: fix for fix in tab["fixes"]}
    throttle = fixes["Has no throttle of its own"]
    assert "as prod has" in throttle["why"] and "rateLimit,value=500" in throttle["command"]
    assert [log["stage"] for log in tab["logs"]] == ["prod"]
    assert all(field["logged"] for field in tab["logs"][0]["fields"])


def test_a_missing_api_and_an_unknown_tab_come_back_in_words(client):
    missing = client.get("/api/apigateway/api-tabs/errors/no-such-api", headers={TOKEN_HEADER: TOKEN})
    assert missing.status_code == 404
    unknown = client.get("/api/apigateway/api-tabs/charts/orders-api", headers={TOKEN_HEADER: TOKEN})
    assert unknown.status_code == 404 and "errors, performance" in unknown.json()["message"]


def test_the_window_is_cut_into_at_most_48_slices():
    assert slice_minutes(NOW - timedelta(hours=24), NOW) == 30
    assert slice_minutes(NOW - timedelta(days=7), NOW) == 360
    assert window_words(NOW - timedelta(hours=24), NOW) == "the last 24 hours"
    assert window_words(NOW - timedelta(days=7), NOW) == "the last 7 days"
    calls = [Call(NOW - timedelta(minutes=5), status=200), Call(NOW - timedelta(minutes=40), status=504)]
    slices = call_slices(calls, NOW - timedelta(hours=2), NOW)
    assert sum(each.calls for each in slices) == 2 and sum(each.failed for each in slices) == 1


def test_a_cause_stops_once_later_calls_succeed():
    failed = Call(NOW - timedelta(hours=2), route="GET /x", method="GET", status=429, error="Too Many Requests")
    group = ErrorGroup(429, "Too Many Requests", failed.route_key, 1, failed)
    later = [Call(NOW - timedelta(minutes=m), route="GET /x", method="GET", status=200) for m in (5, 10, 15)]
    assert case_state([failed, *later], group) == "stopped"
    assert case_state([failed, *later[:2]], group) == "still failing"


def test_a_stage_without_a_throttle_gets_a_starting_one():
    api = Api("abc", "toy", "HTTP", region=REGION, stages=[Stage("live"), Stage("test", throttle_rate=5,
                                                                                    throttle_burst=10)])
    rows = {row.setting: row for row in stage_rows(api)}
    assert "Deploys by itself" in rows and rows["Throttle"].differs
    assert throttle_command(api, api.stages[0], 5, 10).endswith("ThrottlingRateLimit=5,ThrottlingBurstLimit=10")


def test_nim_answers_on_the_errors_tab_and_the_apis_page(client):
    tab = _tab(client, "errors", "orders-api")
    assert [answer["question"] for answer in tab["answers"]] == ["Why is it failing?", "Is it serious?"]
    page = client.get("/api/apigateway/apis/orders-api", headers={TOKEN_HEADER: TOKEN}).json()
    assert page["answers"][:2] == tab["answers"]
    assert "Where do calls stop?" in [answer["question"] for answer in page["answers"][2:]]
    assert _tab(client, "errors", "legacy-v1")["answers"] == []
