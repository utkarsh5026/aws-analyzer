"""
A state machine's Start tab (src/aws_analyzer/server/sfn_start.py and its routes, over stepfunctions/start.py's
ExecutionStarter), on fake_stepfunctions' workflows: the inputs it starts from, an execution started and followed to
its end, and what comes back when one can't be started.
"""

from __future__ import annotations

import json

import pytest
from botocore.exceptions import ReadTimeoutError
from fake_stepfunctions import ORDER, clients
from fastapi.testclient import TestClient
from test_stepfunctions import NOW

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView
from aws_analyzer.stepfunctions.start import (
    MAX_INPUT_BYTES, CantStart, ExecutionStarter, readable_input, start_input, start_name,
)

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"
HEADERS = {TOKEN_HEADER: TOKEN}
START = "/api/stepfunctions/start"


@pytest.fixture
def fakes():
    return clients(NOW)


@pytest.fixture
def client(fakes):
    core = StepFunctionsAnalyzer(region=REGION, clients=fakes)
    core.max_workers = 1
    view = StepFunctionsView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"stepfunctions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _start(client: TestClient, machine: str, **body: str):
    return client.post(f"{START}/{machine}", json=body, headers=HEADERS)


def test_the_input_is_sent_as_typed_and_must_be_json_that_fits():
    assert start_input("  ") == "{}"
    assert start_input('{"price": 1.10}') == '{"price": 1.10}'
    for bad in ("{order: 1}", '{"a": NaN}', '"\ud800"', "[" * 100_000):
        with pytest.raises(CantStart, match="isn't JSON"):
            start_input(bad)
    with pytest.raises(CantStart, match="at most 262,144"):
        start_input(json.dumps("x" * MAX_INPUT_BYTES))


def test_a_name_step_functions_wouldnt_take_is_refused_before_its_sent():
    assert start_name(" ord-7f3a.again ") == "ord-7f3a.again"
    for bad in ("ord 7", "ord/7", "x" * 81):
        with pytest.raises(CantStart, match="can't be named"):
            start_name(bad)


def test_an_earlier_input_is_indented_only_when_every_value_stays_the_same():
    assert readable_input('{"a":1}') == '{\n  "a": 1\n}'
    assert readable_input('{"id":12345678901234567890}') == '{\n  "id": 12345678901234567890\n}'
    for kept in ('{"price":1.10}', '{"p":0.12345678901234567890}', "not json"):
        assert readable_input(kept) == kept


def test_the_tab_offers_the_execution_asked_for_first_with_its_whole_input(client):
    setup = client.get(f"{START}/order-pipeline", params={"execution": "ord-5d21"}, headers=HEADERS).json()
    assert setup["machine"] == "order-pipeline" and setup["keeps_history"] and setup["notes"] == []
    assert [(each["kind"], each["execution"]) for each in setup["inputs"]] == [
        ("asked", "ord-5d21"), ("failed", "ord-7f3a"), ("succeeded", "ord-25a8"), ("empty", "")]
    assert json.loads(setup["inputs"][0]["input"]) == ORDER


def test_the_execution_asked_for_isnt_offered_twice(client):
    setup = client.get(f"{START}/order-pipeline", params={"execution": "ord-7f3a"}, headers=HEADERS).json()
    assert [each["execution"] for each in setup["inputs"]] == ["ord-7f3a", "ord-25a8", ""]


def test_an_express_executions_input_comes_from_its_log(client):
    listed = client.get("/api/stepfunctions/executions/image-resize-express", headers=HEADERS).json()["executions"][0]
    params = {"execution": listed["arn"], "started": listed["start"]}
    setup = client.get(f"{START}/image-resize-express", params=params, headers=HEADERS).json()
    assert setup["inputs"][0]["kind"] == "asked" and setup["inputs"][0]["execution"] == listed["name"]
    assert json.loads(setup["inputs"][0]["input"])


def test_an_input_that_cant_be_read_is_said_and_the_tab_still_opens(client, fakes):
    fakes["stepfunctions"].denied.add("describe_execution")
    setup = client.get(f"{START}/order-pipeline", params={"execution": "ord-7f3a"}, headers=HEADERS).json()
    assert [each["kind"] for each in setup["inputs"]] == ["empty"]
    assert "Couldn't read the input of ord-7f3a (AccessDeniedException)" in setup["notes"][0]


def test_starting_one_sends_it_once_and_it_can_be_followed_to_its_end(client, fakes):
    listed = "/api/stepfunctions/executions/order-pipeline"
    assert "ord-again" not in client.get(listed, headers=HEADERS).text
    answer = _start(client, "order-pipeline", input='{"order_id": "42"}', name="ord-again")
    assert answer.status_code == 200
    started = answer.json()
    assert started["name"] == "ord-again" and not started["was_running"]
    sent = fakes["stepfunctions"].called("start_execution")
    assert sent == [{"input": '{"order_id": "42"}', "name": "ord-again",
                     "stateMachineArn": "arn:aws:states:us-east-1:123456789012:stateMachine:order-pipeline"}]
    runs = fakes["stepfunctions"].runs
    assert any(run.name == "ord-again" for run in runs)

    query = {"machine": "order-pipeline", "ref": started["arn"], "refresh": "true"}
    running = client.get("/api/stepfunctions/execution", params=query, headers=HEADERS).json()
    assert running["execution"]["status"] == "RUNNING"
    fakes["stepfunctions"].finishing = {arn: (0.0, run) for arn, (_, run) in fakes["stepfunctions"].finishing.items()}
    ended = client.get("/api/stepfunctions/execution", params=query, headers=HEADERS).json()
    assert ended["execution"]["status"] == "SUCCEEDED" and ended["steps_taken"] > 0


def test_the_executions_list_is_read_again_after_a_start(client, fakes):
    listed = "/api/stepfunctions/executions/order-pipeline"
    client.get(listed, headers=HEADERS)
    client.get(listed, headers=HEADERS)
    reads = len(fakes["stepfunctions"].called("list_executions"))
    _start(client, "order-pipeline")
    client.get(listed, headers=HEADERS)
    assert len(fakes["stepfunctions"].called("list_executions")) > reads


def test_the_overview_is_read_again_after_a_start_too(client):
    page = "/api/stepfunctions/machines/order-pipeline"
    client.get(page, headers=HEADERS)
    _start(client, "order-pipeline", name="ord-fresh")
    recent = client.get(page, headers=HEADERS).json()["recent"]
    assert "ord-fresh" in [each["name"] for each in recent]


def test_an_execution_still_running_is_never_kept(client, fakes):
    started = _start(client, "order-pipeline", name="ord-going").json()
    query = {"machine": "order-pipeline", "ref": started["arn"]}
    address = "/api/stepfunctions/execution"
    assert client.get(address, params=query, headers=HEADERS).json()["execution"]["status"] == "RUNNING"
    marks = "/api/stepfunctions/machines/order-pipeline/marks"
    by = {"by": "execution", "execution": "ord-going"}
    assert client.get(marks, params=by, headers=HEADERS).json()["execution"]["status"] == "RUNNING"
    fakes["stepfunctions"].finishing = {arn: (0.0, run) for arn, (_, run) in fakes["stepfunctions"].finishing.items()}
    assert client.get(address, params=query, headers=HEADERS).json()["execution"]["status"] == "SUCCEEDED"
    assert client.get(marks, params=by, headers=HEADERS).json()["execution"]["status"] == "SUCCEEDED"


def test_an_express_workflow_starts_too_and_is_named_without_its_id(client):
    started = _start(client, "image-resize-express", name="r-9").json()
    assert started["name"] == "r-9" and ":express:image-resize-express:r-9:" in started["arn"]


def test_a_name_thats_taken_is_a_conflict_unless_its_the_same_one_still_running(client, fakes):
    taken = _start(client, "order-pipeline", name="ord-7f3a")
    assert taken.status_code == 409 and "already had that name" in taken.json()["message"]
    same = _start(client, "order-pipeline", input=json.dumps(ORDER), name="ord-91c2")
    assert same.status_code == 200 and same.json()["was_running"]


def test_what_cant_be_started_says_why_and_sends_nothing(client, fakes):
    refused = _start(client, "order-pipeline", input="{nope}")
    assert refused.status_code == 400 and "isn't JSON" in refused.json()["message"]
    assert _start(client, "order-pipelin").status_code == 404
    assert fakes["stepfunctions"].called("start_execution") == []

    fakes["stepfunctions"].denied.add("start_execution")
    denied = _start(client, "order-pipeline")
    assert denied.status_code == 400 and "states:StartExecution" in denied.json()["message"]


def test_a_start_needs_the_pages_token(client, fakes):
    assert client.post(f"{START}/order-pipeline", json={}).status_code == 403
    assert fakes["stepfunctions"].called("start_execution") == []


def test_a_connection_that_drops_says_it_may_have_started(fakes, monkeypatch):
    def dropped(**_: object):
        raise ReadTimeoutError(endpoint_url="https://states.us-east-1.amazonaws.com")

    monkeypatch.setattr(fakes["stepfunctions"], "start_execution", dropped, raising=False)
    starter = ExecutionStarter(StepFunctionsAnalyzer(region=REGION, clients=fakes))
    with pytest.raises(CantStart, match="may have started"):
        starter.start("order-pipeline")


def test_its_own_client_never_retries():
    client = ExecutionStarter(StepFunctionsAnalyzer(region=REGION))._start_client()
    assert client.meta.config.retries["total_max_attempts"] == 1


def test_the_analyzer_and_the_view_have_no_way_to_start_one():
    for kind in (StepFunctionsAnalyzer, StepFunctionsView):
        assert not [name for name in dir(kind) if name.startswith("start")]
