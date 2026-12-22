"""
A state machine's Executions tab as data (src/aws_analyzer/server/sfn_executions.py and its routes, over the pure
stepfunctions/analysis/inspection.py), on fake_stepfunctions' workflows: the tab's verdict, numbers and list for a
failing, a running, an Express and an idle state machine, one execution as the inspector shows it (its verdict, its
steps with their tries, input and output, its path on the graph, the commands to copy), and how a missing state
machine or execution and bad input come back.
"""

from __future__ import annotations

import pytest
from fake_stepfunctions import clients
from fastapi.testclient import TestClient
from test_stepfunctions import NOW

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView
from aws_analyzer.stepfunctions.analysis.inspection import (
    ExecutionsSummary,
    StatusCount,
    executions_verdict,
    pretty_data,
)

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


@pytest.fixture
def client():
    core = StepFunctionsAnalyzer(region=REGION, clients=clients(NOW))
    core.max_workers = 1
    view = StepFunctionsView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"stepfunctions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _tab(client: TestClient, machine: str, **params: object):
    return client.get(f"/api/stepfunctions/executions/{machine}", params=params, headers={TOKEN_HEADER: TOKEN})


def _execution(client: TestClient, machine: str, ref: str, **params: object):
    query = {"machine": machine, "ref": ref, **params}
    return client.get("/api/stepfunctions/execution", params=query, headers={TOKEN_HEADER: TOKEN})


def _listed(client: TestClient, machine: str) -> dict[str, dict]:
    return {each["name"]: each for each in _tab(client, machine).json()["executions"]}


def test_the_tab_says_how_many_didnt_succeed_and_lists_every_execution(client):
    answer = _tab(client, "order-pipeline")
    assert answer.status_code == 200
    tab = answer.json()
    assert tab["verdict"]["tone"] == "bad"
    assert tab["verdict"]["headline"].startswith("5 of the 9 executions in the last 7 days didn't succeed")
    assert "4 failed, 1 timed out" in tab["verdict"]["detail"]
    counts = {count["status"]: count["count"] for count in tab["counts"]}
    assert counts == {"FAILED": 4, "TIMED_OUT": 1, "RUNNING": 1, "SUCCEEDED": 3}
    assert tab["total"] == 9 and tab["unsuccessful"] == 5 and tab["running"] == 1
    assert tab["source"] == "history" and not tab["truncated"]
    assert [each["name"] for each in tab["executions"]][:2] == ["ord-91c2", "ord-25a8"]


def test_a_state_machine_with_only_a_running_execution_says_so(client):
    verdict = _tab(client, "refund-approvals").json()["verdict"]
    assert verdict["headline"] == "Its one execution in the last 7 days is still running"
    assert verdict["tone"] == ""


def test_an_express_state_machine_is_read_from_its_logs(client):
    tab = _tab(client, "image-resize-express").json()
    assert tab["source"] == "logs"
    assert tab["unsuccessful"] == 1


def test_an_idle_state_machine_suggests_a_longer_window(client):
    tab = _tab(client, "kb-sync").json()
    assert tab["executions"] == []
    assert tab["verdict"]["headline"] == "No execution started in the last 7 days."


def test_a_failed_execution_says_where_and_why_and_how_to_redrive_it(client):
    listed = _listed(client, "order-pipeline")["ord-77e0"]
    answer = _execution(client, "order-pipeline", listed["arn"], started=listed["start"])
    assert answer.status_code == 200
    view = answer.json()
    verdict = view["verdict"]
    assert verdict["headline"] == "Failed at ChargeCard after 3.5s: Lambda.TooManyRequestsException"
    assert verdict["detail"] == "Rate Exceeded. charge-card returned it on the last of 3 tries."
    charge = next(step for step in view["steps"] if step["name"] == "ChargeCard")
    assert charge["status"] == "failed" and charge["function"] == "charge-card"
    assert [attempt["number"] for attempt in charge["attempts"]] == [1, 2, 3]
    assert view["retries"] == 2
    labels = [command["label"] for command in view["commands"]]
    assert labels == ["Redrive it", "Start it again", "Read its history", "Describe it"]
    assert "redrive-execution" in view["commands"][0]["command"]
    assert view["marks"]["steps"]
    assert {node["name"] for node in view["graph"]["nodes"]} >= {"ChargeCard", "LoadOrders", "OrderFailed"}
    assert view["console"].startswith("https://")


def test_a_timed_out_execution_blames_the_timeout_not_the_step(client):
    listed = _listed(client, "order-pipeline")["ord-0b17"]
    verdict = _execution(client, "order-pipeline", listed["arn"]).json()["verdict"]
    assert verdict["headline"] == "Timed out after 4m 06s, still in ResizeImage"
    assert verdict["detail"].startswith("The execution ran past its TimeoutSeconds while resize-image was running")


def test_a_succeeded_execution_names_its_slowest_step_and_its_data(client):
    listed = _listed(client, "order-pipeline")["ord-cfae"]
    view = _execution(client, "order-pipeline", listed["arn"]).json()
    assert view["verdict"]["headline"] == "Succeeded in 37s, through 10 steps"
    assert "ProcessItems took most of it" in view["verdict"]["detail"]
    assert "1 retry" in view["verdict"]["detail"]
    assert view["verdict"]["tone"] == "warn"
    assert view["input"]["text"].startswith("{\n")
    assert "Redrive it" not in [command["label"] for command in view["commands"]]


def test_a_step_names_what_it_called(client):
    view = _execution(client, "order-pipeline", "ord-7f3a").json()
    called = {step["name"]: [call["name"] for call in step["calls"]] for step in view["steps"]}
    assert called["ReserveStock"] == ["inventory"]
    assert called["LoadOrders"] == ["orders-etl"]
    assert called["IsPriority"] == []


def test_an_express_execution_offers_only_a_new_start(client):
    listed = _listed(client, "image-resize-express")["rsz-0099"]
    view = _execution(client, "image-resize-express", listed["arn"], started=listed["start"]).json()
    assert view["verdict"]["headline"].startswith("Failed at Resize")
    assert [command["label"] for command in view["commands"]] == ["Start it again"]


def test_what_isnt_there_and_bad_input_say_so(client):
    assert _tab(client, "no-such-machine").status_code == 404
    assert _tab(client, "order-pipeline", days=0).status_code == 400
    missing = "arn:aws:states:us-east-1:123456789012:execution:order-pipeline:gone"
    assert _execution(client, "order-pipeline", missing).status_code == 404
    assert client.get("/api/stepfunctions/executions/order-pipeline").status_code == 403


def test_the_tabs_verdict_has_a_sentence_for_each_case():
    def summary(**counts: int) -> ExecutionsSummary:
        statuses = [StatusCount(status, status.lower(), count) for status, count in counts.items()]
        unsuccessful = sum(count for status, count in counts.items() if status in {"FAILED", "TIMED_OUT"})
        return ExecutionsSummary(
            total=sum(counts.values()),
            counts=statuses,
            unsuccessful=unsuccessful,
            running=counts.get("RUNNING", 0),
            median=2.0,
            p95=5.0,
            longest=6.0,
            running_longest=None,
            newest_failure=None,
        )

    all_good = executions_verdict(summary(SUCCEEDED=12), days=7, truncated=False, now=NOW)
    assert all_good.headline == "All 12 executions in the last 7 days succeeded" and all_good.tone == "ok"
    newest = executions_verdict(summary(SUCCEEDED=500), days=7, truncated=True, now=NOW)
    assert newest.headline.startswith("All of the newest 500")
    rare = executions_verdict(summary(SUCCEEDED=999, FAILED=1), days=7, truncated=False, now=NOW)
    assert rare.tone == "warn"


def test_data_is_shown_pretty_and_cut_when_long():
    assert pretty_data('{"a":1}') == ('{\n  "a": 1\n}', False)
    assert pretty_data("plain words") == ("plain words", False)
    text, cut = pretty_data("x" * 100, most=10)
    assert cut and len(text) == 10
