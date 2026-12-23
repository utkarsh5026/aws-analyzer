"""
Watching an execution as it runs: what each step's place in the history says about where it ran, which Lambda run is
behind each try, StepFunctionsAnalyzer.follow() reading only what's new, and the live stream's samples
(server/sfn_live.py), on fake_live_execution's executions with a clock the test moves.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import boto3
import pytest
from fake_live_execution import FUNCTIONS, MACHINE, add_live, put_logs, written
from fake_stepfunctions import clients
from test_lambda_functions import create, lambda_clients
from test_lambda_functions import aws as aws
from test_lambda_functions import role as role

from aws_analyzer.lambda_functions import LambdaAnalyzer
from aws_analyzer.server.feeds import FEEDS, FeedProblem
from aws_analyzer.server.sfn_live import execution_reader
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer
from aws_analyzer.stepfunctions.analysis.live import item_label, match_runs, usual_times
from aws_analyzer.stepfunctions.models import Attempt, StepRun, TimingReport

REGION = "us-east-1"
START = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(hours=2)


class Clock:
    """
    What time it is in the test, in seconds after the executions started.
    """

    def __init__(self) -> None:
        self.seconds = 0.0

    def __call__(self) -> datetime:
        return START + timedelta(seconds=self.seconds)


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def core(role, clock):
    fakes = clients(START)
    scripts = add_live(fakes["stepfunctions"], {"ord-fine": ("retry", START), "ord-stuck": ("fails", START),
                                                "ord-crowd": ("crowd", START)}, clock)
    for name, memory in FUNCTIONS.items():
        create(name, role, MemorySize=memory)
        boto3.client("logs", region_name=REGION).create_log_group(logGroupName=f"/aws/lambda/{name}")
    put_logs(boto3.client("logs", region_name=REGION), scripts)
    logs = LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})
    return StepFunctionsAnalyzer(region=REGION, clients=fakes, lambda_core=logs)


def _follower(core, clock, name="ord-fine"):
    follower = core.follow(name, machine=MACHINE)
    follower.now = clock
    return follower


def _reader(core, clock, monkeypatch, name="ord-fine"):
    follower = _follower(core, clock, name)
    monkeypatch.setattr(core, "follow", lambda *args, **kwargs: follower)
    return execution_reader(core, name, machine=MACHINE)


def test_every_step_knows_where_it_ran(core, clock):
    clock.seconds = 600
    steps = _follower(core, clock).look().detail.steps
    by_name = {step.name: step for step in steps}
    prepare, process = by_name["Prepare"], by_name["ProcessItems"]
    assert [by_name[name].parent for name in ("ChargeCard", "ReserveStock", "PickWarehouse", "FraudCheck")] \
        == [prepare.id] * 4
    items = [step for step in steps if step.name == "ResizeImage"]
    assert sorted(step.iteration for step in items) == list(range(12))
    assert {step.parent for step in items} == {process.id} and {step.depth for step in items} == {1}
    assert by_name["NotifyCustomer"].parent == 0 and by_name["NotifyCustomer"].iteration is None


def test_a_look_reads_only_the_new_events(core, clock, monkeypatch):
    follower = _follower(core, clock)
    clock.seconds = 3
    follower.look()
    seen = max(follower.events)
    asked = []
    client = core.client
    answer = client.get_execution_history
    monkeypatch.setattr(client, "get_execution_history", lambda **p: asked.append(p) or answer(**p))
    monkeypatch.setattr(core, "timings", lambda *args, **kwargs: TimingReport(None, START, 10))
    clock.seconds = 8
    follower.look()
    assert len(asked) == 1 and asked[0]["reverseOrder"]
    assert sorted(follower.events) == list(range(1, max(follower.events) + 1)) and max(follower.events) > seen


def test_a_running_try_finds_its_lambda_run_by_when_it_started(core, clock):
    follower = _follower(core, clock)
    clock.seconds = 2.5
    look = follower.look()
    names = {step.id: step.name for step in look.detail.steps}
    how = {names[step]: way for (step, _), (_, way) in look.runs.items()}
    assert how["ValidateOrder"] == "request"
    assert how["PickWarehouse"] == how["FraudCheck"] == how["ChargeCard"] == "time"
    clock.seconds = 60
    assert {way for _, way in follower.look().runs.values()} == {"request"}


def test_a_try_lambda_had_no_room_for_has_no_run(core, clock):
    clock.seconds = 60
    look = _follower(core, clock).look()
    charge = next(step for step in look.detail.steps if step.name == "ChargeCard")
    assert (charge.id, 1) not in look.runs and (charge.id, 2) in look.runs


def test_it_settles_once_the_last_lines_are_in_and_then_reads_nothing(core, clock, monkeypatch):
    follower = _follower(core, clock)
    clock.seconds = 26
    follower.look()
    assert not follower.look().settled
    clock.seconds = 120
    done = follower.look()
    assert done.settled and done.usual.executions >= 3 and done.usual.seconds > 5
    monkeypatch.setattr(core.client, "describe_execution", None)
    assert follower.look() is done


def test_a_sample_draws_a_running_execution(core, clock, monkeypatch):
    read = _reader(core, clock, monkeypatch)
    clock.seconds = 14
    sample = read()
    assert sample["execution"]["status"] == "RUNNING" and sample["verdict"] is None and not sample["settled"]
    steps = {step["name"]: step for step in sample["steps"]}
    assert steps["Prepare"]["end"] is not None and steps["ProcessItems"]["items"] == 12
    assert steps["ReserveStock"]["calls"] == "DynamoDB updateItem stock"
    assert [steps[name]["branch"] for name in ("ChargeCard", "ReserveStock", "FraudCheck")] == [0, 1, 2]
    items = [step for step in sample["steps"] if step["name"] == "ResizeImage"]
    assert items[0]["label"] == "image-01.png"
    ahead = {state["name"]: state for state in sample["states"]}
    assert ahead["ProcessItems"]["next"] == "NotifyCustomer" and ahead["Prepare"]["inside"] == [
        "ChargeCard", "ReserveStock", "FraudCheck"]
    assert "Runtime exited" not in str(sample["runs"])


def test_a_failed_execution_ends_with_its_verdict_and_redrive_command(core, clock, monkeypatch):
    read = _reader(core, clock, monkeypatch, "ord-stuck")
    clock.seconds = 90
    sample = read()
    assert sample["verdict"]["tone"] == "bad"
    assert sample["redrive"].startswith("aws stepfunctions redrive-execution")
    process = next(step for step in sample["steps"] if step["name"] == "ProcessItems")
    assert process["status"] == "failed" and process["end"] is not None
    broken = next(step for step in sample["steps"] if step["name"] == "ResizeImage" and step["status"] == "failed")
    assert len(broken["tries"]) == 2 and f"{broken['id']}.2" in sample["runs"]
    stopped = [step for step in sample["steps"] if step["status"] == "stopped"]
    assert stopped and all(step["end"] is not None for step in stopped)


def test_nothing_new_isnt_sent_again_until_a_while_has_passed(core, clock, monkeypatch):
    clock.seconds = 14
    follower = _follower(core, clock)
    look = follower.look()
    monkeypatch.setattr(core, "follow", lambda *args, **kwargs: SimpleNamespace(look=lambda: look))
    read = execution_reader(core, "ord-fine", machine=MACHINE)
    assert read() is not None and read() is None
    look = replace(look, read_at=look.read_at + timedelta(seconds=11))
    assert read() is not None
    look = replace(look, read_at=look.read_at + timedelta(seconds=60), settled=True)
    assert read()["settled"] and read() is None


def test_a_crowded_map_fits_in_a_sample(core, clock, monkeypatch):
    read = _reader(core, clock, monkeypatch, "ord-crowd")
    clock.seconds = 200
    sample = read()
    items = [step for step in sample["steps"] if step["name"] == "ResizeImage"]
    assert len(items) == 200 and sum(len(step["tries"]) for step in items) == 203
    assert sum(len(run["lines"]) for run in sample["runs"].values()) + sample["lines_left_out"] > 200 * 7


def test_logs_that_cant_be_read_are_said(core, clock):
    boto3.client("logs", region_name=REGION).delete_log_group(logGroupName="/aws/lambda/fraud-check")
    clock.seconds = 60
    look = _follower(core, clock).look()
    assert "fraud-check" in look.notes and look.runs


def _step(id_, attempts, function="f", data=""):
    return StepRun("S", "Task", START, function=function, attempts=attempts, id=id_, input=data)


def _run(request_id, seconds, *says):
    return SimpleNamespace(request_id=request_id, start=START + timedelta(seconds=seconds),
                           events=[SimpleNamespace(message=text) for text in says])


def test_runs_are_never_shared_between_tries():
    tries = [_step(1, [Attempt(START, request_id="a")]), _step(2, [Attempt(START)]), _step(3, [Attempt(START)])]
    matched = match_runs(tries, {"f": [_run("a", 0.1), _run("b", 0.2)]})
    assert matched[1, 1][0].request_id == "a" and matched[2, 1][0].request_id == "b" and (3, 1) not in matched


def test_runs_that_began_together_are_told_apart_by_the_item_they_name():
    tries = [_step(1, [Attempt(START)], data='{"key": "in/image-1.png"}'),
             _step(2, [Attempt(START)], data='{"key": "in/image-2.png"}'),
             _step(3, [Attempt(START)], data='{"key": "in/image-3.png"}')]
    runs = [_run("b", 0.1, "reading image-2.png"), _run("c", 0.2, "hello"), _run("a", 0.3, "reading image-1.png")]
    matched = match_runs(tries, {"f": runs})
    assert {key[0]: (run.request_id, how) for key, (run, how) in matched.items()} == {
        1: ("a", "item"), 2: ("b", "item"), 3: ("c", "time")}


def test_item_labels_name_the_item():
    assert item_label('{"key": "in/image-07.png", "size": 3}') == "image-07.png"
    assert item_label('"s3://b/x.csv"') == "x.csv" and item_label("7") == "7"
    assert item_label("[1, 2]") == "" and item_label("") == "" and item_label('{"a": true}') == ""


def test_too_few_executions_give_no_usual_time():
    assert usual_times(TimingReport(None, START, 10)).seconds is None


def test_the_feed_checks_what_its_asked_for(core):
    feed = FEEDS["stepfunctions", "execution"]
    with pytest.raises(FeedProblem):
        feed.make(core, {"machine": MACHINE, "ref": "ord-fine", "started": "yesterday"})


def test_events_are_numbered_by_time():
    events = written("fails", START).numbered()
    assert [event["id"] for event in events] == list(range(1, len(events) + 1))
    assert all(event.get("previousEventId", 0) < event["id"] for event in events)
