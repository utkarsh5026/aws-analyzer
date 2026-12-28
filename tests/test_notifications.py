"""
The notification centre: what it keeps and for how long, what Watch tells it, and its routes.
"""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_kb import IngestionJob
from aws_analyzer.ecs.models import Deployment
from aws_analyzer.glue.models import GlueRun
from aws_analyzer.messaging import MessagingAnalyzer, MessagingView
from aws_analyzer.sagemaker_env.models import PipelineRun, TrainingJob
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.notifications.center import (
    BAD_NEWS, GOING_ON, KEPT_MOST, LET_GO, RECOVERED, WATCH, Notification, NotificationCenter, notifications_path,
)
from aws_analyzer.server.jobs import Job, JobBoard
from aws_analyzer.server.notifications import follower
from aws_analyzer.server.notifications.errands import INVOKE, Errand, ErrandDesk, Outcome, first_words
from aws_analyzer.server.notifications.follower import Follower, next_ask
from aws_analyzer.server.notifications.transfers import shared_folder, transfer_outcome
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.watch.store import WatchStore
from aws_analyzer.server.watch.watcher import Watcher
from aws_analyzer.stepfunctions.models import Execution

NOW = datetime(2026, 12, 26, 14, 0, tzinfo=timezone.utc)
REGION = "us-east-1"
TOKEN = "test-token"
DEAD = "orders-dlq"


def failure(thing: str = "function|etl", minutes_ago: int = 0) -> Notification:
    at = NOW - timedelta(minutes=minutes_ago)
    return Notification(id=f"{thing}|{at.isoformat()}", source=WATCH, service="lambda_functions", tone=BAD_NEWS,
                        title="etl: Failing", more="KeyError", href="#/x", at=at, thing=thing, state=GOING_ON)


def test_a_failure_and_its_recovery_are_one_notification():
    center = NotificationCenter()
    first = center.add(failure())
    before = center.revision
    assert center.recovered("function|etl", NOW + timedelta(minutes=12)) == first
    [kept] = center.shown().notifications
    assert (kept.state, kept.ended_at, kept.is_read) == (RECOVERED, NOW + timedelta(minutes=12), False)
    assert center.revision != before
    assert center.recovered("function|etl", NOW) == "" and center.going_on("function|etl") is None


def test_theyre_newest_first_once_each_and_the_oldest_go():
    center = NotificationCenter()
    for minutes in range(KEPT_MOST + 5):
        center.add(failure(f"function|{minutes}", minutes_ago=minutes))
    center.add(failure("function|0"))
    kept = center.shown().notifications
    assert len(kept) == KEPT_MOST
    assert [each.thing for each in kept[:2]] == ["function|0", "function|1"]


def test_reading_some_all_and_what_changes_nothing():
    center = NotificationCenter()
    first, _ = center.add(failure("a", 1)), center.add(failure("b"))
    center.read([first])
    assert [each.is_read for each in center.shown().notifications] == [False, True]
    center.read()
    revision = center.revision
    center.read()
    center.read(["not one"])
    assert center.revision == revision and all(each.is_read for each in center.shown().notifications)


def test_clearing_keeps_a_failure_that_still_has_an_ending_to_tell():
    center = NotificationCenter()
    center.add(failure("a", 1))
    center.add(failure("b"))
    center.recovered("b", NOW)
    center.clear()
    assert [(each.thing, each.is_read) for each in center.shown().notifications] == [("a", True)]


def test_theyre_kept_by_place_beside_the_watches(tmp_path):
    path = notifications_path(tmp_path / "watches.json")
    center = NotificationCenter(path, "here")
    center.add(failure())
    center.recovered("function|etl", NOW)
    NotificationCenter(path, "there").add(failure("other"))
    assert NotificationCenter(path, "here").shown().notifications == center.shown().notifications
    assert path.stat().st_mode & 0o777 == 0o600 and {each.name for each in tmp_path.iterdir()} <= {path.name, f"{path.name}.lock"}
    assert notifications_path(None) is None


def test_two_servers_keep_what_the_other_one_told(tmp_path):
    path = tmp_path / "kept.json"
    one, two = NotificationCenter(path, "here"), NotificationCenter(path, "here")
    before = two.revision
    first = one.add(failure("a", 1))
    assert two.revision != before
    two.add(failure("b"))
    one.read([first])
    assert [(each.thing, each.is_read) for each in two.shown().notifications] == [("b", False), ("a", True)]
    assert one.shown().notifications == two.shown().notifications
    path.write_text("broken")
    assert len(one.shown().notifications) == 2


@pytest.mark.parametrize("text", ["not json", "[]", '{"here": 3}', '{"here": [{"id": "x"}, 5]}'])
def test_a_file_that_isnt_notifications_is_an_empty_list(tmp_path, text):
    path = tmp_path / "kept.json"
    path.write_text(text)
    assert NotificationCenter(path, "here").shown().notifications == []


@pytest.fixture
def dead_queue() -> Iterator[str]:
    with mock_aws():
        sqs = boto3.client("sqs", region_name=REGION)
        dead = sqs.create_queue(QueueName=DEAD)["QueueUrl"]
        policy = {"deadLetterTargetArn": f"arn:aws:sqs:{REGION}:123456789012:{DEAD}", "maxReceiveCount": "3"}
        sqs.create_queue(QueueName="orders", Attributes={"RedrivePolicy": json.dumps(policy)})
        yield dead


def runner_here() -> ReportRunner:
    messaging = MessagingView(MessagingAnalyzer(region=REGION), mode="html", progress="off")
    return ReportRunner(Settings(region=REGION), views={"messaging": messaging})


def watcher_here(tmp_path) -> Watcher:
    path = tmp_path / "watches.json"
    center = NotificationCenter(notifications_path(path), "here")
    return Watcher(runner_here(), WatchStore(path, "here"), center=center, starts=False)


def fail_a_message(watcher: Watcher, queue: str) -> None:
    """
    Watches the empty queue, then puts a message in it.
    """
    watcher.add("queue", DEAD)
    watcher.read()
    boto3.client("sqs", region_name=REGION).send_message(QueueUrl=queue, MessageBody="failed")
    watcher.read()


def test_a_watched_things_failure_is_kept_and_its_recovery_told_by_a_restarted_server(dead_queue, tmp_path):
    watcher = watcher_here(tmp_path)
    fail_a_message(watcher, dead_queue)
    [kept] = watcher.center.shown().notifications
    assert kept.title.startswith(f"{DEAD}: 1 failed message") and kept.state == GOING_ON
    assert kept.href.startswith("#/messaging/")
    assert watcher.wall().events[-1].notification == kept.id

    again = watcher_here(tmp_path)
    again.read()
    assert [each.notification for each in again.wall().events] == [kept.id] and len(again.center.shown().notifications) == 1
    boto3.client("sqs", region_name=REGION).purge_queue(QueueUrl=dead_queue)
    again.read()
    again.read()
    [ended] = again.center.shown().notifications
    assert (ended.id, ended.state) == (kept.id, RECOVERED)
    assert again.wall().events[-1].notification == kept.id


def test_a_failure_nobody_watches_any_more_is_let_go(dead_queue, tmp_path):
    watcher = watcher_here(tmp_path)
    fail_a_message(watcher, dead_queue)
    watcher.remove(f"queue|{DEAD}")
    assert [each.state for each in watcher.center.shown().notifications] == [LET_GO]


def test_what_was_waited_for_is_kept_and_doesnt_go_on(dead_queue, tmp_path):
    sqs = boto3.client("sqs", region_name=REGION)
    sqs.send_message(QueueUrl=dead_queue, MessageBody="one")
    watcher = watcher_here(tmp_path)
    watcher.tell_when("queue", DEAD, "empty")
    sqs.purge_queue(QueueUrl=dead_queue)
    watcher.read()
    watcher.read()
    [kept] = watcher.center.shown().notifications
    assert (kept.state, kept.tone, kept.more) == ("", "ok", "You asked to be told when it's empty")


def test_the_routes_keep_a_command_mark_it_and_clear_it(dead_queue):
    ended = {"job": "7", "service": "s3", "call": "ui.summary('acme')", "href": "#/s3/summary?bucket=acme",
             "seconds": 12.4}
    headers = {TOKEN_HEADER: TOKEN}
    with TestClient(create_app(runner_here(), TOKEN, cookie="aws_analyzer_test")) as client:
        assert client.get("/api/notifications").status_code == 403
        empty = client.get("/api/notifications", headers=headers).json()
        assert empty["notifications"] == []
        assert client.get("/api/watch", headers=headers).json()["notified"] == empty["revision"]
        for _ in range(2):
            added = client.post("/api/notifications/command", json=ended, headers=headers).json()
        [kept] = added["notifications"]
        assert (kept["id"], kept["title"], kept["is_read"]) == ("command|7", "A report is ready", False)
        assert "ui.summary('acme')" in kept["more"]
        elsewhere = client.post("/api/notifications/command", json={**ended, "href": "javascript:alert(1)"},
                                headers=headers)
        assert elsewhere.status_code == 400
        read = client.post("/api/notifications/read", json={"ids": ["command|7"]}, headers=headers).json()
        assert read["notifications"][0]["is_read"]
        assert client.delete("/api/notifications", headers=headers).json()["notifications"] == []


def errand_job(center: NotificationCenter, work, **options) -> Job:
    """
    A call to etl run as a job on a board that tells `center`, once it has ended.
    """
    board = JobBoard()
    board.desk = ErrandDesk(lambda: center)
    job = Job("lambda_functions", "invoke", "invoke('etl')", {}, **options)
    board.start(job, work)
    board._pool.shutdown(wait=True)
    return job


CALL = Errand(INVOKE, "lambda_functions", "Call to etl", "#/lambda_functions/@function/etl", thing="function|etl")


def test_an_errand_is_under_way_until_it_ends_and_then_its_news():
    center = NotificationCenter()
    seen = []

    def work(job: Job) -> None:
        seen.extend(center.shown().under_way)
        job.outcome = Outcome(True, "etl: Failed with KeyError", "Line 22", href="#/run", action="See its run")
        job.finish("done")

    job = errand_job(center, work, errand=CALL)
    [going] = seen
    [kept] = center.shown().notifications
    assert (going.id, going.title) == (f"invoke|{job.id}", "Call to etl")
    assert (kept.id, kept.tone, kept.title, kept.href, kept.thing) == (
        going.id, BAD_NEWS, "etl: Failed with KeyError", "#/run", "function|etl")
    assert center.shown().under_way == [] and job.summary()["is_errand"]


def test_an_errand_without_an_outcome_says_how_its_job_ended():
    failed, stopped, plain = NotificationCenter(), NotificationCenter(), NotificationCenter()

    def fail(job: Job) -> None:
        job.add("note", {"text": "Needs lambda:InvokeFunction", "level": "warn"})
        job.finish("failed")

    errand_job(failed, fail, errand=CALL)
    [kept] = failed.shown().notifications
    assert (kept.title, kept.more) == ("Call to etl stopped with an error", "Needs lambda:InvokeFunction")
    errand_job(stopped, lambda job: job.finish("stopped"), errand=CALL)
    errand_job(plain, lambda job: job.finish("done"))
    assert stopped.shown().notifications == plain.shown().notifications == []
    assert stopped.shown().under_way == []


class Executions:
    """
    A Step Functions analyzer that answers with each of `answers` in turn, the last one for good: an execution, or an
    error to raise.
    """

    def __init__(self, *answers) -> None:
        self.answers = list(answers)

    def execution_status(self, arn: str) -> Execution:
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer


def refusal(code: str) -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": "no"}}, "DescribeExecution")


ARN = "arn:aws:states:us-east-1:123456789012:execution:orders:o-1"


def execution(status: str, **more) -> Execution:
    return Execution(ARN, "o-1", "orders", status, start=NOW, stop=NOW + timedelta(seconds=90), **more)


@pytest.fixture
def quick(monkeypatch) -> None:
    monkeypatch.setattr(follower, "ASK_FIRST", 0.01)
    monkeypatch.setattr(follower, "ASK_MOST", 0.01)


def wait_until(is_so) -> None:
    until = time.monotonic() + 5
    while not is_so() and time.monotonic() < until:
        time.sleep(0.01)
    assert is_so()


def followed(*answers) -> NotificationCenter:
    """
    The centre once an execution whose answers these are was followed to its end.
    """
    center, asker = NotificationCenter(), Executions(*answers)
    Follower(lambda _service: asker, lambda: center).started("execution", ARN)
    assert [(each.title, each.can_drop) for each in center.shown().under_way] == [("orders: o-1", True)]
    wait_until(lambda: not center.shown().under_way)
    wait_until(lambda: center.shown().notifications)
    return center


def test_a_started_execution_is_followed_to_its_end_through_a_refusal_that_passes(quick):
    center = followed(execution("RUNNING"), refusal("ThrottlingException"), KeyError("surprise"),
                      execution("FAILED", error="States.TaskFailed", cause="no stock"))
    [kept] = center.shown().notifications
    assert kept.title.startswith("orders: o-1 failed after 1") and kept.more == "States.TaskFailed: no stock"
    assert (kept.href, kept.tone, kept.thing) == (
        "#/stepfunctions/@execution/o-1?machine=orders", BAD_NEWS, "state machine|orders")


def test_an_execution_nobody_may_ask_about_says_so(quick):
    [kept] = followed(refusal("AccessDeniedException")).shown().notifications
    assert "its end can't be told" in kept.title


def test_an_express_execution_isnt_followed_and_a_long_one_is_asked_about_less_and_less():
    center = NotificationCenter()
    following = Follower(lambda _service: None, lambda: center)
    express = ARN.replace(":execution:", ":express:") + ":id"
    following.started("execution", express)
    assert center.shown().under_way == []
    with pytest.raises(ValueError, match="Express"):
        following.follow("execution", express)
    with pytest.raises(ValueError, match="isn't something"):
        following.follow("glue_run", "only-a-job")
    assert [next_ask(age) for age in (0, 200, 86_400)] == [2.0, 10.0, 60.0]


def test_something_opened_while_it_runs_is_followed_once_and_can_be_let_go():
    center, asker = NotificationCenter(), Executions(execution("RUNNING"))
    following = Follower(lambda _service: asker, lambda: center)
    following.follow("execution", ARN)
    following.follow("execution", ARN)
    [going] = center.shown().under_way
    assert (going.id, going.at) == (f"execution|{ARN}", NOW)
    following.forget(going.id)
    following.forget(going.id)
    assert center.shown().under_way == [] and center.shown().notifications == []


def test_something_that_ended_before_it_was_followed_is_told_at_once():
    center = NotificationCenter()
    Follower(lambda _service: Executions(execution("SUCCEEDED")), lambda: center).follow("execution", ARN)
    [kept] = center.shown().notifications
    assert (kept.title, kept.tone, center.shown().under_way) == ("orders: o-1 worked after 1m 30s", "ok", [])


def test_one_that_goes_again_after_it_failed_is_told_again(quick):
    center = NotificationCenter()
    asker = Executions(execution("FAILED"))
    following = Follower(lambda _service: asker, lambda: center)
    following.follow("execution", ARN)
    asker.answers = [execution("RUNNING"), execution("SUCCEEDED")]
    following.follow("execution", ARN)
    wait_until(lambda: [each.tone for each in center.shown().notifications] == ["ok"])


def test_a_restarted_server_goes_on_following_and_only_one_of_two_tells(quick, tmp_path):
    path = notifications_path(tmp_path / "watches.json")
    running = Executions(execution("RUNNING"))
    before = NotificationCenter(path, "here")
    first = Follower(lambda _service: running, lambda: before)
    first.follow("execution", ARN)
    first.stop()
    follows = tmp_path / "watches.follows.json"
    assert "orders: o-1" in follows.read_text()

    center = NotificationCenter(path, "here")
    second = Follower(lambda _service: Executions(execution("SUCCEEDED")), lambda: center)
    second.resume()
    wait_until(lambda: center.shown().notifications)
    assert json.loads(follows.read_text()) == {"here": []}


def test_what_was_let_go_on_another_server_isnt_told(quick, tmp_path):
    path = notifications_path(tmp_path / "watches.json")
    center, asker = NotificationCenter(path, "here"), Executions(execution("RUNNING"))
    following = Follower(lambda _service: asker, lambda: center)
    following.follow("execution", ARN)
    (tmp_path / "watches.follows.json").write_text(json.dumps({"here": []}))
    asker.answers = [execution("SUCCEEDED")]
    wait_until(lambda: not center.shown().under_way)
    assert center.shown().notifications == []


SOON = NOW + timedelta(minutes=5)


@pytest.mark.parametrize(("kind", "parts", "core", "title", "more", "is_bad"), [
    ("glue_run", ("etl", "jr_1"),
     SimpleNamespace(run_status=lambda *_: GlueRun("jr_1", "etl", "FAILED", NOW, SOON, error="No space left on device")),
     "etl: Glue run failed after 5m 00s", "", True),
    ("glue_run", ("etl", "jr_1"), SimpleNamespace(run_status=lambda *_: GlueRun("jr_1", "etl", "SUCCEEDED", NOW, SOON)),
     "etl: Glue run worked after 5m 00s", "", False),
    ("training_job", ("churn",),
     SimpleNamespace(training_job=lambda *_, **__: SimpleNamespace(
         job=TrainingJob("churn", "Failed", failure="CUDA out of memory", started=NOW, ended=SOON))),
     "churn: training failed after 5m 00s", "CUDA out of memory", True),
    ("pipeline_run", ("nightly", "arn/x"),
     SimpleNamespace(pipeline_run_status=lambda *_: PipelineRun(
         "nightly", "arn/x", "run-7", "Succeeded", started=NOW, modified=SOON)),
     "nightly: run-7 worked after 5m 00s", "", False),
    ("deployment", ("prod/api", "ecs-svc/1"), SimpleNamespace(deployment_status=lambda *_: None),
     "prod/api: deployment was replaced by a newer one", "", True),
    ("deployment", ("prod/api", "ecs-svc/1"),
     SimpleNamespace(deployment_status=lambda *_: Deployment(
         "ecs-svc/1", "PRIMARY", "api:3", 2, 2, 0, 0, "COMPLETED", "", NOW, SOON)),
     "prod/api: deployment is done after 5m 00s", "2 of 2 tasks running", False),
    ("sync", ("kb", "ds", "j"),
     SimpleNamespace(
         resolve=lambda kb: kb, kb_name=lambda _: "docs", data_source_names=lambda _: {"ds": "faq"},
         ingestion_job=lambda *_: IngestionJob("j", "ds", "COMPLETE", NOW, SOON, scanned=9, new=3, failed=2)),
     "docs: sync of faq is done after 5m 00s, 2 left out", "9 files looked at", True),
])
def test_each_kind_of_thing_says_how_it_ended(kind, parts, core, title, more, is_bad):  # noqa: PLR0913
    center = NotificationCenter()
    Follower(lambda _service: core, lambda: center).follow(kind, *parts)
    [kept] = center.shown().notifications
    assert kept.title == title and more in kept.more
    assert (kept.tone == BAD_NEWS, kept.source) == (is_bad, kind)


def test_the_routes_follow_something_and_let_it_go(dead_queue, monkeypatch):
    runner = runner_here()
    monkeypatch.setattr(runner.follower, "_core", lambda _service: Executions(execution("RUNNING")))
    with TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_test"), headers={TOKEN_HEADER: TOKEN}) as client:
        asked = client.post("/api/notifications/follow", json={"kind": "execution", "parts": [ARN]}).json()
        [going] = asked["under_way"]
        assert going["can_drop"] and going["href"] == "#/stepfunctions/@execution/o-1?machine=orders"
        left = client.delete("/api/notifications/follow", params={"id": going["id"]}).json()
        assert left["under_way"] == []
        assert client.post("/api/notifications/follow", json={"kind": "moon", "parts": ["x"]}).status_code == 400
        monkeypatch.setattr(runner.follower, "_core", lambda _service: Executions(refusal("AccessDeniedException")))
        denied = client.post("/api/notifications/follow", json={"kind": "execution", "parts": [ARN]})
        assert denied.status_code == 502 and "AccessDenied" in denied.json()["message"]


def test_what_a_transfer_and_an_answer_say():
    assert transfer_outcome("copied", "s3://b/", 1, 0).title == "1 file copied to s3://b/"
    partly = transfer_outcome("uploaded", "s3://b/", 3, 2, "Access denied")
    assert (partly.is_bad, partly.title, partly.more) == (True, "3 of 5 files uploaded to s3://b/", "Access denied")
    assert [shared_folder(keys) for keys in (["a/b/x", "a/bc/y"], ["a/b/x"], ["x", "a/y"])] == ["a/", "a/b/", ""]
    assert first_words("## Why\n**etl** failed `3` times [1].\n\n| a | b |") == "Why etl failed 3 times."


def test_an_upload_is_kept(dead_queue):
    ended = {"upload": "u-1", "folder": "s3://acme/raw/", "landed": 2, "missing": 0}
    with TestClient(create_app(runner_here(), TOKEN, cookie="aws_analyzer_test")) as client:
        kept = client.post("/api/notifications/upload", json=ended, headers={TOKEN_HEADER: TOKEN}).json()
        elsewhere = client.post("/api/notifications/upload", json={**ended, "folder": "https://x"},
                                headers={TOKEN_HEADER: TOKEN})
    [news] = kept["notifications"]
    assert (news["title"], news["href"]) == (
        "2 files uploaded to s3://acme/raw/", "#/s3/browse?uri=s3%3A%2F%2Facme%2Fraw%2F")
    assert elsewhere.status_code == 422
