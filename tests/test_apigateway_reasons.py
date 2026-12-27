"""
Why a call to an API failed (apigateway/analysis/reasons.py and why.py), pure: each error a caller can paste, held
against an API set up so that one reason is the right one, and what the page then says. Every case goes from the pasted
words to the verdict, as the Why it failed tab does.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from aws_analyzer.apigateway.analysis import said as kinds
from aws_analyzer.apigateway.analysis.reasons import BUILDERS, IT, LIKELY, NO, UNKNOWN, Reason, busiest_second
from aws_analyzer.apigateway.analysis.said import read_error
from aws_analyzer.apigateway.analysis.why import ERROR_KINDS, WhyAnswer, answered_fine, why_answer, why_facts
from aws_analyzer.apigateway.models import Api, ApiReport, Authorizer, Call, Integration, Route, Stage
from aws_analyzer.apigateway.setup_models import (
    ApiSetup, BackendFunction, Cors, DomainMapping, GatewayResponse, UsagePlan,
)

NOW = datetime(2026, 12, 26, 9, 0, tzinfo=timezone.utc)
ACCOUNT = "123456789012"
API_ID = "abcdef1234"
ADDRESS = f"https://{API_ID}.execute-api.us-east-1.amazonaws.com/prod"
FUNCTION = "orders-etl"
WAF_FORMAT = '{"requestId":"$context.requestId","waf":"$context.waf.status"}'


def a_route(key: str = "GET /orders", **settings: Any) -> Route:
    method, _, path = key.partition(" ")
    return Route(method, path, **settings)


def lambda_route(key: str = "GET /orders", *, qualifier: str = "", **settings: Any) -> Route:
    """
    A route a Lambda function answers.
    """
    named = f"{FUNCTION}:{qualifier}" if qualifier else FUNCTION
    uri = (f"arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:{ACCOUNT}:function:"
           f"{named}/invocations")
    integration = Integration("AWS_PROXY", uri=uri, function=FUNCTION, **settings.pop("integration", {}))
    return a_route(key, integration=integration, **settings)


def an_api(*routes: Route, stage: dict[str, Any] | None = None, **settings: Any) -> Api:
    stages = [Stage("prod", "d1", **(stage or {})), Stage("dev", "d2")]
    return Api(API_ID, "shop", settings.pop("kind", "REST"), "us-east-1", stages=stages,
               routes=list(routes) or [a_route()], **settings)


def a_call(status: int, key: str = "GET /orders", **settings: Any) -> Call:
    method, _, path = key.partition(" ")
    return Call(settings.pop("time", NOW), method=method, path=path, route=key, status=status, **settings)


def why(text: str, api: Api, calls: list[Call] | None = None, **setup: Any) -> WhyAnswer:
    """
    What the page answers about pasted words, on an API whose stage prod serves every route it has unless `setup` says
    otherwise.
    """
    stage = api.stages[0]
    settings = {"deployed": api.routes, "account": ACCOUNT, **setup}
    facts = why_facts(ApiReport(api, stage, 7), ApiSetup(api, stage, **settings), read_error(text), calls or [])
    return why_answer(facts)


def paste(status: int, message: str = "", path: str = "/orders", method: str = "GET") -> str:
    """
    A call to the API's own address and the answer it got.
    """
    return f'{method} {ADDRESS}{path}\nHTTP/1.1 {status}\n{{"message":"{message}"}}'


def reason(answer: WhyAnswer, words: str) -> Reason:
    """
    The one reason whose title has these words.
    """
    [found] = [each for each in answer.reasons if words in each.title]
    return found


def a_policy(end: str) -> dict[str, Any]:
    """
    A function's policy that lets this API run it for the routes `end` matches.
    """
    return {"Statement": [{"Effect": "Allow", "Principal": {"Service": "apigateway.amazonaws.com"},
                           "Action": "lambda:InvokeFunction",
                           "Condition": {"ArnLike": {"AWS:SourceArn":
                                                     f"arn:aws:execute-api:us-east-1:{ACCOUNT}:{API_ID}/{end}"}}}]}


def a_function(**settings: Any) -> dict[str, BackendFunction]:
    return {FUNCTION: BackendFunction(FUNCTION, **{"exists": True, "policy": a_policy("*/*/*"), **settings})}


@pytest.mark.parametrize("kind", ERROR_KINDS, ids=lambda kind: kind.key)
@pytest.mark.parametrize("setup", [{}, {"deployed": None}, {"errors": {
    "usage plans": "AccessDenied", "policy": "AccessDenied", "custom domains": "AccessDenied",
    "error answers": "AccessDenied"}}], ids=["read", "stage unread", "nothing allowed"])
def test_every_error_the_page_offers_gets_an_answer_whatever_could_be_read(kind, setup):
    """
    The paste each kind of error offers to try reads as that kind, and its reasons come the surest first, each a whole
    sentence.
    """
    answer = why(kind.sample, an_api(lambda_route()), **setup)
    order = [IT, LIKELY, UNKNOWN, NO]
    states = [order.index(each.state) for each in answer.reasons]
    assert answer.kind == kind.key and answer.reasons and states == sorted(states)
    assert answer.verdict.headline and answer.verdict.detail
    for each in answer.reasons:
        assert each.title and each.why.endswith((".", "?")), each
        assert ".that" not in each.why and "None" not in each.why, each


def test_every_error_it_can_read_has_reasons_and_words():
    assert set(BUILDERS) == set(kinds.ERRORS_KNOWN) == {kind.key for kind in ERROR_KINDS}

MISSING = "Missing Authentication Token"


def test_a_route_that_waits_for_a_deployment_is_only_likely_when_no_address_was_pasted():
    api = an_api(a_route(), a_route("GET /returns"), a_route("POST /returns"))
    answer = why(MISSING, api, deployed=api.routes[:1])
    assert answer.verdict.headline == "Probably a route that isn't on prod yet" and answer.verdict.tone == "warn"
    assert "GET /returns, POST /returns are in the API but not on prod" in answer.verdict.detail


def test_a_path_that_is_there_with_another_method_names_the_ones_it_takes():
    answer = why(paste(403, MISSING, method="DELETE"), an_api(a_route(), a_route("POST /orders")))
    assert answer.verdict.headline == "That path has no DELETE: it takes GET, POST"


def test_a_typo_in_the_path_offers_the_closest_route():
    answer = why(paste(403, MISSING, path="/order"), an_api(a_route(), a_route("GET /health")))
    assert answer.verdict.headline == "shop has no route for GET /order"
    assert "The closest: GET /orders." in answer.verdict.detail


def test_a_stages_name_repeated_after_a_custom_domain_is_named():
    answer = why(f"GET https://api.acme.io/prod/orders\n403 {MISSING}", an_api(),
                 domains=[DomainMapping("api.acme.io", "", "prod")])
    assert reason(answer, "stage's name").state == IT
    assert "Take /prod out of the address" in reason(answer, "stage's name").headline


def test_a_route_that_wants_a_signature_says_so():
    signed = why(paste(403, MISSING), an_api(a_route(auth_type="AWS_IAM")))
    assert signed.verdict.headline == "GET /orders wants an AWS signature, and this call had none"
    unnamed = why(MISSING, an_api(a_route(auth_type="AWS_IAM")))
    assert reason(unnamed, "AWS signature").state == UNKNOWN
    assert "GET /orders asks for one" in reason(unnamed, "AWS signature").why


def test_a_key_works_only_on_a_stage_a_usage_plan_covers():
    api = an_api(a_route(api_key_required=True))
    none = why(paste(403, "Forbidden"), api, plans=[UsagePlan("p1", "partners", ["dev"])])
    assert none.verdict.headline == "No API key works on prod: no usage plan covers it"
    assert f"op=add,path=/apiStages,value={API_ID}:prod" in none.reasons[0].command
    covered = why(paste(403, "Forbidden"), api, plans=[UsagePlan("p1", "partners", ["prod"])])
    assert covered.verdict.tone == "warn" and "prod is covered by partners" in covered.verdict.detail
    unread = why(paste(403, "Forbidden"), api, errors={"usage plans": "AccessDeniedException"})
    assert reason(unread, "API key").why == "Its usage plans couldn't be read."
    assert reason(why(paste(403, "Forbidden"), an_api()), "API key").state == NO


def test_the_firewall_is_blamed_only_when_the_log_says_it_blocked():
    logged = an_api(stage={"waf": "shop-waf", "access_log_group": "/api/shop", "access_log_format": WAF_FORMAT})
    blocked = why(paste(403, "Forbidden"), logged, [a_call(403, firewall="403"), a_call(403, firewall="403")])
    assert blocked.verdict.headline == "The firewall shop-waf blocked it"
    assert "blocked 2 calls" in blocked.verdict.detail
    assert reason(why(paste(403, "Forbidden"), logged, [a_call(200)]), "firewall").state == NO
    silent = reason(why(paste(403, "Forbidden"), an_api(stage={"waf": "shop-waf"})), "firewall")
    assert silent.state == UNKNOWN and "aws apigateway update-stage" in silent.command
    assert reason(why(paste(403, "Forbidden"), an_api()), "firewall").why == "prod has no firewall attached."


def test_a_stage_that_isnt_there_and_an_address_that_is_turned_off():
    wrong = why("GET " + ADDRESS.replace("/prod", "/live") + "/orders\n403 Forbidden", an_api())
    assert wrong.verdict.headline == "There's no stage called live" and "shop has prod, dev" in wrong.verdict.detail
    off = why(paste(403, "Forbidden"), an_api(default_endpoint_disabled=True))
    assert off.verdict.headline == "The API's own address is turned off: use the custom domain"


def test_without_an_address_it_says_so_in_one_whole_sentence():
    answer = why("403 Forbidden", an_api())
    for words in ("stage in the address", "custom domain"):
        assert reason(answer, words).why == "I don't know which address was called."
    assert answer.verdict.headline == "I need a little more to tell: 2 reasons left"
    assert "Paste the address that was called" in answer.verdict.detail


@pytest.mark.parametrize(("setup", "state", "words"), [
    ({"domains": [DomainMapping("api.acme.io", "v2", "prod")]}, IT, "leads to this API only under /v2"),
    ({"domains": [DomainMapping("api.acme.io", "", "prod")]}, UNKNOWN, "check the caller's certificate"),
    ({}, IT, "api.acme.io has no mapping to shop"),
    ({"errors": {"custom domains": "AccessDenied"}}, UNKNOWN, "couldn't be read"),
])
def test_where_a_custom_domain_leads(setup, state, words):
    found = reason(why("GET https://api.acme.io/orders\n403 Forbidden", an_api(), **setup), "custom domain doesn't")
    assert found.state == state and words in found.why


def test_a_private_api_is_probably_called_from_outside():
    answer = why(paste(403, "Forbidden"), an_api(endpoint_type="PRIVATE"))
    assert answer.verdict.headline == "Most likely called from outside its VPC: this API is private"

DENIED = "User is not authorized to access this resource"


def test_the_apis_own_policy_is_likely_and_counts_its_denies():
    answer = why(paste(403, DENIED), an_api(), policy={"Statement": [{"Effect": "Deny"}, {"Effect": "Allow"}]})
    assert "It has 1 Deny rule" in answer.verdict.detail and "get-rest-api" in answer.reasons[0].command
    allows = why(paste(403, DENIED), an_api(), policy={"Statement": [{"Effect": "Allow"}]})
    assert "It lets in only the callers it lists." in allows.verdict.detail
    http = why(paste(403, DENIED), an_api(kind="HTTP"), policy={"Statement": []})
    assert reason(http, "own policy").why == "Only REST APIs have a policy of their own."


@pytest.mark.parametrize(("key", "method"), [("GET /orders", "GET"), ("ANY /orders", "*")])
def test_a_role_is_asked_about_on_the_very_route(key, method):
    found = reason(why(paste(403, DENIED), an_api(a_route(key, auth_type="AWS_IAM"))), "AWS role")
    assert found.state == LIKELY
    assert f"arn:aws:execute-api:us-east-1:{ACCOUNT}:{API_ID}/prod/{method}/orders" in found.command


def test_a_lambda_authorizer_and_a_scope_are_named():
    guard = Authorizer("a1", "check-token", "TOKEN", function="auth-fn")
    answer = why(paste(403, DENIED), an_api(a_route(auth_type="CUSTOM", authorizer=guard)))
    assert answer.verdict.headline == "Most likely auth-fn, the Lambda authorizer, said no"
    scoped = why(paste(403, DENIED), an_api(a_route(auth_type="JWT", scopes=["orders.read"])))
    assert "GET /orders asks for orders.read" in reason(scoped, "scope").why


def test_a_signature_is_only_wrong_where_one_is_asked_for():
    text = "The request signature we calculated does not match the signature you provided"
    asked = why(paste(403, text), an_api(a_route(auth_type="AWS_IAM")))
    assert asked.verdict.headline == "Most likely the signature: its clock, region or path is off"
    assert reason(why(paste(403, text), an_api()), "signature is old").state == NO
    assert reason(why(text, an_api()), "signature is old").state == UNKNOWN


def test_an_expired_token_is_sure_from_the_log_and_likely_from_who_got_in():
    guarded = an_api(a_route(auth_type="JWT", authorizer=Authorizer("a1", "users", "JWT", "$request.header.X-Token")))
    said_so = why(paste(401), guarded, [a_call(401, auth_error="The incoming token has expired")])
    assert said_so.verdict.headline == "The token has expired: sign in again" and said_so.verdict.tone == "bad"
    some = why(paste(401), guarded, [a_call(401), a_call(200), a_call(200)])
    assert "1 call got a 401 while 2 others got in" in some.verdict.detail
    assert reason(some, "sign-in itself is broken").why == "It let other callers in."
    assert "It reads X-Token." in reason(some, "wasn't sent").why


def test_a_sign_in_that_refuses_everyone_is_itself_the_problem():
    answer = why(paste(401), an_api(a_route(auth_type="JWT")), [a_call(401)] * 3)
    assert answer.verdict.headline == "Nobody gets in: check the authorizer itself"
    assert "All 3 calls in the log got a 401" in answer.verdict.detail
    quiet = why(paste(401), an_api(a_route(auth_type="JWT")))
    assert reason(quiet, "sign-in itself is broken").why == "The access log has no calls to tell by."


def test_a_stages_own_limit_comes_before_the_accounts():
    api = an_api(stage={"throttle_rate": 50.0, "throttle_burst": 100})
    answer = why(paste(429, "Too Many Requests"), api, [a_call(429), a_call(429), a_call(200)])
    assert answer.verdict.headline == "Most likely prod's own limit, not AWS's"
    assert "2 calls got a 429 in the log. It allows 50 calls a second, with bursts of 100." in answer.verdict.detail
    assert reason(answer, "account's own limit").state == NO


def test_a_usage_plan_counts_only_calls_that_need_a_key():
    plans = [UsagePlan("p1", "partners", ["prod"], rate=10.0, quota=5_000, period="DAY")]
    keyed = why(paste(429, "Limit Exceeded"), an_api(a_route(api_key_required=True)), plans=plans)
    assert keyed.verdict.headline == "Most likely the usage plan partners"
    assert "allows 10 a second and 5,000 calls a day" in keyed.verdict.detail
    assert reason(why(paste(429), an_api(), plans=plans), "usage plan").state == NO
    unlimited = why(paste(429), an_api(a_route(api_key_required=True)), plans=[UsagePlan("p2", "free", ["prod"])])
    assert "allows no rate and no quota" in reason(unlimited, "usage plan").why


def test_the_accounts_limit_cant_be_ruled_out_without_a_quiet_log():
    assert reason(why(paste(429), an_api()), "account's own limit").state == UNKNOWN
    crowd = [a_call(200, time=NOW + timedelta(milliseconds=each)) for each in range(999)] + [
        a_call(200, time=NOW + timedelta(seconds=1))]
    assert busiest_second(crowd) == 999 and busiest_second([]) == 0


def test_a_504_in_the_log_is_sure_and_compares_the_functions_timeout():
    api = an_api(lambda_route())
    answer = why(paste(504, "Endpoint request timed out"), api, [a_call(504)], functions=a_function(timeout_s=120))
    assert answer.verdict.tone == "bad" and "1 call to it got a 504 in the log" in answer.verdict.detail
    assert "orders-etl may run for 2m 00s" in answer.verdict.detail
    assert why(paste(504), api, functions=a_function(timeout_s=3)).verdict.tone == "warn"


def test_a_route_that_gives_up_early_can_wait_longer():
    early = why(paste(504), an_api(lambda_route(integration={"timeout_ms": 5_000})))
    own_limit = reason(early, "gives up sooner")
    assert own_limit.state == LIKELY and "Its own limit is 5" in own_limit.why
    regional = why(paste(504), an_api(lambda_route(), endpoint_type="REGIONAL"))
    assert reason(regional, "gives up sooner").state == NO
    assert "A regional REST API can have it raised" in reason(regional, "gives up sooner").why


def test_a_502_repeats_what_the_log_says():
    api = an_api(lambda_route())
    calls = [a_call(502, integration_error="Malformed Lambda proxy response")]
    answer = why(paste(502), api, calls, functions=a_function())
    assert answer.verdict.headline == "API Gateway couldn't use what orders-etl sent back"
    assert "The log says: Malformed Lambda proxy response." in answer.verdict.detail
    assert reason(why(paste(502), an_api()), "function's answer").why == "No Lambda function is behind it."


@pytest.mark.parametrize(("function", "state", "words"), [
    ({"policy": a_policy("*/POST/orders")}, IT, "has no line that lets shop run it for GET /orders"),
    ({"policy": a_policy("*/GET/orders")}, NO, "policy lets this API in"),
    ({"exists": False}, IT, "isn't there any more"),
    ({"exists": None}, UNKNOWN, "policy couldn't be read"),
    ({"errors": {"policy": "AccessDenied"}}, UNKNOWN, "policy couldn't be read"),
])
def test_whether_the_api_may_run_its_function(function, state, words):
    answer = why(paste(500, "Internal server error"), an_api(lambda_route()), functions=a_function(**function))
    found = reason(answer, "doesn't let this API run it")
    assert found.state == state and words in found.why
    assert ("aws lambda add-permission" in found.command) is ("no line" in words)


def test_a_500_checks_the_role_the_alias_and_the_authorizer():
    role = f"arn:aws:iam::{ACCOUNT}:role/api-runs-it"
    guarded = lambda_route(qualifier="live", integration={"role": role}, auth_type="TOKEN",
                           authorizer=Authorizer("a1", "guard", "TOKEN", function="auth-fn"))
    answer = why(paste(500, "Internal server error"), an_api(guarded), functions=a_function())
    assert "with the role api-runs-it" in reason(answer, "doesn't let this API run it").why
    assert "runs the alias live" in reason(answer, "alias").why
    assert answer.verdict.headline == "The Lambda authorizer failed"
    assert "auth-fn raises an error" in answer.verdict.detail


def test_a_500_that_reached_the_backend_is_the_backends():
    calls = [a_call(500, integration_status="500")]
    answer = why(paste(500, "Internal server error"), an_api(lambda_route()), calls, functions=a_function())
    assert answer.verdict.headline == "The backend itself answered with a 500"


def test_a_503_blames_the_vpc_link_only_when_there_is_one():
    linked = a_route(integration=Integration("HTTP_PROXY", connection="VPC_LINK"))
    answer = why(paste(503, "Service Unavailable"), an_api(linked))
    assert answer.verdict.headline == "Most likely nothing healthy is behind the VPC link"
    assert reason(why(paste(503), an_api()), "VPC link").why == "It doesn't use a VPC link."


def test_a_404_from_the_backend_means_the_api_works():
    answer = why(paste(404, "Not Found"), an_api(), [a_call(404, integration_ms=12.0)])
    assert answer.verdict.headline == "The API works: its backend says there's no such thing"
    assert answer.verdict.tone == "bad" and answer.gates[-1].state == "bad"


def test_a_400_is_the_routes_check_when_it_has_one_else_the_backends():
    checked = why(paste(400, "Invalid request body"), an_api(a_route(validator="body")))
    assert checked.verdict.headline == "The request lacks something the route asks for"
    unchecked = why(paste(400, "Invalid request body"), an_api())
    assert unchecked.verdict.headline == "The backend refused the request" and unchecked.verdict.tone == "warn"

SHOP = "https://shop.acme.dev"
BLOCKED = f"Access to fetch at '{ADDRESS}/orders' from origin '{SHOP}' has been blocked by CORS policy"


def test_cors_says_which_error_it_hides():
    calls = [a_call(200), a_call(401, time=NOW + timedelta(minutes=1)), a_call(504)]
    answer = why(BLOCKED, an_api(), calls)
    assert answer.verdict.headline == "CORS is hiding the real error: a 401"
    assert "DEFAULT_4XX" in answer.reasons[0].command
    readable = [GatewayResponse(kind, {"access-control-allow-origin": "*"}) for kind in ("DEFAULT_4XX", "DEFAULT_5XX")]
    assert reason(why(BLOCKED, an_api(), calls, responses=readable), "carry no CORS header").state == NO


def test_a_path_without_options_doesnt_answer_the_preflight():
    answer = why(BLOCKED, an_api())
    assert reason(answer, "preflight").state == IT and "no OPTIONS route" in reason(answer, "preflight").why
    answered = why(BLOCKED, an_api(a_route(), a_route("OPTIONS /orders")))
    assert reason(answered, "preflight").why == "The path answers OPTIONS."


@pytest.mark.parametrize(("origins", "state"), [
    (["https://admin.acme.dev"], IT), ([SHOP], NO), (["*"], NO), (["https://*.acme.dev"], NO), ([], IT),
])
def test_an_http_apis_cors_settings_allow_an_origin_or_dont(origins, state):
    answer = why(BLOCKED, an_api(kind="HTTP"), cors=Cors(origins))
    found = reason(answer, "preflight")
    assert found.state == state
    if state == IT:
        assert answer.verdict.headline == f"The API doesn't allow calls from {SHOP}"
        assert SHOP in found.command
    assert reason(answer, "backend leaves the header out").why == "This API adds the headers itself."


def test_an_http_api_with_no_cors_settings_gets_the_command_that_adds_them():
    answer = why(BLOCKED, an_api(kind="HTTP"))
    assert answer.verdict.headline == "This API has no CORS settings"
    assert f"AllowOrigins='{SHOP}'" in answer.reasons[0].command


def test_the_route_is_found_in_the_log_when_the_paste_names_none():
    api = an_api(lambda_route(), lambda_route("POST /orders"))
    one = why("504 Endpoint request timed out", api, [a_call(504, "POST /orders"), a_call(200)])
    assert one.route == "POST /orders" and one.is_from_log
    several = why("504 Endpoint request timed out", api, [a_call(504, "POST /orders"), a_call(504)])
    assert several.route == "" and not several.is_from_log


def test_an_address_of_another_api_is_said_before_any_reason():
    text = "GET https://zzzzzzzz99.execute-api.us-east-1.amazonaws.com/prod/orders 403 Forbidden"
    answer = why(text, an_api())
    assert answer.verdict.headline == "This call went to another API: zzzzzzzz99" and answer.reasons == []


def test_a_call_that_went_fine_is_told_apart():
    answer = answered_fine(a_call(200, latency_ms=1_234.0))
    assert answer.verdict.tone == "ok" and answer.verdict.headline == "That call didn't fail: it got a 200 in 1,234 ms"
