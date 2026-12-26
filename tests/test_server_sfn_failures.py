"""
A state machine's Failures tab as data (src/aws_analyzer/server/sfn_failures.py and its route, over the pure
stepfunctions/analysis/failure_cases.py), on fake_stepfunctions' workflows: the verdict and cases of a failing, a
healthy, an Express and an idle state machine, what changed before a case, the Retry rule and redrive commands, and
what the tab says when CloudWatch counts more than was read or something couldn't be.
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
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView
from aws_analyzer.stepfunctions.analysis.failure_cases import (
    failure_cases, failures_verdict, reading_notes, unsuccessful_of,
)
from aws_analyzer.stepfunctions.models import Execution, FailureGroup, FailureReport, MachineNumbers, StateMachine

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


@pytest.fixture
def core() -> StepFunctionsAnalyzer:
    analyzer = StepFunctionsAnalyzer(region=REGION, clients=clients(NOW))
    analyzer.max_workers = 1
    return analyzer


@pytest.fixture
def client(core) -> TestClient:
    view = StepFunctionsView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"stepfunctions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _tab(client: TestClient, machine: str, **params: object):
    return client.get(f"/api/stepfunctions/failures/{machine}", params=params, headers={TOKEN_HEADER: TOKEN})


def _report(core: StepFunctionsAnalyzer, *errors: tuple[str, str, int], numbers=None, hours: int = 2) -> FailureReport:
    """
    A report made by hand: (state, error, how many failed) per group, the newest `hours` ago.
    """
    machine: StateMachine = core.state_machine("order-pipeline")
    start, groups = NOW - timedelta(hours=hours), []
    for state, error, count in errors:
        executions = [Execution(f"arn:{state}-{number}", f"{state}-{number}", machine.name, "FAILED", start=start,
                                stop=start + timedelta(seconds=3)) for number in range(count)]
        groups.append(FailureGroup(state, error, "", count, executions[0], executions=executions))
    failed = [execution for group in groups for execution in group.executions]
    return FailureReport(machine, NOW - timedelta(days=7), failed=failed, groups=groups, read=len(failed),
                         numbers=numbers)


def test_the_verdict_names_the_failure_to_start_with(client):
    answer = _tab(client, "order-pipeline")
    assert answer.status_code == 200
    tab = answer.json()
    assert tab["verdict"]["headline"] == "LoadOrders fails with KeyError in orders-etl: 3 of the 5 failures read"
    assert "The 5 read had 3 causes" in tab["verdict"]["detail"]
    assert tab["verdict"]["tone"] == "bad"
    assert tab["failed"] == 5 and tab["redrivable"] == 5
    assert tab["unsuccessful"] == sum(day["unsuccessful"] for day in tab["daily"])


def test_a_case_says_what_changed_what_to_do_and_how_to_redrive_it(client):
    case = _tab(client, "order-pipeline").json()["cases"][0]
    assert case["key"] == "LoadOrders|KeyError" and case["count"] == 3 and case["share"] == 0.6
    assert case["cause"] == "KeyError: 'customer_id'"
    assert "orders-etl version 2 was published 4 minutes before" in case["steps"][0]
    assert "a Retry won't help" in case["steps"][1]
    assert case["retry_rule"] == ""
    assert case["function"] == "orders-etl" and case["request_id"]
    assert [execution["name"] for execution in case["executions"]] == ["ord-7f3a", "ord-5d21", "ord-3c9b"]
    assert case["executions"][0]["redrive"].startswith("aws stepfunctions redrive-execution --execution-arn arn:")


def test_a_throttled_state_gets_a_retry_rule_to_paste(client):
    cases = {case["state"]: case for case in _tab(client, "order-pipeline").json()["cases"]}
    rule = json.loads(cases["ChargeCard"]["retry_rule"])
    assert rule["ErrorEquals"] == ["Lambda.TooManyRequestsException"] and rule["JitterStrategy"] == "FULL"
    assert not cases["ChargeCard"]["is_recent"]


def test_the_deploy_a_case_began_after_is_marked(client):
    changes = _tab(client, "order-pipeline").json()["changes"]
    assert [change["words"] for change in changes] == ["orders-etl version 2 was published"]
    assert changes[0]["suspect_of"] == "LoadOrders|KeyError"


def test_an_express_state_machine_is_read_from_its_logs_and_cant_be_redriven(client):
    tab = _tab(client, "image-resize-express").json()
    assert tab["source"] == "logs" and tab["redrivable"] == 0
    assert "more memory" in tab["cases"][0]["steps"][0]
    assert tab["cases"][0]["executions"][0]["redrive"] == ""


def test_a_state_machine_without_failures_says_so(client):
    healthy = _tab(client, "refund-approvals").json()
    assert healthy["verdict"]["headline"] == "No execution failed in the last 7 days"
    assert healthy["verdict"]["tone"] == "ok" and healthy["cases"] == []
    assert _tab(client, "kb-sync").json()["verdict"]["detail"] == "None started either."


def test_what_cant_be_read_is_said(client):
    assert _tab(client, "order-pipeline", days=0).status_code == 400
    assert _tab(client, "no-such-machine").status_code == 404


def test_failures_cloudwatch_counts_but_nothing_recorded(core):
    report = _report(core, numbers=MachineNumbers(7, started=10, failed=4, succeeded=6))
    verdict = failures_verdict(report, [], days=7, now=NOW)
    assert verdict.headline == "4 executions didn't succeed in the last 7 days, but none left a record"
    assert verdict.tone == "warn"


def test_older_failures_are_a_warning_and_one_is_the_only_failure(core):
    report = _report(core, ("LoadOrders", "KeyError", 1), hours=72)
    verdict = failures_verdict(report, failure_cases(report, NOW), days=7, now=NOW)
    assert verdict.headline == "LoadOrders fails with KeyError: the only failure"
    assert verdict.detail.startswith("1 execution didn't succeed in the last 7 days, the newest")
    assert verdict.tone == "warn" and unsuccessful_of(report) == 1


def test_an_aborted_execution_isnt_called_a_fault(core):
    report = _report(core, ("LoadOrders", "aborted", 1), ("(unknown state)", "States.Runtime", 1))
    aborted, unknown = failure_cases(report, NOW)
    assert aborted.title == "Aborted at LoadOrders"
    assert aborted.steps[0].startswith("Nothing broke")
    assert unknown.title == "Fails with States.Runtime, at a state its history doesn't name"


def test_a_partial_read_is_said_in_the_notes(core):
    report = _report(core, ("LoadOrders", "KeyError", 2))
    assert reading_notes(report) == []
    report.truncated = True
    report.change_errors = {"orders-etl": "AccessDeniedException"}
    truncated, unread = reading_notes(report)
    assert "Only the newest 2 failed executions were read" in truncated
    assert "orders-etl (AccessDeniedException)" in unread


def test_nim_answers_why_from_the_same_read_as_the_tab(client):
    tab = _tab(client, "order-pipeline").json()
    assert [answer["question"] for answer in tab["answers"]] == ["Why is it failing?", "Is it serious?"]
    why = client.get("/api/stepfunctions/why/order-pipeline", params={"days": 7}, headers={TOKEN_HEADER: TOKEN})
    assert why.status_code == 200 and why.json() == tab["answers"][0]
    page = client.get("/api/stepfunctions/machines/order-pipeline", headers={TOKEN_HEADER: TOKEN}).json()
    assert [answer["question"] for answer in page["answers"]] == ["Is it serious?"]
    gone = client.get("/api/stepfunctions/why/nope", headers={TOKEN_HEADER: TOKEN})
    assert gone.status_code == 404
