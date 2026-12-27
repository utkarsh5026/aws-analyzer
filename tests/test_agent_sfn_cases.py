"""
Investigate on a Step Functions state machine's page and on an execution's, with demo.py's scripted model: each problem
acme's pages show followed from the page's own words, and the address an execution's page is found by.
"""

from __future__ import annotations

import pytest
from fake_sfn_investigator import AcmeWorkflows
from fastapi.testclient import TestClient
from moto import mock_aws
from test_server_agent import HEADERS, TOKEN, _demo_module, _events

from aws_analyzer.agent import AgentView
from aws_analyzer.server.agent_cases import InvestigationRequest, page_address
from aws_analyzer.server.app import create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView

ORDERS = "order-pipeline"
BROKEN = "order-pipeline/ord-7f3a"


@pytest.fixture(scope="module")
def client():
    """
    The page on acme's state machines, its agent reading them and their Lambda functions through the same fakes.
    """
    with pytest.MonkeyPatch.context() as patch, mock_aws():
        for name in ("AWS_ANALYZER_HISTORY", "AWS_ANALYZER_MCP", "AWS_ANALYZER_MODEL_FILE"):
            patch.setenv(name, "off")
        demo = _demo_module()
        seeded = demo.seed_agent()
        core = StepFunctionsAnalyzer(region="us-east-1", **demo.seed_stepfunctions())
        agent = AgentView(mode="html", progress="off", toolkits=["lambda", AcmeWorkflows(core)], **seeded)
        runner = ReportRunner(Settings(region="us-east-1"),
                              views={"stepfunctions": StepFunctionsView(core, mode="html", progress="off")})
        with TestClient(create_app(runner, TOKEN, agent=agent)) as test_client:
            yield test_client


def _issues(client: TestClient, machine: str) -> list[dict]:
    page = client.get(f"/api/stepfunctions/machines/{machine}", headers=HEADERS).json()
    return [{"level": finding["level"], "text": finding["message"]} for finding in page["findings"]]


def _case(client: TestClient, name: str, issues: list[dict], clicked: int = 0, **more: str) -> dict:
    asked = {"service": "stepfunctions", "name": name, "issues": issues, "clicked": clicked, **more}
    answer = client.post("/api/agent/investigations", headers=HEADERS, json=asked)
    assert answer.status_code == 200, answer.text
    return next(data["turn"]["case"] for kind, data in _events(client, answer.json()["job"]["id"]) if kind == "turn")


def _clicked(client: TestClient, machine: str, words: str) -> dict:
    issues = _issues(client, machine)
    number = next(number for number, issue in enumerate(issues, 1) if words in issue["text"])
    case = _case(client, machine, issues, number)
    assert number in case["explains"], case
    assert case["doubts"] == [], case
    return case


def _roles(case: dict, role: str) -> list[str]:
    return [step["title"] for step in case["steps"] if step["role"] == role]


def test_failures_are_followed_into_the_function_and_its_last_change(client):
    case = _clicked(client, ORDERS, "didn't succeed")
    assert case["status"] == "found"
    assert _roles(case, "cause") == ["orders-etl began to need customer_id"]
    assert not any(step["is_guess"] for step in case["steps"]), case
    assert case["fixes"][-1]["command"].startswith("aws stepfunctions redrive-execution")
    assert "CloudWatch counts" in str(case["unexplained"])


def test_a_map_over_its_functions_limit_is_likely_behind_the_one_that_ran_out_of_time(client):
    case = _clicked(client, ORDERS, "at once than it may run")
    assert case["status"] == "likely"
    assert case["fixes"][0]["after"] == '{"MaxConcurrency": 2}'
    assert [step["id"] for step in case["steps"] if step["is_guess"]] == ["turned"]


def test_a_missing_retry_is_not_blamed_for_the_failures(client):
    case = _clicked(client, ORDERS, "no Retry")
    assert "isn't why" in case["headline"]
    assert "KeyError" in str(case["ruled_out"])


def test_a_wait_with_no_end_names_the_execution_that_waits_now(client):
    """
    The state machine is read without one of its functions, which isn't there: what was read of it still shows.
    """
    case = _clicked(client, "refund-approvals", "waits for a callback")
    assert (case["status"], case["steps"][0]["is_guess"]) == ("found", False)
    assert "refund-42" in case["headline"]


def test_one_that_was_not_started_is_looked_up(client):
    case = _clicked(client, "kb-sync", "wasn't started")
    assert (case["status"], case["headline"]) == ("harmless", "Nothing has started kb-sync in 90 days")


@pytest.mark.parametrize("words, headline", [
    ("ResizeImage was still running when time ran out (1 execution)", "ProcessItems asks for more runs"),
    ("ChargeCard fails with Lambda.TooManyRequestsException (1 execution): Rate Exceeded.", "ChargeCard gave up too soon")])
def test_a_kind_of_failure_gets_its_own_cause(client, words, headline):
    issues = [{"level": "warn", "text": "LoadOrders fails with KeyError (3 executions): KeyError: 'customer_id'"},
              {"level": "warn", "text": words}]
    assert headline in _case(client, ORDERS, issues, 2)["headline"]


def test_an_execution_is_investigated_on_its_own_page(client):
    address = "stepfunctions/@execution/ord-7f3a?machine=order-pipeline"
    case = _case(client, BROKEN, [], page="execution", address=address, title="ord-7f3a")
    assert _roles(case, "effect") == ["The customer has paid by then"]
    session = client.get("/api/agent/sessions", headers=HEADERS).json()["sessions"][0]
    assert session["title"] == "Look deeper into ord-7f3a"


def test_an_execution_out_of_memory_and_one_that_went_through(client):
    express = ("arn:aws:states:us-east-1:123456789012:express:image-resize-express:rsz-0099:"
               "rsz-0099-0000-4000-8000-000000000099")
    assert "out of memory" in _case(client, express, [], page="execution")["headline"]
    assert _case(client, "order-pipeline/ord-cfae", [], page="execution")["status"] == "harmless"


def test_the_page_an_investigation_came_from():
    asked = InvestigationRequest(service="stepfunctions", name=BROKEN, page="execution",
                                 address="stepfunctions/@execution/ord-7f3a?machine=order-pipeline")
    assert page_address(asked) == asked.address
    assert page_address(InvestigationRequest(service="stepfunctions", name="a b")) == "stepfunctions/@machine/a%20b"
    elsewhere = asked.model_copy(update={"address": "https://example.com/@execution/x"})
    assert page_address(elsewhere) == "stepfunctions/@execution/order-pipeline%2Ford-7f3a"


def test_a_kind_of_page_nothing_investigates_says_so(client):
    asked = {"service": "stepfunctions", "name": "x", "page": "activity"}
    answer = client.post("/api/agent/investigations", headers=HEADERS, json=asked)
    assert (answer.status_code, "can't investigate 'activity' pages" in answer.text) == (400, True)
