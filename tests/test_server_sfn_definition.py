"""
A state machine's definition for the code editor (src/aws_analyzer/server/sfn_definition.py and its route), on
fake_stepfunctions' workflows: the text laid out, where each state starts, the lines that name a Lambda function, and
how a state machine that isn't there comes back.
"""

from __future__ import annotations

import json

import pytest
from fake_stepfunctions import clients
from fastapi.testclient import TestClient
from test_stepfunctions import NOW

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.sfn_definition import definition_page
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView
from aws_analyzer.stepfunctions.analysis.definition import parse_state_machine

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


@pytest.fixture
def client():
    analyzer = StepFunctionsAnalyzer(region=REGION, clients=clients(NOW))
    view = StepFunctionsView(analyzer, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"stepfunctions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, machine: str):
    return client.get(f"/api/stepfunctions/definition/{machine}", headers={TOKEN_HEADER: TOKEN})


def test_each_function_is_named_on_its_own_line(client):
    page = _get(client, "order-pipeline").json()
    lines = page["text"].splitlines()
    assert json.loads(page["text"])["StartAt"] == "ValidateOrder"
    assert {call["function"] for call in page["calls"]} >= {"validate-order", "charge-card"}
    for call in page["calls"]:
        assert call["function"] in lines[call["line"] - 1]
        assert call["ref"] == call["function"]
    for state in page["states"]:
        assert lines[state["line"] - 1].strip().startswith(f'"{state["name"]}"')


def test_a_function_of_another_region_is_read_by_its_arn():
    arn = "arn:aws:lambda:eu-west-1:123456789012:function:far"
    definition = {"StartAt": "Go", "States": {"Go": {"Type": "Task", "Resource": arn, "End": True}}}
    machine = parse_state_machine({"name": "m", "type": "STANDARD", "definition": json.dumps(definition),
                                   "stateMachineArn": "arn:aws:states:us-east-1:123456789012:stateMachine:m"})
    [call] = definition_page(machine).calls
    assert (call.function, call.ref) == ("far", arn)


def test_a_state_machine_that_isnt_there_says_so(client):
    answer = _get(client, "order-fulfillment-x")
    assert answer.status_code == 404
