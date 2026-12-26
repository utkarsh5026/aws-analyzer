"""
The server's data for an API's Why, Test, Check-up and What changed tabs (server/api_checks.py), over acme's API Gateway
from fake_apigateway.py with fake_apigateway_setup.py's story on it, asked through the app as the page does.
"""

from __future__ import annotations

import base64
import json
import time
from collections.abc import Iterator
from datetime import datetime, timezone
from typing import Any

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.apigateway import APIGatewayAnalyzer, APIGatewayView
from aws_analyzer.lambda_functions import LambdaAnalyzer
from aws_analyzer.server.app import create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from fake_apigateway import REGION, cloudwatch, seed
from fake_apigateway_setup import tell_story

TOKEN = "test-token"
HEADERS = {"X-AWS-Analyzer-Token": TOKEN}
ORDERS = "orders-api"


@pytest.fixture
def core() -> Iterator[APIGatewayAnalyzer]:
    """
    An analyzer on acme's APIs, with the story in it.
    """
    with mock_aws():
        now = datetime.now(timezone.utc).replace(microsecond=0)
        ids = seed(now)
        made = APIGatewayAnalyzer(region=REGION, clients={"cloudwatch": cloudwatch(ids)},
                                  lambda_core=LambdaAnalyzer(region=REGION))
        tell_story(made, now)
        yield made


@pytest.fixture
def client(core: APIGatewayAnalyzer) -> TestClient:
    view = APIGatewayView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"apigateway": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def read(client: TestClient, tab: str, api: str = ORDERS, **params: Any) -> dict[str, Any]:
    answer = client.get(f"/api/apigateway/api-checks/{tab}/{api}", params=params, headers=HEADERS)
    assert answer.status_code == 200, answer.text
    return answer.json()


def post(client: TestClient, tab: str, api: str = ORDERS, *, status: int = 200, **body: Any) -> dict[str, Any]:
    answer = client.post(f"/api/apigateway/api-checks/{tab}/{api}", json=body, headers=HEADERS)
    assert answer.status_code == status, answer.text
    return answer.json()


def a_token(ends_in: float) -> str:
    """
    A JSON web token that ends in some seconds (in the past when negative).
    """
    claims = json.dumps({"iss": "https://auth.acme.io", "exp": time.time() + ends_in}).encode()
    return f"eyJhbGciOiJub25lIn0.{base64.urlsafe_b64encode(claims).decode().rstrip('=')}.sig"


def test_why_opens_on_where_calls_stop(client: TestClient) -> None:
    page = read(client, "why")
    stopped = {step["key"]: step["stopped"] for step in page["gates"]}
    assert stopped == {"address": 0, "firewall": 0, "signin": 14, "limits": 6, "backend": 37, "answer": 0}
    assert page["gates_say"] == "57 of 297 calls didn't get through. Most stopped at the backend gate."
    assert page["answer"] is None and len(page["kinds"]) == 13


def test_a_route_that_was_never_deployed_is_not_about_a_token(client: TestClient) -> None:
    page = post(client, "why", text='GET /prod/orders/A-1/items\nHTTP/1.1 403\n{"message":"Missing Authentication Token"}')
    answer = page["answer"]
    assert answer["verdict"]["headline"] == "It isn't about a token: GET /orders/{id}/items isn't on prod yet"
    assert answer["reasons"][0]["state"] == "it"
    assert "create-deployment" in answer["reasons"][0]["command"]
    assert [step["state"] for step in answer["gates"]][:2] == ["bad", "skip"]


def test_a_request_id_finds_its_call(client: TestClient, core: APIGatewayAnalyzer) -> None:
    failed = next(call for call in core.calls(ORDERS).calls if call.status == 502)
    page = post(client, "why", text=failed.request_id)
    assert page["call"]["status"] == 502 and page["answer"]["route"] == "POST /orders"
    assert page["answer"]["verdict"]["headline"] == "API Gateway couldn't use what orders-etl sent back"
    fine = next(call for call in core.calls(ORDERS).calls if call.status == 200)
    assert post(client, "why", text=fine.request_id)["answer"]["verdict"]["tone"] == "ok"


def test_cors_names_the_error_it_hides(client: TestClient) -> None:
    text = ("Access to fetch at 'https://api.acme.io/orders' from origin 'https://shop.acme.dev' has been blocked by CORS "
            "policy: No 'Access-Control-Allow-Origin' header is present")
    answer = post(client, "why", text=text, route="POST /orders")["answer"]
    assert answer["verdict"]["headline"] == "CORS is hiding the real error: a 504"
    assert "put-gateway-response" in answer["reasons"][0]["command"]


def test_a_paste_with_no_error_says_what_to_paste(client: TestClient) -> None:
    answer = post(client, "why", text="hello there")["answer"]
    assert answer["kind"] == "" and answer["verdict"]["headline"] == "I can't find an error in that"


def test_the_address_of_another_api_says_which(client: TestClient, core: APIGatewayAnalyzer) -> None:
    other = core.resolve("search-api").id
    said = f"GET https://{other}.execute-api.{REGION}.amazonaws.com/search 401"
    assert post(client, "why", text=said)["answer"]["verdict"]["headline"] == "This call went to another API: search-api"


def test_test_says_what_each_route_needs_and_what_is_never_sent(client: TestClient) -> None:
    routes = {route["key"]: route for route in read(client, "test")["routes"]}
    assert routes["GET /orders"]["sends"] and routes["GET /orders"]["needs_token"]
    assert routes["GET /orders/{id}"]["params"] == ["id"]
    blocked = routes["POST /orders"]
    assert not blocked["sends"] and "never sent" in blocked["cant"] and "curl" in blocked["command"]
    items = routes["GET /orders/{id}/items"]
    assert items["verdict"]["headline"] == "Not sent. It would fail"


def test_sending_a_get_and_what_it_leaves_in_the_logs(client: TestClient) -> None:
    sent = post(client, "test", route="GET /orders", token="demo", origin="https://shop.acme.dev", times=3)
    assert sent["status"] == 200 and sent["verdict"]["tone"] == "ok" and sent["is_readable"]
    assert len(sent["times"]) == 3 and "cold start" in sent["times_say"]
    left = read(client, "trace", request=sent["request_id"])
    assert left["call"]["status"] == 200 and left["run"]["function"] == "orders-read" and left["run"]["lines"]


def test_no_token_and_an_old_token(client: TestClient) -> None:
    locked = post(client, "test", route="GET /orders")
    assert locked["status"] == 401 and locked["verdict"]["tone"] == "ok" and locked["kind"] == "unauthorized"
    old = post(client, "test", route="GET /orders", token=a_token(-7_200))
    assert old["verdict"]["headline"] == "401: this token expired 2h 00m ago"


def test_a_token_is_in_no_answer(client: TestClient) -> None:
    secret = a_token(3_600)
    assert secret not in json.dumps(post(client, "test", route="GET /orders", token=secret))


@pytest.mark.parametrize("route", ["POST /orders", "DELETE /orders/{id}"])
def test_what_can_change_data_is_never_sent(client: TestClient, core: APIGatewayAnalyzer, route: str) -> None:
    refused = post(client, "test", route=route, params={"id": "1"}, status=400)
    assert "never sent" in refused["message"] and core.api_transport.sent == []


def test_a_missing_value_is_asked_for(client: TestClient, core: APIGatewayAnalyzer) -> None:
    assert "Fill in id" in post(client, "test", route="GET /orders/{id}", token="x", status=400)["message"]
    assert core.api_transport.sent == []


def test_checkup_finds_what_will_fail(client: TestClient, core: APIGatewayAnalyzer) -> None:
    page = read(client, "checkup")
    assert page["verdict"]["headline"] == "3 things will fail for callers, on 2 routes"
    first = page["routes"][0]
    states = {check["column"]: check["state"] for check in first["checks"]}
    assert first["route"] == "GET /orders/{id}/items" and states["stage"] == states["backend"] == "bad"
    allowed = next(check for check in first["checks"] if check["column"] == "backend")
    assert allowed["command"].startswith("aws lambda add-permission --function-name orders-items")
    assert not any(route["method"] == "OPTIONS" for route in page["routes"]) and core.api_transport.sent == []


def test_safe_tests_call_only_what_reads(client: TestClient, core: APIGatewayAnalyzer) -> None:
    tests = {each["route"]: each["check"] for each in post(client, "checkup")["tests"]}
    assert {request.method for request in core.api_transport.sent} == {"GET"}
    assert tests["GET /orders"]["state"] == "ok" and tests["GET /orders"]["words"].startswith("401")
    assert tests["GET /health"]["state"] == "ok" and tests["GET /orders/{id}/items"]["state"] == "bad"


def test_changes_ties_errors_to_what_changed(client: TestClient) -> None:
    page = read(client, "changes", other="dev")
    assert [change["kind"] for change in page["waiting"]] == ["added", "changed"]
    assert [change["route"] for change in page["differs"]] == ["GET /orders/{id}/items", "POST /orders"]
    assert page["began"] is not None and page["verdict"]["tone"] == "bad"
    assert "create-deployment" in page["deploy"]


def test_a_refresh_sees_an_edit(client: TestClient, core: APIGatewayAnalyzer) -> None:
    assert len(read(client, "changes")["waiting"]) == 2
    ag = boto3.client("apigateway", region_name=REGION)
    api = core.resolve(ORDERS).id
    root = next(item["id"] for item in ag.get_resources(restApiId=api)["items"] if item["path"] == "/")
    extra = ag.create_resource(restApiId=api, parentId=root, pathPart="new")["id"]
    ag.put_method(restApiId=api, resourceId=extra, httpMethod="GET", authorizationType="NONE")
    assert len(read(client, "changes", refresh=True)["waiting"]) == 3


def test_what_cannot_be_read_is_said_and_the_rest_stands(client: TestClient, core: APIGatewayAnalyzer) -> None:
    def refuse(**_params: Any) -> dict[str, Any]:
        raise boto3.client("apigateway", region_name=REGION).exceptions.ClientError(
            {"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "GetExport")

    core.client.get_export = refuse
    page = read(client, "checkup")
    assert page["errors"]["deployed routes"] == "AccessDeniedException"
    assert page["routes"][0]["checks"][0]["words"] == "can't tell"


def test_a_websocket_api_is_checked_and_never_called(client: TestClient) -> None:
    routes = read(client, "test", "chat-ws")["routes"]
    assert not any(route["sends"] for route in routes) and "wscat" in routes[0]["command"]
    assert read(client, "checkup", "chat-ws")["can_test"] == []


def test_an_api_that_is_not_there(client: TestClient) -> None:
    answer = client.get("/api/apigateway/api-checks/why/nope", headers=HEADERS)
    assert answer.status_code == 404
    assert client.get(f"/api/apigateway/api-checks/why/{ORDERS}").status_code in (401, 403)
