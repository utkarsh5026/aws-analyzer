"""
The Step Functions state machine list as data (src/aws_analyzer/server/sfn_list.py and its route, over the pure
stepfunctions/analysis/listing.py), on fake_stepfunctions' workflows: the two steps, each answering the whole list,
what the first step already knows from the definitions, the numbers and tones the second adds, how long a read is
kept, and how a bad step comes back.
"""

from __future__ import annotations

import pytest
from fake_stepfunctions import clients
from fastapi.testclient import TestClient
from test_stepfunctions import NOW

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.sfn_list import MachineLister, list_json
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer, StepFunctionsView
from aws_analyzer.stepfunctions.analysis import is_failing, machine_tone, problem_rank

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


def _list(client: TestClient, **params: object):
    return client.get("/api/stepfunctions/machines", params=params, headers={TOKEN_HEADER: TOKEN})


def _by_name(listing: dict) -> dict[str, dict]:
    return {machine["name"]: machine for machine in listing["machines"]}


def test_the_first_step_lists_every_machine_with_what_its_definition_says(client):
    answer = _list(client)
    assert answer.status_code == 200
    listing = answer.json()
    assert listing["region"] == REGION and listing["steps"] == ["list"] and listing["days"] == 7
    machines = _by_name(listing)
    assert set(machines) == {"order-pipeline", "refund-approvals", "image-resize-express", "kb-sync"}
    order = machines["order-pipeline"]
    assert order["type"] == "STANDARD" and order["states"] == 10
    assert "charge-card" in order["functions"]
    assert order["started"] is None and order["monthly_cost"] is None
    refunds = machines["refund-approvals"]
    assert refunds["tone"] == "warn"
    assert refunds["headline"] == "AskManager waits for a callback with no TimeoutSeconds or HeartbeatSeconds"
    assert machines["image-resize-express"]["type"] == "EXPRESS"
    assert listing["metrics_read"] == 0 and listing["read_cost"] == 0


def test_the_numbers_step_adds_executions_failures_and_cost(client):
    _list(client)
    listing = _list(client, step="numbers").json()
    assert listing["steps"] == ["list", "numbers"]
    machines = _by_name(listing)
    order = machines["order-pipeline"]
    assert order["tone"] == "bad"
    assert order["started"] == 1239 and order["unsuccessful"] == 49
    assert order["failed"] == 42 and order["timed_out"] == 7
    assert order["failure_rate"] == pytest.approx(49 / 1239, abs=1e-3)
    assert order["monthly_cost"] == pytest.approx(1.19475)
    assert "49 of 1,239" in order["headline"]
    assert len(order["trend"]) == 7
    assert machines["kb-sync"]["tone"] == "idle" and machines["kb-sync"]["started"] == 0
    assert machines["kb-sync"]["failure_rate"] is None and machines["kb-sync"]["avg_ms"] is None
    assert machines["image-resize-express"]["tone"] == "ok"
    assert listing["metrics_read"] > 0
    assert listing["read_cost"] == pytest.approx(listing["metrics_read"] * 0.00001)


def test_the_failing_machine_ranks_first(client):
    machines = _list(client, step="numbers").json()["machines"]
    ranked = sorted(machines, key=lambda machine: machine["rank"], reverse=True)
    assert [machine["name"] for machine in ranked[:2]] == ["order-pipeline", "refund-approvals"]


def test_a_read_is_kept_until_refresh(core):
    lister = MachineLister()
    first = lister.read(core)
    again = lister.read(core)
    assert again.from_memory and not first.from_memory
    assert again.read_at == first.read_at
    assert [machine.name for machine in again.machines] == [machine.name for machine in first.machines]
    fresh = lister.read(core, refresh=True)
    assert not fresh.from_memory
    assert list_json(fresh)["steps"] == ["list"]


def test_a_step_it_doesnt_know_is_a_bad_request(client):
    answer = _list(client, step="extras")
    assert answer.status_code == 400


def test_the_list_needs_the_token(client):
    assert client.get("/api/stepfunctions/machines").status_code in {401, 403}


def test_the_tone_rules_on_their_own():
    assert not is_failing(None)
    assert machine_tone(_Machine(), None, []) == ""
    assert machine_tone(_Machine(errors={"describe": "AccessDenied"}), None, []) == "bad"
    assert machine_tone(_Machine(), None, [("warn", "something")]) == "warn"
    assert problem_rank("bad", 1, None) > problem_rank("warn", 3, None) > problem_rank("", 0, None)


class _Machine:
    def __init__(self, errors: dict[str, str] | None = None) -> None:
        self.errors = errors or {}
