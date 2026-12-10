"""
An API Gateway API's page as data (src/aws_analyzer/server/api_pages.py and its route, over the pure
apigateway/analysis/overview.py), on fake_apigateway's acme APIs in moto: the verdict for a failing, a healthy, an open
and an idle API, the strip's numbers, the routes and the backends they call, why calls failed, what passed, the cost,
and how a missing API and bad input come back.
"""

from __future__ import annotations

import pytest
from fake_apigateway import cloudwatch, now_utc, seed
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.apigateway import APIGATEWAY_PRICES, APIGatewayAnalyzer, APIGatewayView, ApiNumbers, api_overview
from aws_analyzer.apigateway.analysis import failure_causes, route_lines, trend_words
from aws_analyzer.lambda_functions import LambdaAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


@pytest.fixture
def core():
    with mock_aws():
        ids = seed(now_utc())
        analyzer = APIGatewayAnalyzer(region=REGION, clients={"cloudwatch": cloudwatch(ids)},
                                      lambda_core=LambdaAnalyzer(region=REGION))
        analyzer.max_workers = 1
        yield analyzer


@pytest.fixture
def client(core):
    view = APIGatewayView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"apigateway": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, api: str, **params: object):
    return client.get(f"/api/apigateway/apis/{api}", params=params, headers={TOKEN_HEADER: TOKEN})


def _headlines(page: dict) -> list[str]:
    return ["".join(part["text"] for part in finding["headline"]) for finding in page["findings"]]


def test_a_failing_api_says_where_it_fails_and_what_to_open(client):
    answer = _get(client, "orders-api")
    assert answer.status_code == 200
    page = answer.json()
    assert page["api"]["name"] == "orders-api" and page["api"]["stage"] == "prod"
    assert set(page["api"]["stages"]) == {"dev", "prod"}
    verdict = page["verdict"]
    assert verdict["tone"] == "bad"
    assert verdict["headline"] == "Fails 2.9% of calls with a server error, mostly POST /orders timing out"
    assert "61,203 of 2,104,550 calls" in verdict["detail"]
    numbers = page["numbers"]
    assert numbers["requests"] == 2_104_550 and numbers["limit_ms"] == 29_000
    assert len(page["daily"]) == page["days"] == 7 and len(page["daily"][0]["day"]) == len("2026-12-04")


def test_one_timeout_reads_as_one_fix(client):
    headlines = _headlines(_get(client, "orders-api").json())
    assert "POST /orders runs out of time" in headlines
    assert not any("close to its time limit" in line for line in headlines)
    assert "POST /orders times out" not in headlines
    assert len(headlines) == len(set(headlines))


def test_the_map_ties_each_route_to_its_backend(client):
    page = _get(client, "orders-api").json()
    routes = {route["key"]: route for route in page["routes"]}
    assert routes["POST /orders"]["tone"] == "bad" and routes["POST /orders"]["backend"] == "lambda:orders-etl"
    assert routes["POST /orders"]["why"] == "9.6% fail"
    assert page["routes_from"] == "CloudWatch, 7 days"
    backends = {backend["key"]: backend for backend in page["backends"]}
    assert backends["lambda:orders-etl"]["tone"] == "bad"
    assert backends["lambda:orders-etl"]["problem"] == "runs up to 60 s, but orders-api gives up after 29s"
    assert backends["lambda:orders-read"]["routes"] == ["GET /orders", "GET /orders/{id}"]
    assert page["routes"][0]["key"] == "POST /orders"


def test_the_side_column_says_why_calls_failed_and_what_it_costs(client):
    page = _get(client, "orders-api").json()
    assert page["causes_from"] == "24h of its access log"
    first = page["causes"][0]
    assert (first["status"], first["route"], first["count"]) == (504, "POST /orders", 36)
    assert [part["label"] for part in page["cost"]] == ["Requests"]
    assert page["monthly"] == pytest.approx(sum(part["monthly"] for part in page["cost"]))
    assert "Keeps an access log" in page["passing"] and "No route open to anyone" in page["passing"]


def test_a_healthy_api_is_toned_fine_and_an_open_one_warns(client):
    healthy = _get(client, "search-api").json()
    assert healthy["verdict"]["tone"] == "ok"
    assert not any(finding["level"] == "warn" for finding in healthy["findings"])
    open_api = _get(client, "partner-api").json()
    assert open_api["verdict"]["tone"] == "warn"
    assert open_api["causes_from"] == "no access log" and open_api["causes"] == []
    assert any(route["is_open"] for route in open_api["routes"])


def test_an_idle_api_says_so_and_counts_nothing(client):
    page = _get(client, "legacy-v1").json()
    assert page["verdict"]["headline"] == "No calls in 7 days"
    assert page["verdict"]["tone"] == ""
    assert page["numbers"]["requests"] == 0 and page["monthly"] == 0


def test_a_websocket_api_counts_messages(client):
    page = _get(client, "chat-ws").json()
    assert page["numbers"]["unit"] == "messages"


def test_another_stage_and_fewer_days_are_read(client):
    page = _get(client, "orders-api", stage="dev", days=3).json()
    assert page["api"]["stage"] == "dev" and page["days"] == 3


def test_a_missing_api_and_bad_input_say_what_went_wrong(client):
    missing = _get(client, "order-api")
    assert missing.status_code == 404 and "orders-api" in missing.json()["message"]
    assert _get(client, "orders-api", days=0).status_code in (400, 422)
    assert client.get("/api/apigateway/apis/orders-api").status_code == 403


def test_the_overview_is_pure_over_what_was_read(core):
    report = core.report("orders-api")
    errors = core.errors(report.api.id, stage="prod", since="24h")
    overview = api_overview(report, errors, APIGATEWAY_PRICES)
    assert overview.verdict.tone == "bad"
    assert [line.key for line in route_lines(report.api, report.route_numbers)][0] == "POST /orders"
    assert failure_causes(errors.groups)[0].status == 504
    without_log = api_overview(report, None, APIGATEWAY_PRICES)
    assert without_log.causes == [] and without_log.causes_from == "not read"


def test_trend_words_say_a_jump_only_when_it_is_one():
    jumped = ApiNumbers(days=3, daily_requests=[1000, 1000, 1000], daily_5xx=[10, 10, 50])
    assert trend_words(jumped) == "Today 5.0%, up from 1.0% the days before."
    steady = ApiNumbers(days=3, daily_requests=[1000, 1000, 1000], daily_5xx=[10, 10, 12])
    assert trend_words(steady) == ""
    assert trend_words(ApiNumbers(days=1, daily_requests=[1000], daily_5xx=[50])) == ""
