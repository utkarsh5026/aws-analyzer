"""
Running a step's Lambda function again from its execution: the pure stepfunctions/analysis/run_again.py (the event the
step sent, the alias it called, why it can't be offered, whether its error was caught), and the read the Invoke tab
opens with, GET /api/stepfunctions/step-event (src/aws_analyzer/server/sfn_step_event.py), on fake_stepfunctions'
workflows.
"""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from test_server_sfn_executions import TOKEN, _execution, client  # noqa: F401
from test_stepfunctions import NOW

from aws_analyzer.server.app import TOKEN_HEADER
from aws_analyzer.server.sfn_step_event import step_event
from aws_analyzer.stepfunctions.analysis.history import fill_detail
from aws_analyzer.stepfunctions.analysis.run_again import event_sent, run_again, was_caught
from aws_analyzer.stepfunctions.models import Attempt, Execution, ExecutionDetail, StepRun

EXECUTION_ARN = "arn:aws:states:us-east-1:123456789012:execution:orders:run-1"
FUNCTION_ARN = "arn:aws:lambda:us-east-1:123456789012:function:orders-etl"


def _step(name: str = "Load", *, parameters: str | None = None, at: int = 0, **settings: object) -> StepRun:
    sent = parameters if parameters is not None else json.dumps({"FunctionName": FUNCTION_ARN, "Payload": {"id": 1}})
    entered = NOW - timedelta(minutes=10) + timedelta(seconds=at)
    usual = {"resource": "lambda:invoke", "function": "orders-etl", "status": "failed", "error": "KeyError",
             "id": at + 1, "parameters": sent,
             "attempts": [Attempt(scheduled=entered, ended=entered + timedelta(seconds=1), outcome="failed")]}
    return StepRun(name=name, type="Task", entered=entered, **{**usual, **settings})


def _detail(*steps: StepRun, status: str = "FAILED") -> ExecutionDetail:
    execution = Execution(name="run-1", machine="orders", arn=EXECUTION_ARN, status=status,
                          start=NOW - timedelta(minutes=10), stop=NOW - timedelta(minutes=5))
    return ExecutionDetail(execution=execution, steps=list(steps))


def _event(client: TestClient, **params: object):  # noqa: F811
    return client.get("/api/stepfunctions/step-event", params=params, headers={TOKEN_HEADER: TOKEN})


def test_the_event_is_the_payload_the_step_sent_not_its_input():
    step = _step(input='{"whole": "state"}', parameters=json.dumps({"FunctionName": "orders-etl", "Payload": {"id": 7}}))
    assert json.loads(event_sent(step)) == {"id": 7}


def test_the_events_numbers_are_kept_as_they_were_written():
    step = _step(parameters='{ "FunctionName" : "orders-etl", "Payload" : {"price": 1.10, "n": 1e3} , "x": 1}')
    assert event_sent(step) == '{"price": 1.10, "n": 1e3}'


def test_a_step_that_gave_no_payload_sent_an_empty_event():
    assert event_sent(_step(parameters='{"FunctionName": "orders-etl"}')) == "{}"


def test_a_task_naming_the_functions_arn_sends_the_input_the_history_scheduled():
    events = [
        {"id": 1, "type": "TaskStateEntered", "timestamp": NOW,
         "stateEnteredEventDetails": {"name": "Load", "input": '{"whole": 1}'}},
        {"id": 2, "previousEventId": 1, "type": "LambdaFunctionScheduled", "timestamp": NOW,
         "lambdaFunctionScheduledEventDetails": {"resource": f"{FUNCTION_ARN}:live", "input": '{"part": 1}'}},
    ]
    step = fill_detail(_detail(status="RUNNING"), events).steps[0]
    assert event_sent(step) == '{"part": 1}'
    assert run_again(step, EXECUTION_ARN).qualifier == "live"

    events[1]["lambdaFunctionScheduledEventDetails"]["inputDetails"] = {"truncated": True}
    cut_short = fill_detail(_detail(status="RUNNING"), events).steps[0]
    assert "doesn't hold the event" in run_again(cut_short, EXECUTION_ARN).problem


@pytest.mark.parametrize(("parameters", "qualifier"), [
    ({"FunctionName": f"{FUNCTION_ARN}:live"}, "live"),
    ({"FunctionName": "orders-etl:7"}, "7"),
    ({"FunctionName": "orders-etl", "Qualifier": "live"}, "live"),
    ({"FunctionName": f"{FUNCTION_ARN}:$LATEST"}, ""),
    ({"FunctionName": "orders-etl"}, ""),
])
def test_it_runs_the_alias_or_version_the_step_called(parameters, qualifier):
    again = run_again(_step(parameters=json.dumps(parameters)), EXECUTION_ARN)
    assert (again.target, again.qualifier, again.problem) == ("orders-etl", qualifier, "")


def test_a_function_in_another_region_is_named_by_its_arn():
    elsewhere = FUNCTION_ARN.replace("us-east-1", "eu-west-1")
    again = run_again(_step(parameters=json.dumps({"FunctionName": f"{elsewhere}:live"})), EXECUTION_ARN)
    assert (again.target, again.qualifier) == (elsewhere, "live")


def test_why_a_step_cant_be_run_again():
    other_account = json.dumps({"FunctionName": FUNCTION_ARN.replace("123456789012", "999999999999")})
    assert "another AWS account" in run_again(_step(parameters=other_account), EXECUTION_ARN).problem
    waiting = _step(resource="lambda:invoke.waitForTaskToken", status="running")
    assert "waiting for a callback" in run_again(waiting, EXECUTION_ARN).problem
    assert run_again(_step(function=""), EXECUTION_ARN) is None


def test_an_ended_callback_step_can_be_run_and_says_its_token_is_spent():
    again = run_again(_step(resource="lambda:invoke.waitForTaskToken"), EXECUTION_ARN)
    assert again.problem == ""
    assert "task token" in again.note


def test_an_error_was_caught_when_the_flow_went_on_after_it():
    failed = _step()
    assert not was_caught(failed, [failed])
    assert was_caught(failed, [failed, _step("Cleanup", at=5)])


def test_an_error_inside_a_map_was_caught_when_the_flow_went_on_after_the_map():
    around = StepRun(name="Each", type="Map", entered=NOW - timedelta(minutes=10), id=100,
                     exited=NOW - timedelta(minutes=9))
    inside = _step(parent=100, iteration=0)
    another_item = _step(at=5, parent=100, iteration=1)
    assert not was_caught(inside, [around, inside, another_item])
    assert was_caught(inside, [around, inside, another_item, _step("Cleanup", at=90)])


def test_a_redrive_is_offered_only_when_it_comes_back_to_the_step():
    uncaught = step_event(_detail(_step()), 0, "Load", NOW)
    assert "redrive-execution" in uncaught.redrive
    assert not uncaught.was_caught
    caught = step_event(_detail(_step(), _step("Cleanup", at=5)), 0, "Load", NOW)
    assert (caught.redrive, caught.was_caught) == ("", True)


def test_a_step_that_didnt_wait_for_its_answer_doesnt_say_the_function_worked():
    sent = _step(status="ok", error="", parameters='{"FunctionName": "orders-etl", "InvocationType": "Event"}')
    assert step_event(_detail(sent, status="SUCCEEDED"), 0, "", NOW).outcome == "sent"


def test_the_invoke_tab_reads_the_event_of_the_step_its_address_names(client):  # noqa: F811
    found = _event(client, machine="order-pipeline", ref="ord-7f3a", step=4, state="LoadOrders").json()
    assert (found["function"], found["state"], found["outcome"]) == ("orders-etl", "LoadOrders", "failed")
    assert json.loads(found["event"])["order_id"] == "88219"
    assert found["error"] == "KeyError"
    assert (found["was_caught"], found["redrive"]) == (True, "")


def test_the_execution_says_which_steps_can_be_run_again(client):  # noqa: F811
    steps = {step["name"]: step for step in _execution(client, "order-pipeline", "ord-7f3a").json()["steps"]}
    assert steps["LoadOrders"]["again"]["target"] == "orders-etl"
    assert steps["ReserveStock"]["again"] is None


def test_a_step_with_nothing_to_run_or_that_moved_says_so(client):  # noqa: F811
    of = {"machine": "order-pipeline", "ref": "ord-7f3a"}
    no_function = _event(client, **of, step=2, state="ReserveStock")
    assert (no_function.status_code, no_function.json()["message"]) == (
        400, "ReserveStock didn't call a Lambda function.")
    assert "pick it again" in _event(client, **of, step=3, state="LoadOrders").json()["message"]
    assert _event(client, **of, step=99).status_code == 400
