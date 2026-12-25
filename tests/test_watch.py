"""
Watch (src/aws_analyzer/server/watch/): what a function's and a queue's last minutes are said to mean, when something
started failing and when it recovered, which metrics go in one call, the file that keeps what's watched, the watcher
on moto, a made-up service that only names its numbers, and the routes the page calls.
"""

from __future__ import annotations

import json
import stat
import time
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any

import boto3
import fake_apigateway
import fake_ecs
import pytest
from botocore.client import BaseClient
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.apigateway import Api, ErrorGroup, Stage
from aws_analyzer.dynamodb import IndexInfo, TableInfo
from aws_analyzer.ecs import Deployment, ECSAnalyzer, EcsService, EcsTask, ServiceEvent, ServiceFacts, TaskContainer
from aws_analyzer.messaging import MessagingAnalyzer, MessagingView
from aws_analyzer.messaging.models import Queue
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.watch import api_kind, ecs_kind, lambda_kind, machine_kind, queue_kind, table_kind
from aws_analyzer.server.watch.alerts import RECOVERED, STARTED, Known, next_known
from aws_analyzer.server.watch.counting import check_counted
from aws_analyzer.server.watch.kinds import NotFound, WatchKind, built_in_kinds
from aws_analyzer.server.watch.model import (
    BAD, CHART_MINUTES, OK, QUIET, READING, UNREAD, WARN, Event, Found, Mark, Metric, Reading, Seen, Tile, Wait, Watch,
)
from aws_analyzer.server.watch.planner import METRICS_PER_CALL, by_minute, chart_window, plan_batches, watching_cost
from aws_analyzer.server.watch.sets import MOST_SETS, SetShelf, WatchSet
from aws_analyzer.server.watch.store import WatchStore
from aws_analyzer.server.watch.story import Clock, failing_since, story
from aws_analyzer.server.watch.waits import TOLD, Checked
from aws_analyzer.server.watch.watcher import MOST_WATCHES, TooMany, Watcher
from aws_analyzer.stepfunctions import Execution, FailureGroup, StateMachine, StepFunctionsAnalyzer, StepFunctionsView
from fake_stepfunctions import clients, machine_arn
from fake_watch import fail_order_pipeline, put_services, seed_minutes
from test_lambda_functions import create, put_logs

NOW = datetime.now(timezone.utc).replace(microsecond=0)
TOKEN = "t0ken-for-tests"
REGION = "us-east-1"


def hour(**last: float) -> list[float | None]:
    """
    An hour of a metric with nothing in it but the minutes named: hour(m0=4, m3=2) is 4 now and 2 three minutes ago.
    """
    values: list[float | None] = [None] * CHART_MINUTES
    for minute, value in last.items():
        values[-1 - int(minute[1:])] = value
    return values


def function(name: str = "etl", timeout: int = 60, deployed: datetime | None = None) -> Found:
    return Found(name, REGION, SimpleNamespace(name=name, timeout=timeout, last_modified=deployed))


def judged(cause: Any = None, found: Found | None = None, **series: list[float | None]):
    return lambda_kind.judge(Seen(found or function(), NOW, series, cause=cause), "etl")


def test_a_function_that_fails_says_how_many_calls_and_leads_to_the_cause():
    cause = SimpleNamespace(kind="KeyError", message="'customer_id'", first=NOW - timedelta(minutes=4))
    reading = judged([cause], function(deployed=NOW - timedelta(minutes=6)), calls=hour(m0=10, m1=11), failed=hour(m0=6, m1=5))
    assert reading.state == BAD
    assert reading.says == "Failing: 11 of the last 21 calls"
    assert reading.more == "KeyError: 'customer_id'. It began 2 minutes after the last deploy"
    assert reading.links[0].label == "See the cause"
    assert reading.links[0].href == "#/lambda_functions/@function/etl?tab=errors"


def test_a_function_called_once_that_failed_is_failing():
    assert judged(calls=hour(m2=1), failed=hour(m2=1)).says == "Failing: the last call"
    assert judged(calls=hour(m2=4), failed=hour(m2=4)).says == "Failing: all of the last 4 calls"


def test_a_few_failures_are_a_warning_and_clean_calls_after_them_are_back_to_normal():
    few = judged(calls=hour(m0=2, m3=90), failed=hour(m3=2))
    assert (few.state, few.says) == (WARN, "2 of the last 92 calls failed")
    back = judged(calls=hour(m0=12, m3=20), failed=hour(m3=20))
    assert (back.state, back.more) == (OK, "Back to normal: the last 12 calls worked")


def test_a_function_turned_away_slow_quiet_and_fine():
    assert judged(calls=hour(m0=9), throttled=hour(m0=3)).says == "3 calls turned away"
    slow = judged(calls=hour(m0=9), longest=hour(m0=57_000))
    assert (slow.state, slow.more) == (WARN, "A run took 57s of the 1m 00s it's allowed")
    assert judged().state == QUIET
    assert judged(calls=hour(m0=9, m50=9), failed=hour(m50=2)).more == "18 calls in the last hour, 2 failed"
    fine = judged(calls=hour(m0=9, m30=1))
    assert (fine.state, fine.more) == (OK, "10 calls in the last hour, none failed")


def queue_seen(counts: list[int], *, dead: list[int] | None = None, sources: list[str] | None = None,
               **series: list[float | None]) -> Seen:
    """
    A queue looked at every 30 seconds, holding `counts` at each look, its dead-letter queue `dead`.
    """
    start = NOW - timedelta(seconds=30 * (len(counts) - 1))
    looks = []
    for place, count in enumerate(counts):
        queue = Queue("orders", "https://sqs/orders", visible=count)
        look = queue_kind.QueueLook(queue, dead[place] if dead else None)
        looks.append((start + timedelta(seconds=30 * place), look))
    thing = queue_kind.QueueThing(Queue("orders", "https://sqs/orders"), sources or [], "url", "orders-dlq")
    return Seen(Found("orders", REGION, thing), NOW, series, looks)


def test_a_queue_that_empties_says_when():
    reading = queue_kind.judge(queue_seen([400, 300, 200]), "orders")
    assert (reading.state, reading.says) == (OK, "Empty in about 1 minute")
    assert reading.chart.values[-2:] == [400, 200]


def test_a_queue_that_falls_behind_is_bad_only_once_its_messages_get_old():
    growing = queue_kind.judge(queue_seen([100, 150, 200], waiting=hour(m14=20), oldest=hour(m1=40)), "orders")
    assert (growing.state, growing.says) == (WARN, "Growing")
    assert growing.more == "200 messages waiting, the oldest for 40 seconds. About 100 more a minute"
    behind = queue_kind.judge(queue_seen([100, 150, 200], waiting=hour(m14=20), oldest=hour(m1=900)), "orders")
    assert (behind.state, behind.says) == (BAD, "Falling behind")


def test_messages_that_just_failed_are_bad_and_old_ones_are_only_said():
    failed = queue_kind.judge(queue_seen([0, 0], dead=[2, 5]), "orders")
    assert (failed.state, failed.says) == (BAD, "3 messages failed")
    assert failed.links[0].href == "#/messaging/@queue/orders-dlq"
    old = queue_kind.judge(queue_seen([0, 0], dead=[2, 2], arrived=hour(m5=9)), "orders")
    assert (old.state, old.more) == (OK, "9 messages arrived in the last hour. 2 older failures in orders-dlq")


def test_a_dead_letter_queue_is_bad_as_soon_as_it_holds_something():
    assert queue_kind.judge(queue_seen([0], sources=["orders"]), "orders-dlq").says == "Empty"
    held = queue_kind.judge(queue_seen([2], sources=["orders"], oldest=hour(m1=7200)), "orders-dlq")
    assert (held.state, held.says) == (BAD, "2 failed messages")
    assert held.more == "From orders. The oldest has been waiting 2 hours"


def test_a_queue_nobody_reads_and_one_about_to_expire():
    stuck = queue_kind.judge(queue_seen([50, 50], oldest=hour(m1=9000)), "orders")
    assert (stuck.state, stuck.says) == (WARN, "Not moving")
    expiring = queue_kind.judge(queue_seen([50, 50], oldest=hour(m1=340_000)), "orders")
    assert (expiring.state, expiring.says) == (BAD, "About to lose messages")


def execution(status: str, ago: timedelta, took: timedelta = timedelta(minutes=4)) -> Execution:
    """
    One that ended `ago` after running for `took`, or that started `ago` and still runs.
    """
    if status == "RUNNING":
        return Execution("arn", "run", "nightly", status, start=NOW - ago)
    return Execution("arn", "run", "nightly", status, start=NOW - ago - took, stop=NOW - ago)


def machine_judged(*newest: Execution, kind: str = "STANDARD", cause: Any = None, **series: list[float | None]):
    machine = StateMachine("nightly", machine_arn("nightly"), type=kind)
    looks = [(NOW, list(newest))]
    return machine_kind.judge(Seen(Found("nightly", REGION, machine), NOW, series, looks, cause), "nightly")


HOURS = timedelta(hours=1)
KEY_ERROR = FailureGroup("LoadOrders", "KeyError", cause="{\"errorType\": \"KeyError\", \"errorMessage\": \"'customer_id'\"}")


def test_a_nightly_run_that_failed_hours_ago_is_still_failing_and_says_where():
    reading = machine_judged(execution("FAILED", 5 * HOURS), execution("SUCCEEDED", 29 * HOURS), cause=[KEY_ERROR])
    assert (reading.state, reading.says) == (BAD, "Failing: the last execution")
    assert reading.more == "Stopped at LoadOrders: KeyError: 'customer_id'. The last one ended 5h ago"
    assert reading.links[0].href == "#/stepfunctions/@machine/nightly?tab=failures"
    twice = machine_judged(execution("TIMED_OUT", 5 * HOURS), execution("FAILED", 29 * HOURS), execution("SUCCEEDED", 50 * HOURS))
    assert twice.says == "Failing: the last 2 executions"
    assert (twice.began.at, twice.began.is_older) == (NOW - 29 * HOURS, False)
    assert machine_judged(execution("FAILED", 5 * HOURS)).began.is_older


def test_a_state_machine_is_fine_once_one_works_and_one_stopped_by_hand_isnt_a_failure():
    fine = machine_judged(execution("ABORTED", HOURS), execution("SUCCEEDED", 2 * HOURS), execution("FAILED", 9 * HOURS))
    assert (fine.state, fine.says, fine.more) == (OK, "Fine", "The last one worked 2h ago, in 4m 00s")
    running = machine_judged(execution("RUNNING", HOURS / 60), execution("FAILED", 5 * HOURS))
    assert running.state == BAD


def test_a_state_machine_running_quiet_or_unused_for_weeks():
    waiting = machine_judged(execution("RUNNING", 48 * HOURS))
    assert (waiting.state, waiting.says, waiting.more) == (OK, "Running 1 now", "Started 2d ago")
    old = machine_judged(execution("FAILED", 480 * HOURS))
    assert (old.state, old.more) == (QUIET, "The last one failed 20d ago, in 4m 00s")
    assert machine_judged().more == "No executions in the last 60 minutes"


def test_an_execution_that_runs_far_longer_than_the_others_is_a_warning():
    worked = [execution("SUCCEEDED", hours * HOURS) for hours in (3, 6, 9)]
    stuck = machine_judged(execution("RUNNING", 2 * HOURS), *worked)
    assert (stuck.state, stuck.more) == (WARN, "One has run for 2h 00m; the longest that worked took 4m 00s")
    assert machine_judged(execution("RUNNING", HOURS / 10), *worked).state == OK


def test_a_busy_state_machine_is_judged_by_the_share_that_failed():
    failing = machine_judged(execution("SUCCEEDED", HOURS / 60), worked=hour(m0=20, m2=20), failed=hour(m1=5), timed_out=hour(m0=3))
    assert (failing.state, failing.says) == (BAD, "Failing: 8 of the last 48 executions")
    few = machine_judged(execution("FAILED", HOURS / 60), worked=hour(m0=4, m2=200), failed=hour(m1=2))
    assert (few.state, few.says) == (WARN, "2 of the last 206 executions failed")
    calm = machine_judged(kind="EXPRESS", worked=hour(m0=20, m2=20))
    assert (calm.state, calm.more) == (OK, "40 executions in the last hour, none failed")
    express = machine_judged(kind="EXPRESS", failed=hour(m1=1))
    assert (express.state, express.says) == (BAD, "Failing: the last execution")
    assert machine_judged(kind="EXPRESS", throttled=hour(m1=4)).says == "Held back by Step Functions"


def test_a_failure_is_told_once_and_a_recovery_only_after_two_calm_readings():
    told, known = [], Known()
    for state in (OK, BAD, BAD, OK, BAD, OK, WARN, OK):
        known, news = next_known(known, state, NOW)
        told.append(news)
    assert told == ["", STARTED, "", "", "", "", RECOVERED, ""]


def test_what_was_failing_when_added_isnt_news_and_a_failed_read_changes_nothing():
    known, news = next_known(Known(), READING, NOW)
    assert (known, news) == (Known(), "")
    known, news = next_known(known, BAD, NOW)
    assert known.is_failing and known.since == NOW and news == ""
    assert next_known(known, UNREAD, NOW) == (known, "")


def test_every_things_metrics_go_in_one_call_per_region():
    metrics = [Metric("calls", "AWS/Lambda", "Invocations", {"FunctionName": "etl"})] * 4
    batches = plan_batches([("a", "us-east-1", metrics), ("b", "eu-west-1", metrics), ("c", "us-east-1", metrics)])
    assert [(batch.region, len(batch.asked)) for batch in batches] == [("us-east-1", 8), ("eu-west-1", 4)]
    assert [query["Id"] for query in batches[1].queries()] == ["m0", "m1", "m2", "m3"]
    many = plan_batches([(str(place), "us-east-1", metrics) for place in range(200)])
    assert [len(batch.asked) for batch in many] == [METRICS_PER_CALL, 300]


def test_the_chart_is_the_last_hour_a_value_a_minute():
    since, until = chart_window(NOW)
    assert until - since == timedelta(minutes=CHART_MINUTES) and since <= NOW < until
    values = by_minute({until - timedelta(minutes=1): 3.0, since: 1.0, since - timedelta(minutes=1): 9.0}, since)
    assert (values[0], values[-1], values.count(None)) == (1.0, 3.0, CHART_MINUTES - 2)
    assert watching_cost(4, 8) == pytest.approx(0.0192)


def test_whats_watched_is_kept_by_account_and_region(tmp_path):
    path = tmp_path / "watch" / "watches.json"
    here, there = WatchStore(path, "default|us-east-1"), WatchStore(path, "prod|eu-west-1")
    assert here.load() == []
    here.save([Watch("function", "etl"), Watch("queue", "orders")])
    there.save([Watch("function", "other")])
    assert here.load() == [Watch("function", "etl"), Watch("queue", "orders")]
    assert there.load() == [Watch("function", "other")]
    assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_a_file_that_isnt_watches_is_an_empty_wall(tmp_path):
    path = tmp_path / "watches.json"
    path.write_text("not json")
    assert WatchStore(path, "here").load() == []
    path.write_text(json.dumps({"here": [{"kind": 1}, "x", {"kind": "queue", "name": "orders"}]}))
    assert WatchStore(path, "here").load() == [Watch("queue", "orders")]
    assert WatchStore(None, "here").save([]) is False


def put_minutes(name: str, dimension: str, thing: str, values: dict[int, float]) -> None:
    namespace = "AWS/SQS" if dimension == "QueueName" else "AWS/Lambda"
    data = [{"MetricName": name, "Dimensions": [{"Name": dimension, "Value": thing}], "Value": value,
             "Timestamp": datetime.now(timezone.utc) - timedelta(minutes=minute)} for minute, value in values.items()]
    boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace=namespace, MetricData=data)


@pytest.fixture
def account():
    """
    An account in moto with a failing function (etl) and a queue (orders) with a dead-letter queue.
    """
    with mock_aws():
        iam = boto3.client("iam", region_name=REGION)
        create("etl", iam.create_role(RoleName="etl", AssumeRolePolicyDocument="{}")["Role"]["Arn"])
        put_minutes("Invocations", "FunctionName", "etl", {1: 10, 2: 10, 30: 5})
        put_minutes("Errors", "FunctionName", "etl", {1: 4})
        put_logs("/aws/lambda/etl", [(datetime.now(timezone.utc) - timedelta(minutes=1), "[ERROR] KeyError: 'customer_id'")])
        sqs = boto3.client("sqs", region_name=REGION)
        dead = sqs.create_queue(QueueName="orders-dlq")["QueueUrl"]
        arn = sqs.get_queue_attributes(QueueUrl=dead, AttributeNames=["QueueArn"])["Attributes"]["QueueArn"]
        redrive = json.dumps({"deadLetterTargetArn": arn, "maxReceiveCount": 3})
        orders = sqs.create_queue(QueueName="orders", Attributes={"RedrivePolicy": redrive})["QueueUrl"]
        sqs.send_message(QueueUrl=orders, MessageBody="one")
        yield SimpleNamespace(sqs=sqs, orders=orders, dead=dead)


def runner_here() -> ReportRunner:
    messaging = MessagingView(MessagingAnalyzer(region=REGION), mode="html", progress="off")
    return ReportRunner(Settings(region=REGION), views={"messaging": messaging})


def watcher_here(path=None, **options) -> Watcher:
    return Watcher(runner_here(), WatchStore(path, "here"), starts=False, **options)


def test_a_function_and_a_queue_are_read_together(account, tmp_path):
    watcher = watcher_here(tmp_path / "watches.json")
    watcher.add("function", "etl")
    watcher.add("queue", "orders")
    assert [tile.reading.state for tile in watcher.wall().tiles] == [READING, READING]
    watcher.read()
    wall = watcher.wall()
    etl, orders = wall.tiles
    assert (etl.reading.state, etl.reading.says) == (BAD, "Failing: 4 of the last 20 calls")
    assert "customer_id" in etl.reading.more
    assert (orders.reading.state, orders.reading.says) == (OK, "Keeping up")
    assert wall.cost == pytest.approx(watching_cost(8, 8)) and not wall.problem and not wall.events
    again = watcher_here(tmp_path / "watches.json")
    assert [tile.name for tile in again.wall().tiles] == ["etl", "orders"]


def test_the_first_read_asks_for_metrics_on_a_computer_that_just_started(account, monkeypatch):
    """
    time.monotonic() counts from when the computer started, so it can be less than a minute.
    """
    started = time.monotonic()
    clock = time.monotonic
    monkeypatch.setattr(time, "monotonic", lambda: clock() - started + 5)
    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.read()
    assert watcher.wall().tiles[0].reading.state == BAD


def test_a_message_that_fails_is_news_and_so_is_its_recovery(account):
    watcher = watcher_here()
    watcher.add("queue", "orders-dlq")
    watcher.read()
    account.sqs.send_message(QueueUrl=account.dead, MessageBody="failed")
    watcher.read()
    watcher.read()
    account.sqs.purge_queue(QueueUrl=account.dead)
    watcher.read()
    watcher.read()
    assert [(event.what, event.shown) for event in watcher.wall().events] == [(STARTED, "orders-dlq"),
                                                                              (RECOVERED, "orders-dlq")]


@pytest.fixture
def machines(account):
    """
    A watcher over acme's fake state machines, with CloudWatch in moto.
    """
    now = datetime.now(timezone.utc).replace(microsecond=0)
    fakes = clients(now)
    view = StepFunctionsView(StepFunctionsAnalyzer(region=REGION, clients=fakes), mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"stepfunctions": view})
    return SimpleNamespace(watcher=Watcher(runner, WatchStore(None, "here"), starts=False), now=now,
                           states=fakes["stepfunctions"])


def test_a_state_machine_that_starts_failing_is_news_with_the_state_it_stopped_at(machines):
    watcher, states = machines.watcher, machines.states
    watcher.add("state machine", "order-pipeline")
    watcher.read()
    calm = watcher.wall().tiles[0]
    assert (calm.reading.state, calm.reading.says) == (OK, "Running 1 now")
    assert calm.href == "#/stepfunctions/@machine/order-pipeline"
    fail_order_pipeline(states, machines.now)
    watcher._held["state machine|order-pipeline"].metrics_at -= 60
    watcher.read()
    reading = watcher.wall().tiles[0].reading
    assert (reading.state, reading.says) == (BAD, "Failing: the last execution")
    assert reading.more.startswith("Stopped at LoadOrders: KeyError: 'customer_id'. The last one ended ")
    assert [event.what for event in watcher.wall().events] == [STARTED]
    assert not states.called("start_execution")


def test_an_express_state_machine_is_read_without_listing_executions(machines):
    machines.watcher.add("state machine", "image-resize-express")
    boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace="AWS/States", MetricData=[
        {"MetricName": "ExecutionsFailed", "Value": 4, "Timestamp": datetime.now(timezone.utc) - timedelta(minutes=1),
         "Dimensions": [{"Name": "StateMachineArn", "Value": machine_arn("image-resize-express")}]}])
    machines.watcher.read()
    reading = machines.watcher.wall().tiles[0].reading
    assert reading.says == "Failing: all of the last 4 executions"
    assert not machines.states.called("list_executions")


def test_a_state_machine_that_isnt_there_or_was_deleted_says_so(machines):
    with pytest.raises(NotFound, match="no state machine nope"):
        machines.watcher.add("state machine", "nope")
    with pytest.raises(NotFound, match="no state machine arn"):
        machines.watcher.add("state machine", machine_arn("gone"))


def test_a_function_by_name_and_by_arn_is_watched_once(account):
    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.add("function", watcher._held["function|etl"].found.thing.arn)
    assert [tile.id for tile in watcher.wall().tiles] == ["function|etl"]


def test_metrics_nobody_may_read_are_said_on_the_tile(account):
    from botocore.exceptions import ClientError

    def refuse(**asked):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "GetMetricData")

    watcher = watcher_here()
    watcher._clients[REGION] = SimpleNamespace(get_metric_data=refuse)
    watcher.add("function", "etl")
    watcher.read()
    reading = watcher.wall().tiles[0].reading
    assert (reading.state, reading.more) == (UNREAD, "AWS refused it (AccessDenied): no")


def test_a_thing_that_isnt_there_and_one_too_many_are_refused(account):
    watcher = watcher_here()
    with pytest.raises(NotFound, match="no function nope"):
        watcher.add("function", "nope")
    with pytest.raises(NotFound, match="no queue nope"):
        watcher.add("queue", "nope")
    with pytest.raises(NotFound, match="can't be watched"):
        watcher.add("bucket", "acme")
    watcher._held = {str(place): None for place in range(MOST_WATCHES)}
    with pytest.raises(TooMany):
        watcher.add("function", "etl")


def test_a_deleted_function_says_so_on_its_tile_and_the_rest_goes_on(account):
    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.add("queue", "orders")
    boto3.client("lambda", region_name=REGION).delete_function(FunctionName="etl")
    watcher._held["function|etl"].found = None
    watcher.read()
    etl, orders = watcher.wall().tiles
    assert (etl.reading.state, etl.reading.more) == (UNREAD, "There's no function etl in that region.")
    assert orders.reading.state == OK


def test_the_metrics_are_read_once_a_minute_however_often_it_looks(account):
    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.add("queue", "orders")
    watcher.read()
    calls = []
    client = watcher._clients[REGION]
    watcher._clients[REGION] = SimpleNamespace(get_metric_data=lambda **asked: calls.append(asked) or
                                               client.get_metric_data(**asked))
    watcher.read()
    assert calls == []
    for held in watcher._held.values():
        held.metrics_at -= 60
    watcher.read()
    assert [len(asked["MetricDataQueries"]) for asked in calls] == [8]


def test_a_refused_read_is_said_once_for_the_wall_and_keeps_the_last_reading(account):
    from botocore.exceptions import ClientError

    def refuse(**asked):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no cloudwatch:GetMetricData"}}, "GetMetricData")

    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.read()
    watcher._clients[REGION] = SimpleNamespace(get_metric_data=refuse)
    watcher._held["function|etl"].metrics_at -= 60
    watcher.read()
    assert "AccessDenied" in watcher.wall().problem
    assert watcher.wall().tiles[0].reading.state == BAD


def test_a_service_that_only_names_its_numbers_can_be_watched(account):
    """
    The promise Watch makes: a new service is one description, and nothing of the wall changes.
    """
    dims = {"TableName": "sessions"}
    tables = WatchKind(key="table", service="dynamodb", title="DynamoDB table", find=lambda core, name: Found(name, REGION),
                       metrics=lambda found: [Metric("reads", "AWS/DynamoDB", "Reads", dims, label="Reads", unit="reads")],
                       page=lambda name: f"#/dynamodb/@table/{name}")
    data = [{"MetricName": "Reads", "Dimensions": [{"Name": "TableName", "Value": "sessions"}], "Value": 9.0 if m < 5 else 2.0,
             "Timestamp": datetime.now(timezone.utc) - timedelta(minutes=m)} for m in range(50)]
    boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace="AWS/DynamoDB", MetricData=data)
    watcher = watcher_here(kinds={"table": tables})
    watcher.add("table", "sessions")
    watcher.read()
    tile = watcher.wall().tiles[0]
    assert (tile.reading.state, tile.reading.says) == (WARN, "9 reads, more than usual")
    assert tile.reading.links[0].href == "#/dynamodb/@table/sessions"


def test_the_built_in_kinds_name_services_the_page_can_search():
    from aws_analyzer.server.resources import is_searchable

    assert set(built_in_kinds()) == {"function", "queue", "state machine", "table", "api", "ecs service"}
    assert all(is_searchable(kind.service) for kind in built_in_kinds().values())


def test_the_routes_add_read_and_remove(account):
    app = create_app(runner_here(), TOKEN, cookie="aws_analyzer_test")
    headers = {TOKEN_HEADER: TOKEN}
    with TestClient(app) as client:
        assert client.get("/api/watch").status_code == 403
        empty = client.get("/api/watch", headers=headers).json()
        assert empty["tiles"] == [] and {kind["kind"] for kind in empty["kinds"]} == set(built_in_kinds())
        added = client.post("/api/watch", json={"kind": "function", "name": "etl"}, headers=headers)
        assert added.status_code == 200 and added.json()["tiles"][0]["id"] == "function|etl"
        missing = client.post("/api/watch", json={"kind": "queue", "name": "nope"}, headers=headers)
        assert (missing.status_code, missing.json()["message"]) == (404, "There's no queue nope in us-east-1.")
        left = client.delete("/api/watch", params={"id": "function|etl"}, headers=headers)
        assert left.json()["tiles"] == []


def test_the_server_reads_on_its_own_once_something_is_watched(account):
    watcher = Watcher(runner_here(), WatchStore(None, "here"))
    watcher.add("function", "etl")
    deadline = time.monotonic() + 20
    while watcher.wall().tiles[0].reading.state == READING and time.monotonic() < deadline:
        time.sleep(0.05)
    watcher.stop()
    watcher._thread.join(timeout=10)
    assert watcher.wall().tiles[0].reading.state == BAD


def test_a_kind_imports_its_analyzer_only_by_its_package():
    """
    The catalog and the wall are asked for at once, on two threads: a module inside a package another thread is still
    importing can deadlock, the package itself waits.
    """
    import re
    from pathlib import Path

    from aws_analyzer.server import watch

    for path in Path(watch.__file__).parent.glob("*.py"):
        inside = re.findall(r"^\s*from \.\.\.(?!_kit)\w+\.\S+ import", path.read_text(encoding="utf-8"), re.M)
        assert not inside, f"{path.name}: {inside}"


SINCE = NOW - timedelta(minutes=60)


def failing_tile(shown: str, minutes_ago: int, *, older: bool = False, marks: tuple[Mark, ...] = ()) -> Tile:
    return replace(told_tile(shown, BAD), began=NOW - timedelta(minutes=minutes_ago), began_earlier=older,
                   marks=list(marks))


def told_tile(shown: str, state: str = OK) -> Tile:
    return Tile(id=shown, kind="function", name=shown, shown=shown, service="lambda_functions",
                title="Lambda function", region=REGION, href="#", reading=Reading(state, "says"))


def told(*tiles: Tile, events: tuple[Event, ...] = ()) -> str:
    said = story(tiles, events, NOW)
    return said.lead + said.rest


def test_trouble_began_after_enough_calls_worked_not_after_enough_time():
    recent = failing_since([10.0] * 60, [0.0] * 50 + [4.0] * 10, SINCE)
    assert (recent.at, recent.is_older) == (SINCE + timedelta(minutes=50), False)
    seldom = [1.0 if minute % 15 == 0 else None for minute in range(60)]
    always = failing_since(seldom, [value or 0.0 for value in seldom], SINCE)
    assert (always.at, always.is_older) == (SINCE, True)
    assert failing_since([10.0] * 60, [0.0] * 60, SINCE) is None


def test_the_story_says_which_went_first_and_what_was_changed_before_it():
    changed = Mark("changed", NOW - timedelta(minutes=11), "")
    first, second = failing_tile("etl", 9, marks=(changed,)), failing_tile("pipeline", 6)
    assert told(second, first) == ("etl went first, 9 minutes ago, 2 minutes after it was changed. "
                                   "pipeline followed 3 minutes later.")
    assert told(first, told_tile("api"), told_tile("jobs")) == (
        "It began 9 minutes ago, 2 minutes after it was changed. The other 2 are fine.")
    later = [failing_tile(name, ago) for name, ago in (("b", 7), ("c", 5), ("d", 4))]
    assert told(first, *later).endswith("b followed 2 minutes later, c followed 4 minutes later, 1 more came after.")


def test_hours_and_days_are_said_as_such():
    nightly = replace(told_tile("nightly", BAD), began=NOW - timedelta(hours=5))
    assert told(nightly) == "It began 5 hours ago."
    assert told(replace(nightly, began=NOW - timedelta(days=3)), failing_tile("etl", 9)) == (
        "The newest began 9 minutes ago. nightly has been failing for 3 days.")


def test_a_change_long_before_or_after_the_trouble_isnt_blamed():
    long_before, after = (Mark("changed", NOW - timedelta(minutes=ago), "") for ago in (55, 3))
    assert "changed" not in told(failing_tile("etl", 9, marks=(long_before,)))
    assert "changed" not in told(failing_tile("etl", 9, marks=(after,)))


def test_the_story_says_nothing_when_the_order_isnt_known():
    assert told(failing_tile("a", 9), failing_tile("b", 9)) == ""
    assert told(failing_tile("a", 60, older=True), failing_tile("b", 60, older=True)) == ""
    assert told(failing_tile("a", 60, older=True), failing_tile("b", 5)).startswith("a went first, at least 60 minutes ago")
    assert told(replace(told_tile("a", BAD)), failing_tile("b", 9)) == ""


def test_the_story_says_what_recovered_only_while_everything_is_fine():
    back = Event(RECOVERED, "etl", "etl", "lambda_functions", "says", "", NOW - timedelta(minutes=12))
    assert told(told_tile("etl"), events=(back,)) == "etl recovered 12 minutes ago."
    assert told(told_tile("api"), events=(back,)) == ""


def test_a_line_read_earlier_moves_onto_the_walls_clock():
    values = [float(minute) for minute in range(60)]
    clock = Clock(SINCE)
    assert clock.moved(values, SINCE) == values
    moved = clock.moved(values, SINCE - timedelta(minutes=2))
    assert (moved[0], moved[57], moved[58:]) == (2.0, 59.0, [None, None])


def test_the_wall_sends_every_number_its_marks_and_where_it_logs(account):
    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.add("queue", "orders")
    watcher.read()
    wall = watcher.wall()
    etl, orders = wall.tiles
    assert wall.clock is not None and all(len(number.values) == 60 for number in etl.numbers)
    assert all(number.label for tile in wall.tiles for number in tile.numbers)
    assert [mark.what for mark in etl.marks] == ["changed"]
    assert (etl.log_groups, orders.log_groups) == (["/aws/lambda/etl"], [])
    assert etl.began is not None and wall.story.lead.startswith("It began")


def test_reading_the_lines_of_named_groups_reads_no_metrics(account, monkeypatch):
    """
    The wall says what it costs: its lines must not add CloudWatch numbers, which are charged for.
    """
    app = create_app(runner_here(), TOKEN, cookie="aws_analyzer_test")
    asked: list[str] = []
    original = BaseClient._make_api_call

    def heard(client, operation, params):
        asked.append(operation)
        return original(client, operation, params)

    monkeypatch.setattr(BaseClient, "_make_api_call", heard)
    with TestClient(app) as client:
        answer = client.get("/api/cloudwatch_logs/lines", params={"groups": "/aws/lambda/etl", "since": "1h"},
                            headers={TOKEN_HEADER: TOKEN})
    assert answer.status_code == 200 and answer.json()["lines"]
    assert "GetMetricData" not in asked and "FilterLogEvents" in asked


def calls_checked(state: dict[str, Any], wanted: int = 10, **series: list[float | None]) -> Checked:
    since, _ = chart_window(NOW)
    return check_counted(Seen(function(), NOW, series, series_from=since), state, wanted, lambda_kind.CALLS)


def test_calls_count_from_when_it_was_asked_and_the_newest_minutes_wait_until_theyre_whole():
    since, until = chart_window(NOW)
    asked = {"from": (until - timedelta(minutes=10)).isoformat(), "worked": 0}
    counted = calls_checked(asked, calls=hour(m0=50, m2=50, m3=4, m9=3, m10=90), failed=hour(m10=1))
    assert (counted.is_done, counted.says) == (False, "7 of 10 so far, none failed")
    assert calls_checked(counted.state, calls=hour(m3=4, m9=3)).state["worked"] == 7
    assert calls_checked(asked, calls=hour(m3=9, m9=3)).says == "12 calls in a row worked"
    assert since < until


def test_the_first_call_that_fails_ends_the_wait_badly():
    asked = {"from": (NOW - timedelta(minutes=20)).isoformat(), "worked": 0}
    failed = calls_checked(asked, calls=hour(m5=6, m9=3), failed=hour(m5=2))
    assert (failed.is_done, failed.is_bad, failed.says) == (True, True, "2 calls failed, 7 worked since you asked")


def test_calls_count_again_after_minutes_nobody_read():
    long_ago = {"from": (NOW - timedelta(hours=5)).isoformat(), "worked": 9}
    assert calls_checked(long_ago, calls=hour(m9=3)).says == "3 of 10 so far, none failed"


def test_a_queue_is_told_empty_once_after_two_empty_looks(account, tmp_path):
    path = tmp_path / "watches.json"
    watcher = watcher_here(path)
    watcher.tell_when("queue", "orders", "empty")
    watcher.read()
    (wait,) = watcher.wall().tiles[0].waits
    assert (wait.label, wait.says, wait.done_at) == ("it's empty", "1 message left", None)
    account.sqs.purge_queue(QueueUrl=account.orders)
    watcher.read()
    assert not watcher.wall().events
    restarted = watcher_here(path)
    for _ in range(3):
        restarted.read()
    wall = restarted.wall()
    assert [(event.what, event.says, event.is_bad) for event in wall.events] == [(TOLD, "The queue is empty", False)]
    assert wall.events[0].more == "You asked to be told when it's empty"
    assert wall.tiles[0].waits[0].done_at and not wall.tiles[0].marks
    assert watcher_here(path).wall().tiles[0].waits[0].says == "The queue is empty"
    restarted.forget_wait("queue|orders", "empty|")
    assert not watcher_here(path).wall().tiles[0].waits


def test_what_is_so_already_is_refused_and_leaves_the_wall_as_it_was(account):
    watcher = watcher_here()
    with pytest.raises(ValueError, match="orders-dlq is empty already"):
        watcher.tell_when("queue", "orders-dlq", "empty")
    assert not watcher.wall().tiles
    watcher.add("queue", "orders-dlq")
    with pytest.raises(ValueError, match="empty already"):
        watcher.tell_when("queue", "orders-dlq", "empty")
    assert len(watcher.wall().tiles) == 1
    with pytest.raises(NotFound, match="no telling"):
        watcher.tell_when("queue", "orders", "finished")


def end_running(states: Any, status: str) -> str:
    """
    Ends order-pipeline's running execution, and its ARN.
    """
    run = next(each for each in states.runs if each.machine == "order-pipeline" and each.status == "RUNNING")
    run.status = status
    return run.arn


def test_an_execution_is_told_when_it_ends_and_how(machines):
    watcher, states = machines.watcher, machines.states
    running = next(each for each in states.runs if each.machine == "order-pipeline" and each.status == "RUNNING")
    watcher.tell_when("state machine", "order-pipeline", "running")
    watcher.tell_when("state machine", "order-pipeline", "execution", running.arn)
    watcher.tell_when("state machine", "order-pipeline", "execution", running.arn)
    watcher.read()
    every, one = watcher.wall().tiles[0].waits
    assert (every.says, one.label, one.says) == ("Still running", f"{running.name} finishes", "Still running")
    end_running(states, "FAILED")
    watcher.read()
    told_now = [event for event in watcher.wall().events if event.what == TOLD]
    assert [event.is_bad for event in told_now] == [True, True]
    assert told_now[0].says.startswith(f"{running.name} failed after ")
    with pytest.raises(ValueError, match="has ended already: it failed"):
        watcher.tell_when("state machine", "order-pipeline", "execution", running.arn)
    with pytest.raises(ValueError, match="Nothing of order-pipeline is running"):
        watcher.tell_when("state machine", "order-pipeline", "running")


def test_an_execution_too_old_to_be_listed_is_asked_for_by_itself(machines):
    core = machines.watcher.runner.core("stepfunctions")
    arn = end_running(machines.states, "SUCCEEDED")
    seen = Seen(Found("order-pipeline", REGION), NOW, looks=[(NOW, [])])
    assert machine_kind.check_running(core, seen, {"waiting": [arn], "ended": []}).is_done
    many = machine_kind.check_running(core, seen, {"waiting": [arn], "ended": ["FAILED", "SUCCEEDED"]})
    assert (many.says, many.is_bad) == ("3 executions ended: 2 worked, 1 didn't", True)


def test_the_next_execution_to_end_is_the_first_that_ended_after_the_asking():
    listed = [execution("SUCCEEDED", timedelta(minutes=1)), execution("FAILED", timedelta(minutes=3)),
              execution("SUCCEEDED", timedelta(minutes=9))]
    seen = Seen(Found("nightly", REGION), NOW, looks=[(NOW, listed)])
    told_next = machine_kind.check_next(None, seen, {"since": (NOW - timedelta(minutes=5)).isoformat()})
    assert (told_next.says, told_next.is_bad) == ("run failed after 4m 00s", True)
    assert not machine_kind.check_next(None, seen, {"since": NOW.isoformat()}).is_done


def test_an_express_state_machine_cant_tell_when_one_ends(machines):
    with pytest.raises(ValueError, match="is an Express workflow"):
        machines.watcher.tell_when("state machine", "image-resize-express", "next")
    assert not machines.watcher.wall().tiles


def test_a_wait_that_isnt_one_is_left_out_of_the_file(tmp_path):
    path = tmp_path / "watches.json"
    path.write_text(json.dumps({"here": [{"kind": "queue", "name": "orders", "waits": [{"key": "empty"}, 3]}]}))
    store = WatchStore(path, "here")
    assert store.load() == [Watch("queue", "orders")]
    kept = Watch("queue", "orders", (Wait("empty", "", "it's empty", NOW, {"empty_looks": 1}),))
    store.save([kept])
    assert store.load() == [kept]


def test_the_routes_tell_when_and_take_it_back(account):
    client = TestClient(create_app(runner_here(), TOKEN))
    headers = {TOKEN_HEADER: TOKEN}
    asked = {"kind": "queue", "name": "orders", "wait": "empty"}
    wall = client.post("/api/watch/waits", json=asked, headers=headers).json()
    assert [wait["id"] for wait in wall["tiles"][0]["waits"]] == ["empty|"]
    offers = {kind["kind"]: [wait["key"] for wait in kind["waits"]] for kind in wall["kinds"]}
    assert offers == {"function": ["worked_10", "worked_50"], "queue": ["empty"], "state machine": ["running", "next"],
                      "table": ["ready"], "api": ["worked_50"], "ecs service": ["deployed", "running"]}
    refused = client.post("/api/watch/waits", json={**asked, "name": "orders-dlq"}, headers=headers)
    assert (refused.status_code, refused.json()["message"]) == (400, "orders-dlq is empty already.")
    params = {"id": "queue|orders", "wait": "empty|"}
    assert not client.delete("/api/watch/waits", params=params, headers=headers).json()["tiles"][0]["waits"]
    client.delete("/api/watch", params={"id": "queue|orders"}, headers=headers)


def test_a_wall_is_saved_as_a_set_and_comes_back_after_a_restart(account, tmp_path):
    path = tmp_path / "watches.json"
    watcher = watcher_here(path)
    watcher.add("function", "etl")
    watcher.add("queue", "orders")
    assert watcher.wall().unsaved == ["etl", "orders"]
    watcher.save_set("  Night   ETL ")
    watcher.remove("queue|orders")
    again = watcher_here(path)
    shown = again.wall().sets[0]
    assert (shown.name, shown.things, shown.is_open, shown.is_changed) == ("Night ETL", ["etl", "orders"], True, True)
    again.open_set("night etl")
    assert [tile.id for tile in again.wall().tiles] == ["function|etl", "queue|orders"]
    assert not again.wall().sets[0].is_changed and not again.wall().unsaved
    assert json.loads(path.read_text())["here"] == [{"kind": "function", "name": "etl"}, {"kind": "queue", "name": "orders"}]


def test_opening_a_set_keeps_what_was_read_and_what_is_waited_for(account):
    watcher = watcher_here()
    watcher.add("function", "etl")
    watcher.save_set("ETL")
    watcher.read()
    watcher.add("queue", "orders-dlq")
    watcher.tell_when("queue", "orders", "empty")
    assert watcher.wall().unsaved == ["orders-dlq"]
    watcher.open_set("ETL")
    etl, orders = watcher.wall().tiles
    assert etl.reading.state == BAD
    assert (orders.name, [wait.key for wait in orders.waits]) == ("orders", ["empty"])
    assert not watcher.wall().sets[0].is_changed


def test_a_set_with_something_deleted_since_says_so_on_its_tile(account):
    watcher = watcher_here()
    watcher.add("queue", "orders")
    watcher.add("function", "etl")
    watcher.save_set("Orders")
    watcher.remove("queue|orders")
    account.sqs.delete_queue(QueueUrl=account.orders)
    watcher.open_set("Orders")
    watcher.read()
    assert {tile.name: tile.reading.state for tile in watcher.wall().tiles} == {"orders": UNREAD, "etl": BAD}


def test_saving_under_a_name_again_replaces_it_and_deleting_leaves_the_wall(account):
    watcher = watcher_here()
    with pytest.raises(ValueError, match="nothing on the wall"):
        watcher.save_set("Empty")
    watcher.add("function", "etl")
    watcher.save_set("Checkout")
    watcher.add("queue", "orders")
    watcher.save_set("checkout")
    assert [(each.name, each.things) for each in watcher.wall().sets] == [("checkout", ["etl", "orders"])]
    watcher.forget_set("Checkout")
    assert not watcher.wall().sets and len(watcher.wall().tiles) == 2
    with pytest.raises(NotFound, match="no set called Checkout"):
        watcher.open_set("Checkout")


def test_a_set_that_cant_be_saved_says_why():
    things = [Watch("queue", "orders")]
    with pytest.raises(ValueError, match="a name"):
        SetShelf().with_set("  ", things)
    with pytest.raises(ValueError, match="40 characters"):
        SetShelf().with_set("x" * 41, things)
    full = SetShelf(tuple(WatchSet(f"set {number}", tuple(things)) for number in range(MOST_SETS)))
    with pytest.raises(ValueError, match="delete one first"):
        full.with_set("one more", things)
    assert len(full.with_set("set 3", things).sets) == MOST_SETS


def test_sets_are_kept_by_place_and_a_broken_one_is_left_out(tmp_path):
    path = tmp_path / "watches.json"
    here, there = WatchStore(path, "here"), WatchStore(path, "there")
    shelf = SetShelf().with_set("Checkout", [Watch("queue", "orders")])
    here.save([], shelf)
    there.save([Watch("function", "etl")], SetShelf())
    assert here.load_sets() == shelf and there.load_sets() == SetShelf()
    kept = json.loads(path.read_text())
    kept["sets"]["here"]["sets"] += [{"name": 3}, "x", {"name": "Hollow", "things": [{"kind": 1}]}]
    path.write_text(json.dumps(kept))
    assert here.load_sets() == shelf


def test_the_routes_save_open_and_delete_a_set(account):
    client = TestClient(create_app(runner_here(), TOKEN))
    headers = {TOKEN_HEADER: TOKEN}
    refused = client.post("/api/watch/sets", json={"name": "Checkout"}, headers=headers)
    assert (refused.status_code, refused.json()["message"][:20]) == (400, "There's nothing on t")
    client.post("/api/watch", json={"kind": "queue", "name": "orders"}, headers=headers)
    saved = client.post("/api/watch/sets", json={"name": "Checkout"}, headers=headers).json()
    assert saved["sets"] == [{"name": "Checkout", "things": ["orders"], "is_open": True, "is_changed": False}]
    client.delete("/api/watch", params={"id": "queue|orders"}, headers=headers)
    opened = client.post("/api/watch/sets/open", json={"name": "Checkout"}, headers=headers).json()
    assert [tile["id"] for tile in opened["tiles"]] == ["queue|orders"]
    assert client.post("/api/watch/sets/open", json={"name": "Nope"}, headers=headers).status_code == 404
    assert not client.delete("/api/watch/sets", params={"name": "Checkout"}, headers=headers).json()["sets"]
    client.delete("/api/watch", params={"id": "queue|orders"}, headers=headers)


def table(status: str = "ACTIVE", *, mode: str = "PROVISIONED", index: str = "ACTIVE") -> TableInfo:
    """
    A table set to 100 reads and 50 writes a second, its index by-status to 10 and 5.
    """
    by_status = IndexInfo("by-status", "global", "status", status=index, read_capacity=10, write_capacity=5)
    return TableInfo("orders", status, billing_mode=mode, read_capacity=100, write_capacity=50, indexes=[by_status])


def table_judged(info: TableInfo | None = None, **series: list[float | None]) -> Reading:
    info = info or table()
    since, _ = chart_window(NOW)
    seen = Seen(Found("orders", REGION, info), NOW, {key.replace("__", ":by-"): line for key, line in series.items()},
                [(NOW, info)], series_from=since)
    return table_kind.judge(seen, "orders")


def test_a_table_that_keeps_throttling_is_failing_and_says_where():
    burst = table_judged(throttled_writes=hour(m1=12))
    assert (burst.state, burst.says) == (WARN, "12 requests throttled")
    kept = table_judged(throttled_writes=hour(m1=2), throttled_writes__status=hour(m1=9, m2=9, m4=9))
    assert (kept.state, kept.says) == (BAD, "Throttling: 29 requests in 10 minutes")
    assert kept.more == "Most were writes on its index by-status, set to 5 units a second"
    assert kept.links[0].href == "#/dynamodb/@table/orders"
    since, _ = chart_window(NOW)
    assert (kept.began.at, kept.began.is_older) == (since + timedelta(minutes=55), False)
    on_demand = table_judged(table(mode="PAY_PER_REQUEST"), throttled_reads=hour(m1=2, m2=2, m3=2))
    assert on_demand.more == "Most were reads. It's on demand, so likely one busy key or a sudden jump in traffic"


def test_a_spell_of_throttling_began_after_the_last_long_gap():
    since, _ = chart_window(NOW)
    again = table_judged(throttled_reads=hour(m1=5, m2=5, m8=5, m30=5))
    assert again.began.at == since + timedelta(minutes=51)
    whole = table_judged(throttled_reads=[5.0] * CHART_MINUTES)
    assert (whole.began.at, whole.began.is_older) == (since, True)


def test_a_table_close_to_its_capacity_changing_unusable_fine_and_quiet():
    near = table_judged(written=hour(m0=1, m1=2880, m2=2880, m3=2880, m4=2880, m5=2880))
    assert (near.state, near.more) == (WARN, "It uses 48 of the 50 write units a second it's set to")
    assert table_judged(table(mode="PAY_PER_REQUEST"), written=hour(m1=9000, m2=9000, m3=9000)).state == OK
    building = table_judged(table("UPDATING", index="CREATING"), read=hour(m3=5))
    assert (building.state, building.says) == (OK, "Being changed")
    assert building.more.startswith("Its index by-status is being built or changed. 5 read and 0 write units")
    assert table_judged(table("INACCESSIBLE_ENCRYPTION_CREDENTIALS")).state == BAD
    fine = table_judged(read=hour(m3=1200), written=hour(m3=300), throttled_reads=hour(m40=3))
    assert (fine.state, fine.more) == (OK, "1,200 read and 300 write units in the last hour, 3 requests throttled earlier")
    assert table_judged().state == QUIET


def api(kind: str = "REST", log: str = "/api/orders") -> Found:
    stage = Stage("prod", access_log_group=log)
    return Found("orders-api", REGION, api_kind.ApiThing(Api("a1", "orders-api", kind, stages=[stage]), stage))


def api_judged(cause: Any = None, found: Found | None = None, **series: list[float | None]) -> Reading:
    return api_kind.judge(Seen(found or api(), NOW, series, cause=cause), "orders-api")


def test_an_api_that_fails_says_the_route_and_the_error():
    groups = [ErrorGroup(504, "Endpoint request timed out", "POST /orders", 9, None), ErrorGroup(502, "-", "GET /x", 1, None)]
    failing = api_judged(groups, requests=hour(m0=40, m1=40), failed=hour(m0=9, m1=1))
    assert (failing.state, failing.says) == (BAD, "Failing: 10 of the last 80 requests")
    assert failing.more == "504 on POST /orders: Endpoint request timed out and 1 other cause"
    assert [link.href for link in failing.links] == ["#/apigateway/@api/orders-api?tab=errors",
                                                     "#/apigateway/@api/orders-api?tab=calls"]
    silent = api_judged(found=api(log=""), requests=hour(m0=1), failed=hour(m0=1))
    assert silent.says == "Failing: the last request"
    assert silent.more.endswith("It keeps no access log to say why") and len(silent.links) == 1


def test_an_api_slow_refusing_recovered_quiet_and_fine():
    slow = api_judged(requests=hour(m0=20), slowest=hour(m0=28_000))
    assert (slow.state, slow.more) == (WARN, "A request took 28s of the 29s API Gateway waits")
    refusing = api_judged(requests=hour(m0=20), refused=hour(m0=15))
    assert (refusing.state, refusing.says) == (WARN, "Refusing 15 of the last 20 requests")
    assert api_judged(requests=hour(m0=20), refused=hour(m0=5)).state == OK
    back = api_judged(requests=hour(m0=12, m3=20), failed=hour(m3=20))
    assert (back.state, back.more) == (OK, "Back to normal: the last 12 requests worked")
    assert api_judged().state == QUIET
    assert api_judged(found=api("WEBSOCKET"), requests=hour(m40=9)).more == "9 messages in the last hour, none failed"


def test_each_kind_of_api_is_counted_by_its_own_metric_names():
    names = {kind: [(metric.name, dict(metric.dimensions)) for metric in api_kind._metrics(api(kind))]
             for kind in ("REST", "HTTP", "WEBSOCKET")}
    assert names["REST"][1] == ("5XXError", {"ApiName": "orders-api", "Stage": "prod"})
    assert names["HTTP"][1] == ("5xx", {"ApiId": "a1", "Stage": "prod"})
    assert [name for name, _ in names["WEBSOCKET"]] == ["MessageCount", "ExecutionError", "ClientError",
                                                       "IntegrationLatency"]


def put_table_minutes(name: str, values: dict[int, float], **dimensions: str) -> None:
    dims = [{"Name": key, "Value": value} for key, value in {"TableName": "carts", **dimensions}.items()]
    now = datetime.now(timezone.utc)
    boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace="AWS/DynamoDB", MetricData=[
        {"MetricName": name, "Dimensions": dims, "Value": value, "Timestamp": now - timedelta(minutes=minute)}
        for minute, value in values.items()])


@pytest.fixture
def carts(account):
    """
    A table with an index, in the account.
    """
    ddb = boto3.client("dynamodb", region_name=REGION)
    capacity = {"ReadCapacityUnits": 5, "WriteCapacityUnits": 5}
    ddb.create_table(TableName="carts", BillingMode="PROVISIONED", ProvisionedThroughput=capacity,
                     KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}],
                     AttributeDefinitions=[{"AttributeName": name, "AttributeType": "S"} for name in ("pk", "status")],
                     GlobalSecondaryIndexes=[{"IndexName": "by-status", "Projection": {"ProjectionType": "ALL"},
                                              "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"}],
                                              "ProvisionedThroughput": capacity}])
    return ddb


def test_a_table_and_its_indexes_are_read_and_a_missing_one_is_refused(carts):
    watcher = watcher_here()
    watcher.add("table", "carts")
    put_table_minutes("WriteThrottleEvents", {1: 4, 2: 4, 3: 4}, GlobalSecondaryIndexName="by-status")
    watcher.read()
    tile = watcher.wall().tiles[0]
    assert (tile.reading.state, tile.href) == (BAD, "#/dynamodb/@table/carts")
    assert tile.reading.more == "Most were writes on its index by-status, set to 5 units a second"
    assert len(tile.numbers) == 6
    with pytest.raises(NotFound, match="no table nope"):
        watcher.add("table", "nope")


def test_a_table_is_told_ready_once_its_index_is_built(carts, monkeypatch):
    watcher = watcher_here()
    with pytest.raises(ValueError, match="carts is ready already"):
        watcher.tell_when("table", "carts", "ready")
    assert not watcher.wall().tiles
    core = watcher.runner.core("dynamodb")
    real = core.table

    def building(name: str, *, refresh: bool = False) -> TableInfo:
        info = real(name, refresh=refresh)
        info.indexes[0].status = "CREATING"
        return info

    monkeypatch.setattr(core, "table", building)
    watcher.tell_when("table", "carts", "ready")
    watcher.read()
    assert watcher.wall().tiles[0].waits[0].says == "Its index by-status is being built or changed"
    monkeypatch.setattr(core, "table", real)
    watcher.read()
    assert [(event.what, event.says) for event in watcher.wall().events] == [(TOLD, "The table and its indexes are ready")]


@pytest.fixture
def apis(account):
    """
    A watcher over acme's six APIs in moto, orders-api failing for the last minutes.
    """
    now = datetime.now(timezone.utc).replace(microsecond=0)
    fake_apigateway.seed(now)
    seed_minutes(now)
    return watcher_here()


def test_an_api_is_read_with_the_cause_from_its_access_log(apis):
    apis.add("api", "orders-api")
    apis.read()
    tile = apis.wall().tiles[0]
    assert (tile.reading.state, tile.shown, tile.region) == (BAD, "orders-api", REGION)
    assert tile.reading.says.startswith("Failing: ")
    assert tile.reading.more == "504 on POST /orders: Endpoint request timed out"
    assert tile.log_groups == [fake_apigateway.ORDERS_LOG]
    with pytest.raises(NotFound, match="no API nope"):
        apis.add("api", "nope")


def test_an_http_api_is_watched_by_its_name_and_a_deleted_one_says_so(apis):
    apis.add("api", "search-api")
    v2 = boto3.client("apigatewayv2", region_name=REGION)
    v2.delete_api(ApiId=next(item["ApiId"] for item in v2.get_apis()["Items"] if item["Name"] == "search-api"))
    apis._held["api|search-api"].found_at -= 3600
    apis.read()
    assert apis.wall().tiles[0].reading.more == "There's no API search-api in us-east-1."


def deployment(rollout: str = "COMPLETED", *, version: int = 42, minutes: int = 600, reason: str = "",
               status: str = "PRIMARY", **more: int) -> Deployment:
    made = NOW - timedelta(minutes=minutes)
    counts = {"desired": 4, "running": 4, "pending": 0, "failed": 0, **more}
    return Deployment(f"ecs-svc/{version}", status, f"arn:x:task-definition/checkout:{version}",
                      counts["desired"], counts["running"], counts["pending"], counts["failed"], rollout, reason, made,
                      made)


def crashed(minutes: float, *, exit_code: int = 1, said: str = "") -> EcsTask:
    return EcsTask(f"task{minutes}", "arn", "prod", "service:checkout", "checkout:42", "STOPPED",
                   stopped=NOW - timedelta(minutes=minutes), stop_code="EssentialContainerExited",
                   containers=[TaskContainer("web", "STOPPED", exit_code, said)])


def ecs_facts(running: int = 4, desired: int = 4, *, pending: int = 0, status: str = "ACTIVE", failed: tuple = (),
              deployments: list[Deployment] | None = None, events: list[ServiceEvent] | None = None) -> ServiceFacts:
    service = EcsService("checkout", "prod", "arn", status, desired, running, pending, "FARGATE", "checkout:42",
                         deployments=[deployment()] if deployments is None else deployments, events=events or [])
    return ServiceFacts(service, REGION, stopped=list(failed))


def ecs_seen(*looks: tuple[float, ServiceFacts], cause: str = "", **series: list[float | None]) -> Seen:
    """
    A service as looks some minutes ago saw it, the newest last.
    """
    seen = [(NOW - timedelta(minutes=minutes), facts) for minutes, facts in looks]
    return Seen(Found("prod/checkout", REGION, looks[-1][1]), NOW, series, seen, cause)


def ecs_judged(*looks: tuple[float, ServiceFacts], **more: Any) -> Reading:
    return ecs_kind.judge(ecs_seen(*looks, **more), "prod/checkout")


def test_a_service_whose_tasks_keep_stopping_is_failing_and_says_why():
    memory = "OutOfMemoryError: Container killed due to memory usage"
    short = ecs_facts(2, failed=(crashed(3, said=memory), crashed(8, said=memory), crashed(20, said=memory)))
    reading = ecs_judged((0, short))
    assert (reading.state, reading.says) == (BAD, "Short of tasks: 2 of 4 tasks running")
    assert reading.more == "3 tasks ran out of memory"
    assert reading.links[0].href == "#/ecs/@service/prod%2Fcheckout?tab=tasks&task=task3"
    assert (reading.began.at, reading.began.is_older) == (NOW - timedelta(minutes=20), False)
    replaced = ecs_judged((0, ecs_facts(failed=(crashed(3), crashed(8)))), cause="ValueError: no price")
    assert (replaced.state, replaced.says) == (BAD, "Tasks keep failing: 2 in 15 minutes")
    assert replaced.more == "2 tasks crashed (exit code 1): ValueError: no price"
    once = ecs_judged((0, ecs_facts(failed=(crashed(3),))))
    assert (once.state, once.more) == (WARN, "1 task crashed (exit code 1), and was replaced")
    assert ecs_judged((0, ecs_facts(failed=(crashed(20), crashed(30))))).state == OK


def test_a_spell_of_failing_tasks_began_after_the_last_long_gap():
    spell = ecs_judged((0, ecs_facts(failed=(crashed(2), crashed(12), crashed(40)))))
    assert (spell.more, spell.began.at) == ("2 tasks crashed (exit code 1)", NOW - timedelta(minutes=12))
    hourly = ecs_judged((0, ecs_facts(failed=tuple(crashed(minutes) for minutes in range(2, 58, 6)))))
    assert hourly.began.is_older


def test_a_failure_from_before_the_deployment_that_finished_is_over():
    failed = (crashed(6), crashed(8))
    assert ecs_judged((0, ecs_facts(failed=failed, deployments=[deployment(minutes=4)]))).state == OK
    assert ecs_judged((0, ecs_facts(failed=failed, deployments=[deployment("IN_PROGRESS", minutes=4)]))).state == BAD


def test_a_service_scaled_up_is_starting_until_it_takes_too_long():
    before, now = ecs_facts(2, 2), ecs_facts(2, 6, pending=4)
    starting = ecs_judged((1, before), (0, now))
    assert (starting.state, starting.says, starting.more) == (WARN, "2 of 6 tasks running", "The rest are starting")
    slow = ecs_judged((7, before), (6, now), (0, now))
    assert (slow.state, slow.more) == (BAD, "ECS hasn't said why. Its events may")
    assert slow.began.at == NOW - timedelta(minutes=6)
    assert ecs_judged((1, ecs_facts(0, 0)), (0, ecs_facts(0, 1))).state == WARN


def test_a_service_that_lost_every_task_is_down_at_once():
    down = ecs_judged((1, ecs_facts(2, 2)), (0, ecs_facts(0, 2, pending=2)))
    assert (down.state, down.says, down.began.at) == (BAD, "Down: 0 of 2 tasks running", NOW)
    says = ("(service checkout) was unable to place a task because no container instance met all of its requirements.")
    no_room = ecs_judged((0, ecs_facts(0, 2, events=[ServiceEvent("1", NOW, says)])))
    assert no_room.more == "No room for a task: no container instance met all of its requirements."
    assert [link.label for link in no_room.links] == ["See its events"] and no_room.began is None
    refused = ecs_facts(0, 2)
    refused.errors["stopped"] = "AccessDeniedException"
    assert ecs_judged((0, refused)).more == "The tasks that stopped couldn't be read (AccessDeniedException)"


def test_a_deployment_under_way_is_fine_and_one_that_failed_isnt():
    rolling = deployment("IN_PROGRESS", minutes=30, running=1, failed=1)
    under_way = ecs_judged((20, ecs_facts(3, deployments=[rolling])), (0, ecs_facts(3, deployments=[rolling])))
    assert (under_way.state, under_way.more) == (WARN, "1 of 4 tasks on checkout:42, 1 failed")
    assert ecs_judged((0, ecs_facts(deployments=[rolling]))).says == "Deploying"
    broken = deployment("FAILED", version=43, minutes=9, reason="tasks failed to start.", status="ACTIVE")
    failed = ecs_judged((0, ecs_facts(deployments=[deployment(), broken])))
    assert (failed.state, failed.says) == (BAD, "Deployment of checkout:43 failed")
    assert (failed.more, failed.began.at) == ("tasks failed to start.", NOW - timedelta(minutes=9))


def test_a_service_near_its_limits_fine_scaled_to_zero_and_deleted():
    full, busy, usual = hour(m0=96, m1=94, m2=95), hour(m0=92, m1=90, m2=91), hour(m0=61, m1=60, m2=62)
    low = ecs_judged((0, ecs_facts()), memory=full)
    assert (low.state, low.more) == (WARN, "A task uses 95% of its memory: at 100% it's killed")
    assert ecs_judged((0, ecs_facts()), memory=usual, cpu=busy).says == "Short of CPU"
    fine = ecs_judged((0, ecs_facts()), memory=usual, cpu=usual)
    assert (fine.state, fine.more) == (OK, "4 of 4 tasks running, memory 61%, CPU 61%")
    assert ecs_judged((0, ecs_facts(0, 0, failed=(crashed(1), crashed(2))))).says == "Scaled to zero"
    assert ecs_judged((0, ecs_facts(1, 0, status="DRAINING"))).says == "Being deleted"


def test_a_deployment_is_told_however_it_ends():
    asked = {"deployment": "ecs-svc/42"}

    def checked(*deployments: Deployment) -> Checked:
        return ecs_kind.check_deployed(None, ecs_seen((0, ecs_facts(deployments=list(deployments)))), asked)

    going = checked(deployment("IN_PROGRESS", running=1))
    assert (going.is_done, going.says) == (False, "1 of 4 tasks on checkout:42")
    assert checked(deployment()).says == "checkout:42 is running: 4 tasks"
    back = deployment("IN_PROGRESS", version=41, reason="ECS deployment circuit breaker: rolling back to ecs-svc/41.")
    broken = checked(back, deployment("FAILED", status="ACTIVE"))
    assert (broken.is_bad, broken.says) == (True, "The deployment of checkout:42 failed")
    gone = checked(back)
    assert (gone.is_bad, gone.says) == (True, "The deployment failed, and it went back to checkout:41")
    newer = checked(deployment("IN_PROGRESS", version=43), deployment("IN_PROGRESS", status="ACTIVE"))
    assert not newer.is_done and newer.state == {"deployment": "ecs-svc/43"}


@pytest.fixture
def services(account):
    """
    A watcher over acme's ECS services, and their made-up ECS.
    """
    now = datetime.now(timezone.utc).replace(microsecond=0)
    world = fake_ecs.acme(now)
    put_services(now, CHART_MINUTES)
    watcher = watcher_here()
    core = ECSAnalyzer(region=REGION, clients=fake_ecs.clients(world))
    real = watcher.runner.core
    watcher.runner.core = lambda service: core if service == "ecs" else real(service)
    return SimpleNamespace(watcher=watcher, world=world)


def test_services_are_read_with_why_their_tasks_stop(services):
    watcher = services.watcher
    for name in ("prod/checkout-api", "prod/search-indexer", "prod/payments-worker", "prod/monthly-reports"):
        watcher.add("ecs service", name)
    watcher.read()
    checkout, indexer, payments, reports = watcher.wall().tiles
    assert (checkout.reading.state, checkout.shown) == (BAD, "prod/checkout-api")
    assert checkout.reading.more == "6 tasks ran out of memory"
    assert checkout.log_groups == ["/ecs/checkout-api"] and len(checkout.numbers) == 2
    assert indexer.reading.more.startswith("No room for a task: no container instance met all")
    assert payments.reading.state == OK and "memory 6" in payments.reading.more
    assert reports.reading.state == QUIET
    for name, said in (("prod/nope", "no service called nope"), ("nowhere/web", "no cluster nowhere")):
        with pytest.raises(NotFound, match=said):
            watcher.add("ecs service", name)


def test_a_crashed_tasks_last_line_is_on_the_wall(services):
    for task in services.world.tasks:
        if task.get("stopCode") == "EssentialContainerExited":
            task["containers"][0] = {**task["containers"][0], "exitCode": 1, "reason": ""}
    services.watcher.add("ecs service", "prod/checkout-api")
    services.watcher.read()
    more = services.watcher.wall().tiles[0].reading.more
    assert more == "6 tasks crashed (exit code 1): INFO price cache holds 441,000 items (987 MB)"


def test_a_service_is_told_deployed_and_running_once(services):
    watcher, world = services.watcher, services.world
    for wait, said in (("deployed", "isn't being deployed now"), ("running", "runs all 3 tasks already")):
        with pytest.raises(ValueError, match=said):
            watcher.tell_when("ecs service", "prod/payments-worker", wait)
    assert not watcher.wall().tiles
    for wait in ("deployed", "running"):
        watcher.tell_when("ecs service", "prod/checkout-api", wait)
    watcher.read()
    assert [wait.says for wait in watcher.wall().tiles[0].waits] == ["0 of 4 tasks on checkout-api:42, 6 failed",
                                                                    "2 of 4 tasks running"]
    checkout = next(each for each in world.services if each["serviceName"] == "checkout-api")
    checkout["runningCount"] = 4
    checkout["deployments"] = [{**checkout["deployments"][0], "runningCount": 4, "rolloutState": "COMPLETED"}]
    watcher.read()
    assert [event.says for event in watcher.wall().events if event.what == TOLD] == [
        "checkout-api:42 is running: 4 tasks", "4 of 4 tasks running"]
