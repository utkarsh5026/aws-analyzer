"""
API Gateway's API list as data (src/aws_analyzer/server/apigw_list.py and its route, over the pure
apigateway/analysis/listing.py), on fake_apigateway's acme APIs in moto: the two steps, each answering the whole
list, what the first step already knows from the routes and stages, the numbers, statuses and cost notes the second
adds, the problems-first order, how long a read is kept, and how a bad step comes back.
"""

from __future__ import annotations

import pytest
from fake_apigateway import cloudwatch, now_utc, seed
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.apigateway import APIGATEWAY_PRICES, APIGatewayAnalyzer, APIGatewayView, ApiNumbers
from aws_analyzer.apigateway.analysis import api_status, auth_words, cost_note, problem_rank, trend_days
from aws_analyzer.apigateway.models import Api, Route, Stage
from aws_analyzer.server.apigw_list import ApiLister
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


@pytest.fixture
def core():
    with mock_aws():
        ids = seed(now_utc())
        analyzer = APIGatewayAnalyzer(region=REGION, clients={"cloudwatch": cloudwatch(ids)})
        analyzer.max_workers = 1
        yield analyzer


@pytest.fixture
def client(core):
    view = APIGatewayView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"apigateway": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _list(client: TestClient, **params: object):
    return client.get("/api/apigateway/apis", params=params, headers={TOKEN_HEADER: TOKEN})


def _by_name(listing: dict) -> dict[str, dict]:
    return {each["name"]: each for each in listing["apis"]}


def test_the_first_step_lists_every_api_with_its_stages_and_who_may_call_it(client):
    answer = _list(client)
    assert answer.status_code == 200
    listing = answer.json()
    assert listing["region"] == REGION and listing["steps"] == ["list"] and listing["days"] == 7
    apis = _by_name(listing)
    assert set(apis) == {"orders-api", "partner-api", "reports-api", "search-api", "chat-ws", "legacy-v1"}
    orders = apis["orders-api"]
    assert orders["kind_label"] == "REST" and orders["stages"] == ["prod", "dev"]
    assert orders["auth"] == "Cognito, IAM" and orders["limit_ms"] == 29000
    assert orders["requests"] is None and orders["trend"] == []
    partner = apis["partner-api"]
    assert partner["status"] == "Open to anyone" and partner["tone"] == "bad"
    assert partner["auth"] == "none on 2 routes" and partner["open_routes"] == 2
    assert partner["limit_ms"] == 30000
    assert apis["chat-ws"]["kind_label"] == "WebSocket" and not apis["chat-ws"]["has_access_log"]
    assert listing["metrics_read"] == 0 and listing["read_cost"] == 0


def test_the_numbers_step_adds_calls_errors_times_and_cost(client):
    _list(client)
    listing = _list(client, step="numbers").json()
    assert listing["steps"] == ["list", "numbers"]
    apis = _by_name(listing)
    orders = apis["orders-api"]
    assert orders["status"] == "Failing" and orders["why"] == "5xx on 2.9% of calls"
    assert orders["requests"] == 2_104_550 and orders["errors_5xx"] == 61_203
    assert orders["p95_ms"] == pytest.approx(24_400)
    assert orders["cost_note"] == "most of the bill"
    assert orders["headline"] == "orders-api returns 5xx on 2.9% of calls"
    assert len(orders["trend"]) == 7 and all(len(day) == 2 for day in orders["trend"])
    assert apis["reports-api"]["cost_note"] == "$14.60 of it cache"
    assert apis["legacy-v1"]["status"] == "Not used" and apis["legacy-v1"]["rate_5xx"] is None
    assert apis["chat-ws"]["status"] == "Untraced" and apis["chat-ws"]["why"] == "no access log on prod"
    assert apis["search-api"]["status"] == "Healthy"
    assert listing["metrics_read"] > 0
    assert listing["read_cost"] == pytest.approx(listing["metrics_read"] * APIGATEWAY_PRICES["metric_read"])


def test_the_failing_and_open_apis_rank_first(client):
    apis = _list(client, step="numbers").json()["apis"]
    ranked = sorted(apis, key=lambda each: each["rank"], reverse=True)
    assert [each["name"] for each in ranked[:2]] == ["orders-api", "partner-api"]


def test_a_read_is_kept_until_refresh(core):
    lister = ApiLister()
    first = lister.read(core)
    again = lister.read(core)
    assert again.from_memory and not first.from_memory
    assert [each.name for each in again.apis] == [each.name for each in first.apis]
    assert not lister.read(core, refresh=True).from_memory


def test_asking_for_the_numbers_first_lists_the_apis_first(core):
    listing = ApiLister().read(core, step="numbers")
    assert listing.steps == ["list", "numbers"] and len(listing.apis) == 6


def test_a_step_it_doesnt_know_is_a_bad_request(client):
    assert _list(client, step="extras").status_code == 400


def test_the_list_needs_the_token(client):
    assert client.get("/api/apigateway/apis").status_code in {401, 403}


def _route(auth: str = "AWS_IAM", path: str = "/orders") -> Route:
    return Route(method="GET", path=path, auth_type=auth)


def _numbers(**counts: object) -> ApiNumbers:
    return ApiNumbers(days=7, **counts)


def test_the_status_rules_on_their_own():
    quiet = Api(id="a1", name="quiet", kind="REST", stages=[Stage("prod", access_log_group="/logs")],
                routes=[_route()])
    assert api_status(quiet, None).label == "Reading"
    assert api_status(quiet, _numbers(requests=100)).label == "Healthy"
    assert api_status(quiet, _numbers(requests=0)).label == "Not used"
    assert api_status(quiet, _numbers(requests=1000, errors_5xx=50)).label == "Failing"
    assert api_status(quiet, _numbers(requests=1000, errors_4xx=200)).label == "Refuses callers"
    near = api_status(quiet, _numbers(requests=1000, p95_ms=25_000))
    assert near.label == "Near time limit" and near.why == "slowest 5% take 25s"
    assert api_status(quiet, None, read_error="its routes couldn't be read (AccessDenied)").tone == "bad"
    untraced = Api(id="a2", name="untraced", kind="HTTP", stages=[Stage("$default")], routes=[_route("JWT")])
    assert api_status(untraced, _numbers(requests=10)).label == "Untraced"
    opened = Api(id="a3", name="open", kind="HTTP", routes=[_route("NONE")])
    assert api_status(opened, None).label == "Open to anyone"


def test_who_may_call_an_api_in_words():
    assert auth_words(Api(id="a", name="a", kind="REST")) == ""
    assert auth_words(Api(id="a", name="a", kind="REST", routes=[_route("NONE"), _route()])) == "none on 1 route"
    assert auth_words(Api(id="a", name="a", kind="REST", routes=[_route()])) == "IAM"
    socket = Api(id="w", name="w", kind="WEBSOCKET", routes=[_route("AWS_IAM", "$connect"), _route("NONE", "send")])
    assert auth_words(socket) == "IAM"


def test_the_cost_note_and_trend_on_their_own():
    api = Api(id="a", name="a", kind="REST", stages=[Stage("prod")])
    busy = _numbers(requests=7_000_000, daily_requests=[1_000_000] * 7, daily_5xx=[10] * 7)
    assert cost_note(api, busy, APIGATEWAY_PRICES, total=150.0) == "most of the bill"
    assert cost_note(api, busy, APIGATEWAY_PRICES, total=1000.0) == ""
    assert cost_note(api, None, APIGATEWAY_PRICES, total=0.0) == ""
    assert trend_days(busy)[0] == (1_000_000, 10)
    assert trend_days(None) == []
    failing = api_status(api, _numbers(requests=1000, errors_5xx=50))
    healthy = api_status(api, _numbers(requests=1000))
    assert problem_rank(failing, 1, None) > problem_rank(healthy, 0, None)
