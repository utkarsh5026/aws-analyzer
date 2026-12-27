"""
The pure side of an API's Why, Test, Check-up and What changed tabs (apigateway/analysis/: said, setup, gates, reasons,
checkup, changes, testing), and calling.py's ApiCaller, which may only send what reads.
"""

from __future__ import annotations

import socket
import threading
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace
from typing import Any

import pytest
from botocore.credentials import Credentials

from aws_analyzer.apigateway import calling
from aws_analyzer.apigateway.analysis import changes, said, testing
from aws_analyzer.apigateway.analysis.gates import stopped_at
from aws_analyzer.apigateway.analysis.setup import (
    match_route, may_run, parse_document, parse_export, parse_gateway_responses, permission_command,
)
from aws_analyzer.apigateway.analysis.testing import CantTest, TestAnswer, TestAsk, TestRequest
from aws_analyzer.apigateway.calling import BODY_MOST_BYTES, ApiCaller, send_over_https
from aws_analyzer.apigateway.models import Api, ApiNumbers, Authorizer, Call, Integration, Route, Stage
from aws_analyzer.apigateway.setup_models import ApiSetup, Deployment, DomainMapping

NOW = datetime(2026, 12, 26, 9, 0, tzinfo=timezone.utc)
ACCOUNT = "123456789012"


def an_api(*routes: Route, kind: str = "REST") -> Api:
    return Api("abcdef1234", "shop", kind, "us-east-1", stages=[Stage("prod", "d1"), Stage("dev", "d2")], routes=list(routes))


def a_route(key: str, **settings: Any) -> Route:
    method, _, path = key.partition(" ")
    return Route(method, path, **settings)


@pytest.mark.parametrize(("text", "kind"), [
    ('{"message":"Missing Authentication Token"}', said.MISSING_ROUTE), ('{"message":"Forbidden"}', said.FORBIDDEN),
    ("Request failed with status code 502", said.BAD_ANSWER), ('{"message":"Limit Exceeded"}', said.THROTTLED),
    ("504", said.TIMEOUT), ("The incoming token has expired", said.UNAUTHORIZED), ("just some words", said.NOTHING),
    ("User: x is not authorized to access this resource with an explicit deny", said.DENIED),
    ("Authorization header requires 'Credential' parameter. IncompleteSignatureException", said.SIGNATURE),
])
def test_the_kind_of_an_error(text: str, kind: str) -> None:
    assert said.read_error(text).kind == kind


def test_a_curl_command_is_read_without_its_secrets() -> None:
    text = "curl https://api.acme.io/v1/orders -H 'Authorization: Bearer abc.def' -H 'x-api-key: k-1' -d '{}' \n 403 Forbidden"
    found = said.read_error(text)
    assert (found.method, found.host, found.path, found.kind) == ("POST", "api.acme.io", "/v1/orders", said.FORBIDDEN)
    clean = said.without_secrets(text)
    assert "abc.def" not in clean and "k-1" not in clean


def test_a_port_or_an_id_is_not_a_status() -> None:
    assert said.read_error("GET http://localhost:5000/orders/404").status is None


def test_where_an_address_leads() -> None:
    api = an_api(a_route("GET /orders"))
    setup = ApiSetup(api, api.stages[0], domains=[DomainMapping("api.acme.io", "", "prod")])
    own = said.read_error("GET https://abcdef1234.execute-api.us-east-1.amazonaws.com/dev/orders 403")
    assert said.called_place(setup, own) == said.CalledPlace("dev", "/orders")
    twice = said.read_error("GET https://api.acme.io/prod/orders 403")
    assert said.called_place(setup, twice).repeats_stage


def test_the_most_precise_route_wins() -> None:
    routes = [a_route("ANY /{proxy+}"), a_route("GET /orders/{id}"), a_route("GET /orders/new")]
    assert match_route(routes, "GET", "/orders/new").path == "/orders/new"
    assert match_route(routes, "GET", "/orders/7").path == "/orders/{id}"
    assert match_route(routes, "POST", "/orders/7").path == "/{proxy+}"
    assert match_route(routes[1:], "POST", "/orders/7") is None


def _policy(arn: str, **changed: Any) -> dict[str, Any]:
    statement = {"Effect": "Allow", "Principal": {"Service": "apigateway.amazonaws.com"}, "Action": "lambda:InvokeFunction",
                 "Condition": {"ArnLike": {"AWS:SourceArn": arn}}}
    return {"Statement": [{**statement, **changed}]}


@pytest.mark.parametrize(("end", "allowed"), [
    ("*/*/*", True), ("*/GET/orders/*", True), ("prod/GET/orders/{id}", True), ("*/POST/orders/*", False),
    ("dev/GET/orders/*", False),
])
def test_who_a_functions_policy_lets_in(end: str, allowed: bool) -> None:
    api, route = an_api(), a_route("GET /orders/{id}")
    policy = _policy(f"arn:aws:execute-api:us-east-1:{ACCOUNT}:abcdef1234/{end}")
    assert may_run(policy, api, ACCOUNT, "prod", route) is allowed
    other = _policy(f"arn:aws:execute-api:us-east-1:{ACCOUNT}:abcdef1234/{end}", Principal={"Service": "s3.amazonaws.com"})
    assert not may_run(other, api, ACCOUNT, "prod", route) and not may_run(None, api, ACCOUNT, "prod", route)


def test_the_command_that_lets_a_route_in_would() -> None:
    api = an_api()
    route = a_route("GET /orders/{id}", integration=Integration("AWS_PROXY", function="orders-read"))
    command = permission_command(api, ACCOUNT, route)
    arn = command.split("--source-arn '")[1].split("'")[0]
    assert may_run(_policy(arn), api, ACCOUNT, "prod", route)


def test_an_export_is_read_as_routes() -> None:
    uri = f"arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:{ACCOUNT}:function:f/invocations"
    document = {"paths": {"/a": {
        "get": {"security": [{"users": ["read"]}, {"api_key": []}],
                "x-amazon-apigateway-integration": {"type": "aws_proxy", "uri": uri}},
        "x-amazon-apigateway-any-method": {"security": [{"sigv4": []}]}, "options": {}}},
        "components": {"securitySchemes": {
            "users": {"type": "apiKey", "name": "Authorization", "x-amazon-apigateway-authtype": "cognito_user_pools"},
            "api_key": {"type": "apiKey", "name": "x-api-key"},
            "sigv4": {"type": "apiKey", "x-amazon-apigateway-authtype": "awsSigv4"}}}}
    get, options, any_method = parse_export(document)
    assert (get.auth_type, get.scopes, get.api_key_required, get.integration.function) == (
        "COGNITO_USER_POOLS", ["read"], True, "f")
    assert options.auth_type == "NONE" and (any_method.method, any_method.auth_type) == ("ANY", "AWS_IAM")


def test_small_parsers() -> None:
    found = parse_gateway_responses([{"responseType": "DEFAULT_4XX", "responseParameters": {
        "gatewayresponse.header.Access-Control-Allow-Origin": "'*'"}}])
    assert found[0].allows_browsers
    assert parse_document('{\\"Version\\":\\"2012\\"}') == {"Version": "2012"} and parse_document("nope") is None


@pytest.mark.parametrize(("status", "extra", "gate"), [
    (200, {}, "answer"), (403, {"error": "Missing Authentication Token"}, "address"), (401, {}, "signin"),
    (403, {"firewall": "403"}, "firewall"), (429, {}, "limits"), (504, {"integration_ms": 29_000.0}, "backend"),
    (404, {"integration_ms": 12.0}, "answer"), (404, {}, "address"), (500, {"auth_error": "boom"}, "signin"),
])
def test_which_gate_a_call_stopped_at(status: int, extra: dict[str, Any], gate: str) -> None:
    assert stopped_at(Call(NOW, status=status, **extra)) == gate


def test_errors_began_only_when_they_stay() -> None:
    def days(errors: list[int]) -> list[changes.ErrorDay]:
        return changes.error_days(ApiNumbers(daily_requests=[1_000] * len(errors), daily_5xx=errors, days=len(errors)), NOW)

    assert changes.errors_began(days([1, 1, 1, 50, 60, 55])) == datetime(2026, 12, 24, tzinfo=timezone.utc)
    assert changes.errors_began(days([1, 50, 1, 1])) is None
    assert changes.errors_began(days([50, 50, 50])) is None


def test_the_change_before_errors_is_the_suspect_and_a_late_one_is_not() -> None:
    api = an_api()
    began = datetime(2026, 12, 24, tzinfo=timezone.utc)
    setup = ApiSetup(api, api.stages[0], deployments=[
        Deployment("d1", began + timedelta(hours=9), stages=["prod"]), Deployment("d0", began - timedelta(days=4)),
        Deployment("d2", began + timedelta(days=2))])
    marks = [event.is_suspect for event in changes.change_events(setup, began - timedelta(days=9), began)]
    assert marks == [False, True, False]


def test_a_call_is_built_for_this_api_only() -> None:
    guard = Authorizer("g", "users", "COGNITO_USER_POOLS", identity_source="method.request.header.X-Token")
    api = an_api()
    route = a_route("GET /orders/{id}", auth_type="COGNITO_USER_POOLS", authorizer=guard)
    request = testing.make_request(api, route, "prod", TestAsk({"id": "a/b ?"}, "?q=1&x=", "Bearer t"))
    assert request.url == "https://abcdef1234.execute-api.us-east-1.amazonaws.com/prod/orders/a%2Fb%20%3F?q=1&x="
    assert request.headers["x-token"] == "Bearer t" and "Bearer t" not in repr(request)


@pytest.mark.parametrize("ask", [TestAsk({"id": ".."}), TestAsk({"id": "1"}, token="a\r\nHost: evil"), TestAsk()])
def test_what_would_bend_an_address_is_refused(ask: TestAsk) -> None:
    route = a_route("GET /orders/{id}", auth_type="CUSTOM")
    with pytest.raises(CantTest):
        testing.make_request(an_api(), route, "prod", ask)


@pytest.mark.parametrize(("method", "url"), [
    ("POST", "https://abcdef1234.execute-api.us-east-1.amazonaws.com/prod"), ("GET", "https://evil.example.com/prod"),
    ("GET", "http://abcdef1234.execute-api.us-east-1.amazonaws.com/prod"),
    ("GET", "https://abcdef1234.execute-api.us-east-1.amazonaws.com.evil.com/prod"),
    ("GET", "https://x@evil.com:443/prod"),
])
def test_the_caller_refuses_any_other_call(method: str, url: str) -> None:
    sent: list[TestRequest] = []
    caller = ApiCaller(SimpleNamespace(api_transport=sent.append))
    with pytest.raises(CantTest):
        caller.send(TestRequest(method, url))
    assert sent == []


def test_a_guarded_route_that_answers_anyone_is_bad() -> None:
    route = a_route("GET /orders", auth_type="AWS_IAM")
    assert testing.safe_test_check(route, TestAnswer(200, 12.0), NOW).state == "bad"
    refused = TestAnswer(403, 12.0, body='{"message":"Missing Authentication Token"}')
    assert testing.safe_test_check(route, refused, NOW).state == "ok"


def test_the_backends_own_404_is_not_the_apis() -> None:
    route = a_route("GET /orders/{id}")
    verdict = testing.sent_verdict(route, TestAnswer(404, 40.0, body='{"error":"no such order"}'), TestAsk(), usual_ms=None,
                                   now=NOW)
    assert verdict.headline == "404: the API works, and the backend said no"


def test_a_token_that_is_not_a_jwt() -> None:
    assert testing.read_token("opaque") is None and testing.read_token("a.b.c") is None


class _Answers(BaseHTTPRequestHandler):
    """
    A backend on this machine: /big answers more than a test call reads, /moved a redirect, anything else what it got.
    """

    def do_GET(self) -> None:
        body = b"x" * (BODY_MOST_BYTES + 10) if self.path == "/big" else f"{self.path} {self.headers['x-api-key']}".encode()
        self.send_response(302 if self.path == "/moved" else 200)
        self.send_header("Location", "/elsewhere")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args: object) -> None:
        """
        Says nothing in the tests' output.
        """


@pytest.fixture
def backend(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """
    Sends every test call to a server on this machine, over plain HTTP, in place of the API's own address.
    """
    server = HTTPServer(("127.0.0.1", 0), _Answers)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(calling, "HTTPSConnection",
                        lambda _host, timeout, **_settings: HTTPConnection("127.0.0.1", server.server_port, timeout=timeout))
    yield
    server.shutdown()
    server.server_close()


HOST = "https://abcdef1234.execute-api.us-east-1.amazonaws.com"


def test_a_call_sends_its_query_and_headers_and_reads_the_answer(backend: None) -> None:
    answer = send_over_https(TestRequest("GET", f"{HOST}/prod/orders?limit=2", {"x-api-key": "k"}))
    assert (answer.status, answer.body, answer.error) == (200, "/prod/orders?limit=2 k", "")
    assert answer.size == len(answer.body) and answer.took_ms > 0


def test_a_long_answer_is_cut_and_its_size_kept_and_a_redirect_isnt_followed(backend: None) -> None:
    long = send_over_https(TestRequest("GET", f"{HOST}/big", {}))
    assert (len(long.body), long.size) == (BODY_MOST_BYTES, BODY_MOST_BYTES + 10)
    assert send_over_https(TestRequest("GET", f"{HOST}/moved", {})).status == 302


@pytest.mark.parametrize(("problem", "words"), [
    (socket.gaierror(), "couldn't be found from here"), (TimeoutError(), "Nothing came back in 35 seconds"),
    (ConnectionResetError(), "The connection failed: ConnectionResetError"),
])
def test_a_call_that_never_arrives_says_why(problem: OSError, words: str, monkeypatch: pytest.MonkeyPatch) -> None:
    closed = []

    def fail(*_args: object, **_settings: object) -> None:
        raise problem

    monkeypatch.setattr(calling, "HTTPSConnection",
                        lambda *_args, **_settings: SimpleNamespace(request=fail, close=lambda: closed.append(True)))
    answer = send_over_https(TestRequest("GET", f"{HOST}/prod/orders", {}))
    assert answer.status is None and words in answer.error and closed == [True]


def _core_with(credentials: Credentials | None, sent: list[TestRequest]) -> SimpleNamespace:
    return SimpleNamespace(region="us-east-1", session=SimpleNamespace(get_credentials=lambda: credentials),
                           api_transport=lambda request: sent.append(request) or TestAnswer(200, 1.0))


def test_a_call_that_needs_a_signature_is_signed_here_and_others_arent() -> None:
    sent: list[TestRequest] = []
    caller = ApiCaller(_core_with(Credentials("AKIDEXAMPLE", "secret", "session"), sent))
    caller.send(TestRequest("GET", f"{HOST}/prod/orders", {"accept": "*/*"}, is_signed=True))
    caller.send(TestRequest("GET", f"{HOST}/prod/orders", {}))
    signed, plain = sent
    assert "/us-east-1/execute-api/aws4_request" in signed.headers["authorization"]
    assert signed.headers["x-amz-security-token"] == "session" and signed.headers["accept"] == "*/*"
    assert "secret" not in str(signed.headers) and plain.headers == {}


def test_without_credentials_nothing_is_sent() -> None:
    sent: list[TestRequest] = []
    with pytest.raises(CantTest, match="no AWS credentials here"):
        ApiCaller(_core_with(None, sent)).send(TestRequest("GET", f"{HOST}/prod/orders", {}, is_signed=True))
    assert sent == []
