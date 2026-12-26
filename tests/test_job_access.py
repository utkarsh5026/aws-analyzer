"""
The check before a single call that changes something: a Lambda invoke (Lambda's own dry run), a Step Functions
execution and a knowledge base's sync (IAM's simulator, about you and about the role that does the work), and a signed
test call to an API, through the server as the page asks them.
"""

from __future__ import annotations

import json
from collections.abc import Iterator

import boto3
import pytest
from botocore.exceptions import ClientError
from fake_stepfunctions import clients
from fastapi.testclient import TestClient
from moto import mock_aws
from test_server_api_checks import core as api_core  # noqa: F401
from test_server_kb_sync import core as kb_core, demo  # noqa: F401
from test_stepfunctions import NOW

from aws_analyzer._kit.preflight import (
    ALLOWED, BLOCKED, MISSING, NOTHING_ALLOWS, READY, REFUSED, UNKNOWN, UNSURE, PolicyAnswer, Preflight, job_access,
)
from aws_analyzer.apigateway import APIGatewayView
from aws_analyzer.bedrock_kb import BedrockKBView
from aws_analyzer.bedrock_kb.analysis.role import RoleNeed, decision_of
from aws_analyzer.bedrock_kb.analysis.sync_access import sync_role_preflight
from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.invoke_access import refused_dry_run
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView
from aws_analyzer.stepfunctions.analysis.definition import parse_state_machine
from aws_analyzer.stepfunctions.analysis.start_access import certain_states, role_run_needs
from test_lambda_functions import create

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"
ACCOUNT = "123456789012"
MACHINE = f"arn:aws:states:{REGION}:{ACCOUNT}:stateMachine:orders"
CHARGE = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:charge"


def _get(service: str, view: object, path: str, *, status: int = 200, **params: str) -> dict:
    runner = ReportRunner(Settings(region=REGION), views={service: view})
    client = TestClient(create_app(runner, TOKEN))
    answer = client.get(f"/api/{service}/{path}", params=params, headers={TOKEN_HEADER: TOKEN})
    assert answer.status_code == status, answer.text
    return answer.json()


def _allowing(core: object, *missing: tuple[str, str]) -> None:
    """
    IAM's simulator allowing everything but each (end of the principal's ARN, action).
    """
    def simulate(principal: str, actions: list[str], resource: str) -> dict[str, PolicyAnswer]:
        refused = {action for who, action in missing if principal.endswith(who)}
        return {action: PolicyAnswer(MISSING, NOTHING_ALLOWS) if action in refused else PolicyAnswer(ALLOWED)
                for action in actions}

    core._simulate = simulate


def _denied_actions(part: dict) -> list[str]:
    return [check["action"] for check in part["checks"] if check["decision"] == "denied"]


def test_a_job_is_as_allowed_as_the_worst_of_its_sides():
    you, role = Preflight(READY, "", "", []), Preflight(UNSURE, "", "", [], runs="the sync")
    assert job_access(you, None).state == READY and job_access(you, role).state == UNSURE
    assert job_access(role, Preflight(BLOCKED, "", "", [])).state == BLOCKED


@pytest.fixture
def lambdas() -> Iterator[LambdaAnalyzer]:
    """
    An analyzer on one function, whose Invoke answers what `lambdas.refusal` holds, or accepts the dry run.
    """
    with mock_aws():
        role = boto3.client("iam").create_role(RoleName="etl-role", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
        create("orders-etl", role)
        core = LambdaAnalyzer(region=REGION)
        core.refusal, core.sent = None, []

        def send(fn, payload, *, qualifier, dry_run):
            core.sent.append((fn.name, qualifier, dry_run))
            if core.refusal:
                raise ClientError({"Error": core.refusal}, "Invoke")

        core._sent = send
        yield core


def test_an_invoke_is_checked_with_a_dry_run_that_runs_nothing(lambdas):
    view = LambdaView(lambdas, mode="html", progress="off")
    path = "functions/orders-etl/invoke/access"
    allowed = _get("lambda_functions", view, path)
    assert allowed["state"] == READY and lambdas.sent == [("orders-etl", None, True)]

    lambdas.refusal = {"Code": "AccessDeniedException", "Message": "because no identity-based policy allows it"}
    refused = _get("lambda_functions", view, path, qualifier="live")
    part = refused["parts"][0]
    assert refused["state"] == BLOCKED and lambdas.sent[-1] == ("orders-etl", "live", True)
    assert part["who"] == "the user moto"
    assert json.loads(part["policy"])["Statement"][0]["Resource"].endswith(":function:orders-etl:live")
    _get("lambda_functions", view, "functions/nope/invoke/access", status=404)


def test_what_lambda_says_to_a_dry_run():
    denied = refused_dry_run("AccessDeniedException", "with an explicit deny in an identity-based policy")
    assert denied.decision == REFUSED
    assert refused_dry_run("TooManyRequestsException", "Rate exceeded").decision == UNKNOWN


def _machine(states: dict, start: str) -> dict:
    return parse_state_machine({"name": "orders", "stateMachineArn": MACHINE, "type": "STANDARD",
                                "roleArn": f"arn:aws:iam::{ACCOUNT}:role/sfn",
                                "definition": json.dumps({"StartAt": start, "States": states})})


def test_what_a_state_machines_role_needs_and_which_states_are_sure_to_run():
    machine = _machine({
        "Charge": {"Type": "Task", "Resource": CHARGE, "Next": "Save",
                   "Catch": [{"ErrorEquals": ["States.ALL"], "Next": "Tell"}]},
        "Save": {"Type": "Task", "Resource": "arn:aws:states:::dynamodb:putItem", "Next": "Big?",
                 "Parameters": {"TableName": "orders"}},
        "Big?": {"Type": "Choice", "Choices": [{"Variable": "$.n", "NumericGreaterThan": 1, "Next": "Tell"}],
                 "Default": "Again"},
        "Tell": {"Type": "Task", "Resource": "arn:aws:states:::sns:publish", "End": True,
                 "Parameters": {"TopicArn": f"arn:aws:sns:{REGION}:{ACCOUNT}:news"}},
        "Again": {"Type": "Task", "Resource": CHARGE, "Next": "Elsewhere"},
        "Elsewhere": {"Type": "Task", "Resource": CHARGE + "2", "End": True,
                      "Credentials": {"RoleArn": "arn:aws:iam::210987654321:role/theirs"}},
    }, "Charge")
    assert certain_states(machine) == {"Charge", "Save", "Big?"}
    needs = {need.action: need for need in role_run_needs(machine)}
    assert set(needs) == {"lambda:InvokeFunction", "dynamodb:PutItem", "sns:Publish"}
    assert needs["lambda:InvokeFunction"].purpose == "run charge in Charge and Again"
    assert needs["dynamodb:PutItem"].grant == f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/orders"
    assert not needs["dynamodb:PutItem"].if_missing
    assert needs["sns:Publish"].if_missing == "An execution that gets to Tell would stop there."


def test_a_machine_that_only_loops_ends_the_walk():
    assert certain_states(_machine({"A": {"Type": "Pass", "Next": "A"}}, "A")) == {"A"}


def test_an_execution_whose_role_lacks_the_last_call_is_stopped_first():
    with mock_aws():
        core = StepFunctionsAnalyzer(region=REGION, clients=clients(NOW))
        view = StepFunctionsView(core, mode="html", progress="off")
        _allowing(core)
        fine = _get("stepfunctions", view, "start-access/order-pipeline")
        assert fine["state"] == READY and [part["runs"] for part in fine["parts"]] == ["", "an execution"]

        _allowing(core, ("sfn-order-pipeline", "dynamodb:UpdateItem"))
        stopped = _get("stepfunctions", view, "start-access/order-pipeline")
        you, role = stopped["parts"]
        assert you["state"] == READY and role["who"] == "the role sfn-order-pipeline"
        assert _denied_actions(role) == ["dynamodb:UpdateItem"] and stopped["state"] != READY

        _allowing(core, ("user/moto", "states:StartExecution"))
        assert _get("stepfunctions", view, "start-access/order-pipeline")["state"] == BLOCKED


def test_a_sync_whose_role_cant_read_the_files_is_stopped_first(kb_core):  # noqa: F811
    view = BedrockKBView(kb_core, mode="html", progress="off")
    _allowing(kb_core)

    def access(kb: str) -> dict:
        source = kb_core.describe(kb).data_sources[0].id
        return _get("bedrock_kb", view, f"kbs/{kb}/sync/access", data_source=source)

    assert access("support-docs")["state"] == READY
    you, role = access("legacy-faq")["parts"]
    assert you["state"] == READY and role["state"] == BLOCKED and role["runs"] == "the sync"
    assert _denied_actions(role) == ["s3:ListBucket", "s3:GetObject"]
    assert "bucket's own policy still could" in role["checks"][0]["why"]
    _get("bedrock_kb", view, "kbs/support-docs/sync/access", status=400, data_source="NOPE")


def test_a_denial_of_the_syncs_role_isnt_fixed_by_a_policy():
    need = RoleNeed("list lake", "s3:ListBucket", "arn:aws:s3:::lake", "source:D1")
    denied = sync_role_preflight("arn:aws:iam::1:role/kb", [
        decision_of(need, {"EvaluationResults": [{"EvalDecision": "explicitDeny"}]})])
    assert denied.state == BLOCKED and denied.policy == ""
    unasked = sync_role_preflight("arn:aws:iam::1:role/kb", [])
    assert unasked is None


def _signed_route(core) -> tuple[str, str]:
    return next((api.name, route.key) for api in map(core.api, [each.id for each in core.list_apis()])
                for route in api.routes if route.auth_type == "AWS_IAM" and api.stages)


def test_a_signed_test_call_is_checked_against_iam_and_the_apis_own_policy(api_core):  # noqa: F811
    view = APIGatewayView(api_core, mode="html", progress="off")
    name, route = _signed_route(api_core)
    _allowing(api_core)
    assert _get("apigateway", view, f"api-checks/access/{name}", route=route)["state"] == READY

    _allowing(api_core, ("user/moto", "execute-api:Invoke"))
    refused = _get("apigateway", view, f"api-checks/access/{name}", route=route)
    assert refused["state"] == BLOCKED and ":execute-api:us-east-1:" in refused["parts"][0]["checks"][0]["grant"]

    def cant_ask(*_: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "SimulatePrincipalPolicy")

    api_core._simulate = cant_ask
    unsure = _get("apigateway", view, f"api-checks/access/{name}", route=route)
    assert unsure["state"] == UNSURE and "iam:SimulatePrincipalPolicy" in unsure["parts"][0]["problem"]
