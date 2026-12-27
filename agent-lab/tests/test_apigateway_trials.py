"""
API Gateway's side of a trial (agent_lab.trials.apigateway_facts): the facts read from the demo's APIs, what's left out
when a part can't be read or a name says two things, the routes a point may name, and a whole trial.
"""

from __future__ import annotations

import copy

import pytest
from moto import mock_aws

from agent_lab.demo import DemoApis, demo_agent
from agent_lab.scripted_model import TrialModel
from agent_lab.trials import (Fact, FactSheet, TrialPlan, TrialProblem, TrialQuestion, TrialRunner, apigateway_facts,
                              question_kinds, read_apigateway_facts)
from agent_lab.trials.questions import Slot, check_question
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.apigateway import ApiNumbers, APIGatewayAnalyzer

KINDS = {"look_up", "diagnose", "compare", "advise", "trap"}
SHEET = FactSheet(apigateway_facts.APIS, "us-east-1", "2026-12-26T10:00:00+00:00", names=["orders-api"],
                  looked_at=["orders-api"], parts=["GET /orders", "GET /orders/{id}", "orders-etl"], facts=[
                      Fact("region.apis", "", "us-east-1 has 1 API: orders-api."),
                      Fact("orders-api.cause_1", "orders-api", "GET /orders/{id} answered 3 calls with status 504.")])


@pytest.fixture
def core(apis):
    return APIGatewayAnalyzer(region="us-east-1", **apis)


def _says(sheet: FactSheet) -> dict[str, str]:
    return {fact.key: fact.says for fact in sheet.facts}


def _change_overview(monkeypatch, change):
    """
    Has every overview read from now on go through `change` before the facts see it.
    """
    read = APIGatewayAnalyzer.overview

    def changed(self, **options):
        overview = read(self, **options)
        change(overview)
        return overview

    monkeypatch.setattr(APIGatewayAnalyzer, "overview", changed)


def test_the_sheet_says_what_is_true_of_the_region_now(core):
    sheet = read_apigateway_facts(core)
    says = _says(sheet)

    assert says["region.apis"] == ("us-east-1 has 6 APIs: chat-ws, legacy-v1, orders-api, partner-api, reports-api, "
                                   "search-api.")
    assert "orders-api: 61,203 of 2,104,550 calls got a server error (2.9%)" in says["region.server_errors_7d"]
    assert "largest first: orders-api (2.9%), reports-api (0.4%)" in says["region.failing_share_7d"]
    assert "largest first: partner-api (9.8%)" in says["region.refused_share_7d"]
    assert says["region.not_called_7d"].endswith("not called at all: legacy-v1.")
    assert says["region.open"].endswith("needed: partner-api (GET /partners, POST /webhook).")
    assert says["region.no_access_log"].endswith("traced: chat-ws, legacy-v1, partner-api, reports-api.")
    assert sheet.looked_at[0] == "orders-api" and len(sheet.looked_at) == 6


def test_a_failure_is_followed_to_the_lambda_run_behind_it(core):
    says = _says(read_apigateway_facts(core))

    assert ("POST /orders, which goes to the Lambda function orders-etl, answered 36 calls (63.2% of the failed ones) with "
            "status 504, \"Endpoint request timed out\"") in says["orders-api.cause_1"]
    assert "went on for 41 seconds (41,002.3 ms), and its log holds no error" in says["orders-api.cause_1_run"]
    assert "KeyError: 'customer_id'\", raised at etl.py line 22" in says["orders-api.cause_4_run"]
    assert "orders-api.cause_2_run" not in says


def test_the_two_counts_of_failed_calls_are_one_fact(core):
    told = _says(read_apigateway_facts(core))["orders-api.failed_24h"]
    assert "records 297 calls, 57 of them failed (240 with 200, 36 with 504, 14 with 401" in told
    assert "CloudWatch counts" in told and "by whole hours" in told


def test_without_an_access_log_nothing_says_why_calls_fail(core):
    says = _says(read_apigateway_facts(core))
    assert "so which calls failed and why can't be read" in says["partner-api.no_record"]
    assert "partner-api.failed_24h" not in says and "orders-api.no_record" not in says
    assert "can't be followed to the Lambda run" in says["search-api.log_lacks"] and "orders-api.log_lacks" not in says


def test_a_route_with_no_authorizer_is_only_open_when_it_reaches_something(core):
    says = _says(read_apigateway_facts(core))
    assert says["partner-api.open"].endswith("no API key: GET /partners, POST /webhook.")
    assert says["orders-api.open"].endswith("they reach nothing behind the API: GET /health.")
    assert says["chat-ws.open"].endswith("which $connect decides on: $disconnect, sendMessage.")


def test_the_facts_match_what_the_agents_tools_say(apis):
    kit = DemoApis(apis)
    AgentAnalyzer(region="us-east-1", toolkits=["lambda", kit], chat_model=TrialModel())
    says = _says(read_apigateway_facts(kit.analyzer))

    for row in kit.find_apis()["apis"]:
        calls, failed = row["numbers"]["requests"], row["numbers"]["errors_5xx"]
        told = says[f"{row['name']}.calls_7d"]
        assert f"{calls:,} calls, {failed:,} of them with a server error" in told if calls else "wasn't called" in told
        opened = [route["route"] for route in kit.api_details(row["name"])["routes"] if route["open_to_anyone"]]
        assert ", ".join(opened) in says[f"{row['name']}.open"] if opened else "No route" in says[f"{row['name']}.open"]
    for number, group in enumerate(kit.api_errors("orders-api")["groups"], 1):
        cause = says[f"orders-api.cause_{number}"]
        assert f": {group['route']}, which" in cause and f"status {group['status']}" in cause
        assert f"({group['share_pct']}%" in cause


def test_who_called_never_reaches_the_sheet(core):
    callers = {call.ip for call in core.calls("orders-api").calls} | {call.user for call in core.calls("orders-api").calls}
    told = " ".join(fact.says for fact in read_apigateway_facts(core).facts)
    assert callers - {"", "-"} and not [caller for caller in callers - {"", "-"} if caller in told]


def test_a_stage_that_counts_otherwise_than_its_api_is_told_apart(core, monkeypatch):
    def count_the_other_stage(overview):
        orders = next(api for api in overview.apis if api.name == "orders-api")
        overview.numbers[orders.id] = ApiNumbers(days=7, requests=3_000_000, errors_5xx=70_000, errors_4xx=20_000)

    _change_overview(monkeypatch, count_the_other_stage)
    told = _says(read_apigateway_facts(core))["orders-api.calls_7d"]
    assert "3,000,000 calls" in told and "all its stages together; its stage prod alone: 2,104,550 calls" in told


def test_apis_that_share_a_name_are_counted_once_and_not_asked_about(core, monkeypatch):
    def add_a_twin(overview):
        orders = next(api for api in overview.apis if api.name == "orders-api")
        twin = copy.copy(orders)
        twin.id = "twin000001"
        overview.apis.append(twin)
        overview.numbers[twin.id] = overview.numbers[orders.id]

    before = _says(read_apigateway_facts(core))["region.totals_7d"]
    _change_overview(monkeypatch, add_a_twin)
    sheet = read_apigateway_facts(core)

    assert "7 APIs: chat-ws, legacy-v1, orders-api (2 of that name)" in _says(sheet)["region.apis"]
    assert _says(sheet)["region.totals_7d"] == before and "orders-api" not in sheet.looked_at
    assert _says(sheet)["region.busiest_7d"].count("orders-api") == 1


def test_without_cloudwatch_nothing_is_counted(core):
    core._clients["cloudwatch"].denied.add("get_metric_data")
    sheet = read_apigateway_facts(core)

    assert sheet.get("region.totals_7d") is None and sheet.get("orders-api.calls_7d") is None
    assert sheet.get("region.open") is not None and "CloudWatch counts" not in _says(sheet)["orders-api.failed_24h"]
    assert "CloudWatch's numbers: AccessDeniedException" in sheet.problems


def test_an_api_that_cannot_be_read_leaves_the_comparisons_out(core, monkeypatch):
    def hide_the_routes(overview):
        next(api for api in overview.apis if api.name == "chat-ws").errors["routes"] = "AccessDeniedException"
        overview.errors["chat-ws"] = "AccessDeniedException"

    _change_overview(monkeypatch, hide_the_routes)
    sheet = read_apigateway_facts(core)
    assert sheet.get("region.open") is None and sheet.get("region.no_access_log") is None
    assert sheet.get("region.busiest_7d") is not None and "chat-ws" not in sheet.looked_at
    assert "chat-ws's routes or stages: AccessDeniedException, so nothing compares every API's settings" in sheet.problems


@pytest.mark.parametrize(("says", "is_kept"), [("GET /orders/{id} gets a 504.", True), ("GET /orders gets a 504.", False),
                                               ("orders-etl is behind it.", False), ("It gets a 502.", False)])
def test_a_point_names_only_the_routes_its_facts_do(says, is_kept):
    raw = {"question": "Why does orders-api keep failing?", "points": [{"says": says, "facts": ["orders-api.cause_1"]}]}
    kept = check_question(raw, Slot(1, "diagnose", "orders-api"), SHEET, [])
    assert isinstance(kept, TrialQuestion) == is_kept


def test_a_trap_is_told_in_the_services_own_words():
    assert "Asks about an API that doesn't exist" in question_kinds(SHEET.subject)["trap"]


def test_a_trial_of_api_gateway_is_written_asked_and_marked():
    events = []
    with demo_agent(0) as agent:
        TrialRunner(agent, TrialPlan("apigateway", 16, seed=1), events.append).run()
    questions = {event.data["question"].number: event.data["question"] for event in events if event.kind == "question"}
    marks = {event.data["number"]: event.data["mark"].verdict for event in events if event.kind == "marked"}
    marker = next(event.data["check"] for event in events if event.kind == "marker")

    assert len(questions) == 16 and {question.kind for question in questions.values()} == KINDS
    assert set(marks.values()) == {"right", "partly", "wrong"} and not marker.mistakes
    assert not [event for event in events if event.kind == "answered" and event.data["answer"].recheck
                and event.data["answer"].recheck.failed]
    assert all(marks[number] == "right" for number, question in questions.items() if question.kind in ("trap", "diagnose"))


def test_a_region_with_no_apis_has_nothing_to_ask_about():
    with mock_aws():
        agent = AgentAnalyzer(region="us-east-1", toolkits=["apigateway"], chat_model=TrialModel())
        with pytest.raises(TrialProblem, match="no APIs in us-east-1"):
            TrialRunner(agent, TrialPlan("apigateway"), lambda _event: None).run()
