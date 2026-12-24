"""
A Step Functions state machine's page as data (src/aws_analyzer/server/sfn_pages.py and its route, over the pure
stepfunctions/analysis/machine_overview.py), on fake_stepfunctions' workflows: the verdict for a failing, a healthy but
risky, an Express and an idle state machine, the strip's numbers, its states as the panel shows them, the graph laid
out, what colours it (where executions stop, where the time goes, one execution's path), and how a missing state
machine or execution and bad input come back.
"""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from fake_stepfunctions import clients
from fastapi.testclient import TestClient
from test_stepfunctions import NOW

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView, machine_overview
from aws_analyzer.stepfunctions.analysis.source_lines import pretty_definition, state_spans

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


@pytest.fixture
def core():
    analyzer = StepFunctionsAnalyzer(region=REGION, clients=clients(NOW))
    analyzer.max_workers = 1
    return analyzer


@pytest.fixture
def client(core):
    view = StepFunctionsView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"stepfunctions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, machine: str, **params: object):
    return client.get(f"/api/stepfunctions/machines/{machine}", params=params, headers={TOKEN_HEADER: TOKEN})


def _marks(client: TestClient, machine: str, **params: object):
    return _get(client, f"{machine}/marks", **params)


def test_a_failing_state_machine_says_how_much_fails_and_since_when(client):
    answer = _get(client, "order-pipeline")
    assert answer.status_code == 200
    page = answer.json()
    assert page["machine"]["name"] == "order-pipeline" and page["machine"]["type"] == "STANDARD"
    verdict = page["verdict"]
    assert verdict["tone"] == "bad"
    since = NOW.replace(hour=0, minute=0, second=0) - timedelta(days=3)
    headline = f"4.0% of its executions didn't succeed in the last 7 days, most of them since {since.day} {since:%b}"
    assert verdict["headline"] == headline
    assert verdict["detail"].startswith("49 of 1,239: 42 failed, 7 timed out")
    numbers = page["numbers"]
    assert numbers["started"] == 1239 and numbers["unsuccessful"] == 49
    assert len(page["daily"]) == page["days"] == 7
    assert "No start was throttled" in page["passing"]
    assert page["monthly"] == pytest.approx(1.19475)


def test_its_states_read_as_the_panel_shows_them(client):
    page = _get(client, "order-pipeline").json()
    states = {state["name"]: state for state in page["states"]}
    assert len(states) == 10
    charge = states["ChargeCard"]
    assert charge["kind"] == "Lambda: Invoke" and charge["function"] == "charge-card"
    assert charge["next"] == [{"target": "LoadOrders", "label": "", "kind": "next"}]
    assert charge["retries"] == ["Lambda.TooManyRequestsException ×2 (back-off 2)"]
    assert '"Resource": "arn:aws:states:::lambda:invoke"' in charge["source"]
    assert any(state["parent"] == "ProcessItems" for state in page["states"])


def test_each_state_names_its_lines_in_the_definition(client):
    page = _get(client, "order-pipeline").json()
    lines = page["definition"].splitlines()
    for state in page["states"]:
        shown = lines[state["first_line"] - 1:state["last_line"]]
        assert shown[0].strip() == f'"{state["name"]}": {{'
        assert json.loads("{" + "\n".join(shown).rstrip(",") + "}")[state["name"]]["Type"] == state["type"]


def test_a_definition_keeps_its_words_and_finds_states_at_any_depth():
    branch = {"StartAt": "Inner", "States": {"Inner": {"Type": "Pass", "Parameters": {}, "End": True}}}
    workflow = {"Comment": "Load — then stop", "StartAt": "Both", "States": {
        "Both": {"Type": "Parallel", "Branches": [branch, {"StartAt": "Other", "States": {"Other": {"Type": "Succeed"}}}],
                 "Next": "Done"},
        "Done": {"Type": "Succeed"}}}
    text = pretty_definition(json.dumps(workflow))
    assert "Load — then stop" in text
    spans = state_spans(json.dumps(workflow))
    lines = text.splitlines()
    assert {name: lines[span.first - 1].strip() for name, span in spans.items()} == {
        name: f'"{name}": {{' for name in ("Both", "Inner", "Other", "Done")}
    assert spans["Both"].first < spans["Inner"].first < spans["Inner"].last < spans["Both"].last < spans["Done"].first


def test_a_definition_that_is_not_json_is_shown_as_it_came():
    assert pretty_definition("not json") == "not json"
    assert state_spans("not json") == state_spans("") == state_spans("[1]") == {}


def test_it_lists_everything_its_states_call_whatever_the_service(client):
    page = _get(client, "order-pipeline").json()
    listed = {(item["callee"]["title"], item["callee"]["name"]): item["states"] for item in page["callees"]}
    assert listed[("DynamoDB table", "inventory")] == ["ReserveStock"]
    assert listed[("SNS topic", "order-updates")] == ["NotifyCustomer"]
    assert listed[("Lambda function", "orders-etl")] == ["LoadOrders"]
    reserve = next(state for state in page["states"] if state["name"] == "ReserveStock")
    assert [(call["name"], call["action"]) for call in reserve["calls"]] == [("inventory", "updateItem")]


def test_the_graph_is_laid_out_once_for_every_state_it_draws(client):
    page = _get(client, "order-pipeline").json()
    graph = page["graph"]
    drawn = {node["name"] for node in graph["nodes"]}
    assert graph["start"] == page["machine"]["start_at"] in drawn
    assert drawn <= {state["name"] for state in page["states"]}
    ends = drawn | {pill["name"] for pill in graph["pills"]}
    assert all(edge["source"] in ends and edge["target"] in ends for edge in graph["edges"])
    assert graph["width"] > 0 and graph["height"] > 0


def test_the_newest_executions_come_with_the_page(client):
    page = _get(client, "order-pipeline").json()
    assert page["recent"] and page["recent_from"] == "history"
    statuses = {execution["status"] for execution in page["recent"]}
    assert "FAILED" in statuses and "SUCCEEDED" in statuses


def test_a_healthy_state_machine_with_a_risk_says_so(client):
    page = _get(client, "refund-approvals").json()
    assert page["verdict"]["tone"] == "warn"
    assert page["verdict"]["headline"] == "Every execution succeeded, but its definition has 1 risk to fix"
    assert page["findings"]
    assert page["errors"] == {"lambda": "ResourceNotFoundException"}


def test_an_express_workflow_reads_its_executions_from_logs(client):
    page = _get(client, "image-resize-express").json()
    assert page["machine"]["type"] == "EXPRESS"
    assert page["verdict"]["headline"] == "0.2% of its executions didn't succeed in the last 7 days"
    assert page["verdict"]["tone"] == "warn"
    assert "Logging is on (all events)" in page["passing"]


def test_an_idle_state_machine_still_checks_its_definition(client):
    page = _get(client, "kb-sync").json()
    assert page["verdict"] == {
        "headline": "Not started in the last 7 days",
        "detail": "Nothing ran, so nothing failed; its definition is still checked below.",
        "tone": "",
    }
    assert page["recent"] == [] and page["monthly"] == 0


def test_where_executions_stop_colours_the_states_they_stopped_in(client):
    marks = _marks(client, "order-pipeline", by="failures").json()
    assert marks["by"] == "failures"
    assert marks["legend"] == "Where 5 executions stopped"
    assert marks["states"]["LoadOrders"] == "h3"
    newest = marks["groups"][0]
    assert newest["state"] == "LoadOrders" and newest["error"] == "KeyError" and newest["count"] == 3
    assert newest["function"] == "orders-etl"


def test_where_the_time_goes_colours_every_state_that_ran(client):
    marks = _marks(client, "order-pipeline", by="timings").json()
    assert marks["legend"] == "Where the time goes in 3 succeeded executions (all there were)"
    assert marks["states"]["ProcessItems"] == "t3"
    assert {timing["name"] for timing in marks["timings"]} >= {"ValidateOrder", "LoadOrders"}
    assert any("ProcessItems takes" in finding["message"] for finding in marks["findings"])
    assert _marks(client, "order-pipeline", by="failures").json()["findings"] == []


def test_the_page_has_its_flow_as_mermaid(client):
    assert _get(client, "order-pipeline").json()["mermaid"].startswith("flowchart TD\n    start((start)) -->")


def test_one_execution_draws_its_path_and_where_it_stopped(client):
    marks = _marks(client, "order-pipeline", by="execution", execution="ord-7f3a").json()
    assert marks["execution"]["name"] == "ord-7f3a" and marks["execution"]["status"] == "FAILED"
    assert marks["states"]["LoadOrders"] == "failed"
    assert marks["taken"] and all(len(pair) == 2 for pair in marks["taken"])
    assert marks["failed_step"]["state"] == "LoadOrders" and marks["failed_step"]["error"] == "KeyError"
    assert marks["steps"]


def test_a_missing_state_machine_names_the_close_ones(client):
    answer = _get(client, "nope")
    assert answer.status_code == 404
    assert answer.json()["message"].startswith("No state machine named 'nope'")


def test_bad_input_and_a_missing_execution_come_back_plainly(client):
    assert _marks(client, "order-pipeline", by="rainbow").status_code == 400
    assert _marks(client, "order-pipeline", by="execution").status_code == 400
    missing = _marks(client, "order-pipeline", by="execution", execution="zzz")
    assert missing.status_code == 404 and "Executions tab" in missing.json()["message"]
    assert _get(client, "order-pipeline", days=400).status_code in (400, 422)


def test_a_page_is_kept_until_read_again(client, core):
    first = _get(client, "order-pipeline").json()
    again = _get(client, "order-pipeline").json()
    assert again["read_at"] == first["read_at"]
    fresh = _get(client, "order-pipeline", refresh="true").json()
    assert fresh["verdict"] == first["verdict"]


def test_the_overview_is_pure_over_a_state_machine_and_its_numbers(core):
    machine = core.read_connections(core.state_machine("kb-sync"))
    overview = machine_overview(machine, None)
    assert overview.verdict.headline == "Its executions couldn't be counted"
    assert [line.name for line in overview.states] == list(json.loads(machine.definition)["States"])
