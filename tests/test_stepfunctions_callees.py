"""
What a state machine's states call (stepfunctions/analysis/callees.py): the thing each service's call names, one chosen
at run time, one in another region or account, and what an execution's history says was really called.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from aws_analyzer.stepfunctions.analysis import (
    callees_of, located, machine_callees, parse_state_machine, state_callees, step_callees,
)
from aws_analyzer.stepfunctions.analysis.layout import kind_text
from aws_analyzer.stepfunctions.models import Attempt, StateMachine, StepRun

HOME = "arn:aws:states:us-east-1:123456789012:stateMachine:orders"
STARTED = "arn:aws:states:us-east-1:123456789012:execution:refunds:r-1"
NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)


def one(resource: str, parameters: object):
    (callee,) = callees_of(resource, parameters)
    return callee


def machine_of(states: dict[str, dict]) -> StateMachine:
    definition = {"StartAt": next(iter(states)), "States": states}
    return parse_state_machine({"name": "orders", "stateMachineArn": HOME, "definition": json.dumps(definition)})


@pytest.mark.parametrize(("integration", "parameters", "kind", "name"), [
    ("lambda:invoke", {"FunctionName": "arn:aws:lambda:us-east-1:1:function:etl:live"}, "function", "etl"),
    ("states:startExecution.sync:2", {"StateMachineArn": HOME}, "state_machine", "orders"),
    ("dynamodb:updateItem", {"TableName": "inventory"}, "table", "inventory"),
    ("dynamodb:getItem", {"TableName": "arn:aws:dynamodb:us-east-1:1:table/orders/index/day"}, "table", "orders"),
    ("aws-sdk:dynamodb:batchGetItem", {"RequestItems": {"orders": {}}}, "table", "orders"),
    ("aws-sdk:dynamodb:transactWriteItems", {"TransactItems": [{"Put": {"TableName": "orders"}}]}, "table", "orders"),
    ("sqs:sendMessage", {"QueueUrl": "https://sqs.us-east-1.amazonaws.com/1/jobs"}, "queue", "jobs"),
    ("sns:publish", {"TopicArn": "arn:aws:sns:us-east-1:1:updates"}, "topic", "updates"),
    ("events:putEvents", {"Entries": [{"EventBusName": "arn:aws:events:us-east-1:1:event-bus/shop"}]}, "bus", "shop"),
    ("aws-sdk:eventbridge:enableRule", {"Name": "nightly"}, "rule", "nightly"),
    ("aws-sdk:s3:getObject", {"Bucket": "acme-raw", "Key": "a"}, "bucket", "acme-raw"),
    ("athena:startQueryExecution.sync", {"WorkGroup": "primary"}, "workgroup", "primary"),
    ("glue:startJobRun.sync", {"JobName": "nightly"}, "job", "nightly"),
    ("aws-sdk:glue:startCrawler", {"Name": "raw"}, "crawler", "raw"),
    ("sagemaker:createTrainingJob.sync", {"TrainingJobName": "churn"}, "training_job", "churn"),
    ("aws-sdk:sagemakerruntime:invokeEndpoint", {"EndpointName": "churn"}, "endpoint", "churn"),
    ("aws-sdk:bedrockagent:startIngestionJob", {"KnowledgeBaseId": "KB1"}, "kb", "KB1"),
    ("bedrock:invokeModel", {"ModelId": "arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-pro-v1:0"}, "model",
     "amazon.nova-pro-v1:0"),
    ("apigateway:invoke", {"ApiEndpoint": "a1b2.execute-api.us-east-1.amazonaws.com"}, "api", "a1b2"),
    ("ecs:runTask.sync", {"Cluster": "arn:aws:ecs:us-east-1:1:cluster/web"}, "cluster", "web"),
    ("batch:submitJob.sync", {"JobQueue": "arn:aws:batch:us-east-1:1:job-queue/spot"}, "job_queue", "spot"),
    ("aws-sdk:secretsmanager:getSecretValue",
     {"SecretId": "arn:aws:secretsmanager:us-east-1:1:secret:stripe-key-a1B2c3"}, "secret", "stripe-key"),
    ("http:invoke", {"ApiEndpoint": "https://api.stripe.com/v1/refunds"}, "http", "api.stripe.com"),
])
def test_a_call_names_the_thing_it_reaches(integration, parameters, kind, name):
    callee = one(f"arn:aws:states:::{integration}", parameters)
    assert (callee.kind, callee.name, callee.chosen_by) == (kind, name, "")
    assert one(integration, parameters) == callee, "history writes the same call without the ARN's start"


def test_functions_and_activities_named_by_the_resource_itself():
    function = one("arn:aws:lambda:us-east-1:1:function:etl", {})
    activity = one("arn:aws:states:us-east-1:1:activity:approve", {})
    assert (function.kind, function.name) == ("function", "etl")
    assert (activity.kind, activity.name) == ("activity", "approve")


def test_a_target_chosen_at_run_time_says_what_chooses_it():
    path = one("arn:aws:states:::dynamodb:getItem", {"TableName.$": "$.table"})
    jsonata = one("arn:aws:states:::lambda:invoke", {"FunctionName": "{% $states.input.fn %}"})
    assert (path.name, path.chosen_by) == ("", "$.table")
    assert (jsonata.name, jsonata.chosen_by) == ("", "$states.input.fn")
    machine = machine_of({"Run": {"Type": "Task", "Resource": "arn:aws:states:::lambda:invoke",
                                  "Arguments": {"FunctionName": "{% $states.input.fn %}"}, "End": True}})
    assert machine.functions == [], "an expression isn't a function's name"


def test_a_call_that_names_nothing_still_names_its_service():
    known, unknown = one("aws-sdk:dynamodb:listTables", {}), one("aws-sdk:textract:detectDocumentText", None)
    assert (known.title, known.kind, known.action) == ("DynamoDB", "", "listTables")
    assert unknown.title == "textract"
    assert callees_of("", {}) == []


def test_a_map_reads_from_and_writes_to_buckets():
    body = {"Type": "Map", "ItemReader": {"Resource": "arn:aws:states:::s3:getObject", "Parameters": {"Bucket": "in"}},
            "ResultWriter": {"Resource": "arn:aws:states:::s3:putObject", "Parameters": {"Bucket": "out"}}}
    assert [callee.name for callee in state_callees(body)] == ["in", "out"]


def test_where_a_callee_is_decides_its_console_page():
    here, far, other = located(
        callees_of("glue:startJobRun", {"JobName": "a b"})
        + callees_of("sns:publish", {"TopicArn": "arn:aws:sns:eu-west-1:123456789012:t"})
        + callees_of("sns:publish", {"TopicArn": "arn:aws:sns:us-east-1:999999999999:t"}), HOME)
    assert (here.elsewhere, here.console) == (
        "", "https://us-east-1.console.aws.amazon.com/gluestudio/home?region=us-east-1#/editor/job/a%20b/runs")
    assert (far.elsewhere, far.console) == (
        "eu-west-1", "https://eu-west-1.console.aws.amazon.com/sns/v3/home?region=eu-west-1"
                     "#/topic/arn:aws:sns:eu-west-1:123456789012:t")
    assert (other.elsewhere, other.console) == ("account 999999999999", "")


def test_a_thing_two_states_call_is_listed_once():
    table = {"Type": "Task", "Parameters": {"TableName": "orders"}}
    found = machine_callees(machine_of({
        "Read": {**table, "Resource": "arn:aws:states:::dynamodb:getItem", "Next": "Write"},
        "Write": {**table, "Resource": "arn:aws:states:::dynamodb:putItem", "End": True}}))
    assert [(item.callee.name, item.actions, item.states) for item in found] == [
        ("orders", ["getItem", "putItem"], ["Read", "Write"])]


def test_a_step_says_what_was_really_called():
    state = machine_of({"Read": {"Type": "Task", "Resource": "arn:aws:states:::dynamodb:getItem",
                                 "Parameters": {"TableName.$": "$.table"}, "End": True}}).state("Read")
    step = StepRun("Read", "Task", NOW, resource="dynamodb:getItem", parameters='{"TableName": "orders-eu"}')
    assert [callee.name for callee in step_callees(step, state)] == ["orders-eu"]
    unlogged = StepRun("Read", "Task", NOW, resource="dynamodb:getItem")
    assert [callee.chosen_by for callee in step_callees(unlogged, state)] == ["$.table"]


@pytest.mark.parametrize("ended", [{"output": json.dumps({"ExecutionArn": STARTED})},
                                   {"cause": json.dumps({"ExecutionArn": STARTED, "Status": "FAILED"})}])
def test_a_step_that_started_a_state_machine_carries_its_execution(ended):
    step = StepRun("Refund", "Task", NOW, resource="states:startExecution.sync", attempts=[Attempt(NOW, **ended)],
                   parameters=json.dumps({"StateMachineArn": HOME.replace("orders", "refunds")}))
    (callee,) = step_callees(step, None)
    assert (callee.name, callee.execution) == ("refunds", STARTED)


def test_the_second_sync_version_isnt_read_as_the_action():
    machine = machine_of({"Refund": {"Type": "Task", "Resource": "arn:aws:states:::states:startExecution.sync:2",
                                     "Parameters": {"StateMachineArn": HOME}, "End": True}})
    assert kind_text(machine.states[0]) == "Step Functions: StartExecution (run)"
