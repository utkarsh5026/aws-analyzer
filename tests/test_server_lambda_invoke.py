"""
A Lambda function's Invoke tab (src/aws_analyzer/server/lambda_invoke.py and invoke_calls.py, their routes in
invoke_routes.py, and the pure analysis in lambda_functions/analysis/invoke_story.py): what the tab starts from, the
calls made side by side with their lines arriving while they run, and what each comes down to. moto can't run a function, so Invoke is test_lambda_invoke's handler.
"""

from __future__ import annotations

import json
import threading
import time
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import boto3
import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.invoke import Invoked, tail_events
from aws_analyzer.lambda_functions.analysis.invoke_story import (
    failing_place, invoke_command, invoke_passing, invoke_verdict, starting_events,
)
from aws_analyzer.lambda_functions.analysis.logs import split_runs
from aws_analyzer.lambda_functions.models import Function, LogEvent, Trigger
from aws_analyzer.server import invoke_calls, lambda_invoke
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.invoke_calls import Awaited, match_runs
from aws_analyzer.server.runner import ReportRunner, Settings

from test_lambda_functions import REGION, aws, put_logs, role, seeded  # noqa: F401
from test_lambda_invoke import FAILED_TAIL, FAILURE, OK_TAIL, RID, invoking

TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
BASE = "/api/lambda_functions/functions"
STARTED = datetime(2026, 12, 5, 14, 2, 11, tzinfo=timezone.utc)
WAIT_SECONDS = 10


def _invoked(answer: object, tail: str, *, error: str | None = None, timeout: int = 60) -> Invoked:
    fn = Function("orders-etl", memory=128, timeout=timeout, region=REGION)
    payload = json.dumps(answer).encode()
    return Invoked(fn, b'{"order_id": 42}', started=STARTED, ended=STARTED + timedelta(seconds=1.2),
                   status_code=200, request_id=RID, executed_version="$LATEST", function_error=error,
                   payload=payload, tail=tail, events=tail_events(tail, request_id=RID, started=STARTED))


def test_a_failed_call_says_its_error_and_the_line_it_failed_on():
    verdict = invoke_verdict(_invoked(FAILURE, FAILED_TAIL, error="Unhandled"))
    assert verdict.tone == "bad"
    assert verdict.headline == "Failed with KeyError: 'customer_id'"
    assert verdict.detail.startswith("Line 2 of app.py, in handler · ran 12 ms, warm · request 5c2bd1c6")


def test_a_call_that_worked_says_what_it_returned_and_how_it_started():
    verdict = invoke_verdict(_invoked({"statusCode": 200, "body": "ok"}, OK_TAIL))
    assert verdict.headline.startswith("Worked, but used 121 of its 128 MB")
    assert verdict.tone == "warn"
    assert "cold start" in verdict.detail


def test_a_dry_run_and_a_timeout_have_verdicts_of_their_own():
    dry = _invoked(None, "")
    dry.dry_run = True
    assert invoke_verdict(dry).headline == "You may invoke orders-etl"
    timed_out = {"errorType": "Sandbox.Timedout", "errorMessage": "Task timed out after 3.00 seconds"}
    verdict = invoke_verdict(_invoked(timed_out, FAILED_TAIL, error="Unhandled", timeout=3))
    assert verdict.headline == "Timed out: it was still running when its 3 s timeout ran out"


def test_failing_place_prefers_the_functions_own_code():
    failure = {"stackTrace": ['  File "/var/task/etl.py", line 22, in handler\n',
                              '  File "/var/runtime/boto3/x.py", line 9, in call\n']}
    assert failing_place(failure) == "line 22 of etl.py, in handler"
    assert failing_place({"stackTrace": []}) == ""


def test_the_checks_a_call_passed_are_only_what_was_read():
    passed = invoke_passing(_invoked({"ok": True}, OK_TAIL))
    assert passed[0] == "No error"
    assert not any(check.startswith("Memory") for check in passed)
    assert "Warm start" not in passed
    failed = invoke_passing(_invoked(FAILURE, FAILED_TAIL, error="Unhandled"))
    assert "No error" not in failed and "Memory: 31% used" in failed and "Warm start" in failed


def test_the_cli_command_carries_a_short_event_inline_and_a_long_one_in_a_file():
    fn = Function("orders-etl", region=REGION)
    short = invoke_command(fn, b'{"order_id": 42}', qualifier="live")
    assert short == ("aws lambda invoke --function-name orders-etl --qualifier live --region us-east-1 "
                     "--cli-binary-format raw-in-base64-out --payload '{\"order_id\":42}' --log-type Tail answer.json")
    long = invoke_command(fn, json.dumps({"rows": ["x" * 400]}).encode())
    assert "--payload file://event.json" in long
    quoted = invoke_command(fn, b'{"name": "O\'Brien"}')
    assert "--payload file://event.json" in quoted


def _logged_run(request_id: str, at: datetime, event: dict, *, fails: bool) -> list[LogEvent]:
    stream = "2026/12/05/[$LATEST]abc"
    lines = [f"START RequestId: {request_id} Version: $LATEST",
             json.dumps({"level": "INFO", "message": "got event", "event": event})]
    if fails:
        lines.append("[ERROR] KeyError: 'customer_id'")
    lines.append(f"REPORT RequestId: {request_id}\tDuration: 10.00 ms\tBilled Duration: 10 ms\t"
                 "Memory Size: 128 MB\tMax Memory Used: 40 MB")
    return [LogEvent(at + timedelta(milliseconds=index), text, stream, request_id)
            for index, text in enumerate(lines)]


def test_starting_events_lead_with_what_its_own_runs_logged_then_its_triggers_then_samples():
    failed = _logged_run("a1", STARTED, {"key": "bad.json"}, fails=True)
    worked = _logged_run("b2", STARTED - timedelta(minutes=5), {"key": "good.json"}, fails=False)
    runs = split_runs(failed + worked)
    queue = "arn:aws:sqs:eu-west-1:123456789012:orders"
    triggers = [Trigger("SQS queue", "orders", queue), Trigger("S3 bucket", "acme-uploads"),
                Trigger("AWS account", "123456789012")]
    events = starting_events(triggers, runs)
    labels = [event.label for event in events]
    assert labels[:4] == ["Last failed run", "Last good run", "SQS message", "S3 upload"]
    assert labels[4] == "Empty" and len(labels) == len(set(labels))
    assert json.loads(events[0].event) == {"key": "bad.json"} and events[0].request_id == "a1"
    assert events[0].note == "KeyError"
    sqs = json.loads(events[2].event)["Records"][0]
    assert sqs["eventSourceARN"] == queue and sqs["awsRegion"] == "eu-west-1"
    assert json.loads(events[3].event)["Records"][0]["s3"]["bucket"]["name"] == "acme-uploads"


def test_runs_since_keeps_only_the_runs_that_began_after_the_call_was_sent():
    sample = {"read_at": "x",
              "runs": [{"start": "2026-12-05T14:02:12Z", "key": "new"}, {"start": "2026-12-05T13:00:00Z", "key": "old"}],
              "running": [{"started": "2026-12-05T14:02:12Z"}, {"started": "2026-12-05T13:00:00Z"}]}
    shown = lambda_invoke.runs_since(sample, STARTED)
    assert [run["key"] for run in shown["runs"]] == ["new"]
    assert len(shown["running"]) == 1


def _client(core: LambdaAnalyzer) -> TestClient:
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


@pytest.fixture(autouse=True)
def soon_settled(monkeypatch):
    """
    No test's log is followed after its calls answered, but where the test says so.
    """
    monkeypatch.setattr(invoke_calls, "SETTLES_WITHIN", timedelta(0))


def _look(client: TestClient, name: str = "etl-nightly", **asked: object) -> dict:
    answer = client.get(f"{BASE}/{name}/invoke/calls", headers=HEADERS, params=asked)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _look_until(client: TestClient, is_so: Callable[[list[dict]], bool]) -> list[dict]:
    give_up = time.monotonic() + WAIT_SECONDS
    while time.monotonic() < give_up:
        calls = _look(client)["calls"]
        if is_so(calls):
            return calls
        time.sleep(0.02)
    raise AssertionError(f"the calls never got there: {[(call['label'], call['state']) for call in calls]}")


def _send(client: TestClient, label: str, event: str = "{}", **asked: object) -> dict:
    answer = client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": event, "label": label, **asked})
    assert answer.status_code == 200, answer.text
    return answer.json()


def _are_over(calls: list[dict]) -> bool:
    return all(call["state"] not in invoke_calls.UNANSWERED for call in calls)


def test_the_setup_offers_what_it_can_run_and_events_shaped_like_its_triggers(seeded):  # noqa: F811
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking({"ok": True})))
    answer = client.get(f"{BASE}/etl-nightly/invoke/setup", headers=HEADERS)
    assert answer.status_code == 200, answer.text
    setup = answer.json()
    assert setup["function"] == "etl-nightly" and setup["timeout_s"] == 900
    assert setup["qualifiers"][0] == {"name": "$LATEST", "kind": "latest", "version": ""}
    labels = [event["label"] for event in setup["events"]]
    assert "SQS message" in labels and "S3 upload" in labels and "Empty" in labels
    assert client.get(f"{BASE}/nope/invoke/setup", headers=HEADERS).status_code == 404


def test_a_call_ends_in_the_call_as_the_tab_draws_it(seeded):  # noqa: F811
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking(FAILURE, tail=FAILED_TAIL, error="Unhandled")))
    assert _send(client, "  No   customer ", '{"order_id": 42}')["number"] == 1
    call, = _look_until(client, _are_over)
    assert (call["label"], call["event"], call["state"]) == ("No customer", '{"order_id": 42}', "answered")
    page = call["page"]
    assert page["verdict"]["headline"] == "Failed with KeyError: 'customer_id'" and page["verdict"]["tone"] == "bad"
    assert page["request_id"] == RID and page["ok"] is False and page["function_error"] == "Unhandled"
    assert page["answer"]["errorType"] == "KeyError" and page["answer_is_json"] is True
    assert page["run"]["request_id"] == RID and page["run"]["lines"]
    assert page["findings"][0]["level"] == "warn" and page["duration_ms"] == 12.0
    assert page["command"].startswith("aws lambda invoke --function-name etl-nightly")
    job = client.get(f"/api/jobs/{call['job']}", headers=HEADERS).json()
    assert job["state"] == "done"


def test_an_event_that_cant_be_sent_is_refused_before_anything_runs(seeded):  # noqa: F811
    calls: list[dict] = []
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking({"ok": True}, calls=calls)))
    refused = client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": "{order_id: }"})
    assert refused.status_code == 400 and "looks like JSON but isn't" in refused.json()["message"]
    assert not calls


class _Held:
    """
    invoking()'s clients, but each call writes its run's first lines to CloudWatch Logs and waits for `release`, the way
    a long run's lines arrive while it's under way. Its request ID and its order number are the event's.
    """

    def __init__(self) -> None:
        self.release = threading.Event()
        self.sent: list[int] = []
        make = invoking({"ok": True}, tail=OK_TAIL)["lambda"]

        def factory(region: str) -> object:
            client = make(region)
            answer = client._handlers["invoke"]

            def invoke(**params: object) -> dict:
                if params.get("InvocationType") == "DryRun":
                    return answer(**params)
                order = json.loads(params["Payload"])["order"]
                self.sent.append(order)
                self._write(order)
                assert self.release.wait(WAIT_SECONDS)
                return {**answer(**params), "ResponseMetadata": {"RequestId": _request_of(order)}}

            client._handlers["invoke"] = invoke
            return client

        self.clients = {"lambda": factory}

    def _write(self, order: int) -> None:
        now = datetime.now(timezone.utc)
        put_logs("/aws/lambda/etl-nightly",
                 [(now, f"START RequestId: {_request_of(order)} Version: $LATEST"),
                  (now + timedelta(milliseconds=5), f"loading order {order}")],
                 stream=f"2026/12/05/[$LATEST]live{order}")


def _request_of(order: int) -> str:
    return str(uuid.UUID(int=order))


@pytest.fixture
def held(seeded, monkeypatch):  # noqa: F811
    monkeypatch.setattr(invoke_calls, "LINES_EVERY", 0.05)
    held = _Held()
    held.client = _client(LambdaAnalyzer(region=REGION, clients=held.clients))
    yield held
    held.release.set()
    _look_until(held.client, _are_over)


def test_calls_run_side_by_side_each_with_its_own_lines(held):
    for order in (1, 2):
        _send(held.client, f"Order {order}", json.dumps({"order": order}))
        _look_until(held.client, lambda calls: bool(calls[-1]["run"]))
    calls = _look(held.client)["calls"]
    assert [call["state"] for call in calls] == ["running", "running"]
    assert [call["run"]["lines"][-1]["text"] for call in calls] == ["loading order 1", "loading order 2"]

    held.release.set()
    calls = _look_until(held.client, _are_over)
    assert [call["page"]["request_id"] for call in calls] == [_request_of(1), _request_of(2)]
    assert all(call["run"] is None for call in calls)


def test_an_answers_lines_get_their_times_from_the_log_once_its_there(held, monkeypatch):
    monkeypatch.setattr(invoke_calls, "SETTLES_WITHIN", timedelta(seconds=WAIT_SECONDS))
    _send(held.client, "Order 1", '{"order": 1}')
    _look_until(held.client, lambda calls: bool(calls[0]["run"]))
    held.release.set()
    call, = _look_until(held.client, _are_over)
    assert call["page"]["logs_from"] == "tail" and _look(held.client)["is_watched"] is True

    report = f"REPORT RequestId: {_request_of(1)}\tDuration: 5000.00 ms\tBilled Duration: 5000 ms\tMemory Size: 128 MB"
    boto3.client("logs", region_name=REGION).put_log_events(
        logGroupName="/aws/lambda/etl-nightly", logStreamName="2026/12/05/[$LATEST]live1",
        logEvents=[{"timestamp": int(time.time() * 1000), "message": report}])
    call, = _look_until(held.client, lambda calls: calls[0]["page"]["logs_from"] == "cloudwatch")
    assert "loading order 1" in [line["text"] for line in call["page"]["run"]["lines"]]


def test_calls_past_the_most_at_once_wait_and_can_be_taken_back(held, monkeypatch):
    for order in range(invoke_calls.CALLS_AT_ONCE):
        _send(held.client, f"Order {order}", json.dumps({"order": order}))
    waiting = _send(held.client, "One more", '{"order": 99}')["number"]
    calls = _look_until(held.client, lambda calls: len(held.sent) == invoke_calls.CALLS_AT_ONCE)
    assert calls[-1]["state"] == "waiting"

    url = f"{BASE}/etl-nightly/invoke/calls"
    assert held.client.delete(f"{url}/1", headers=HEADERS).status_code == 409
    after = held.client.delete(f"{url}/{waiting}", headers=HEADERS).json()
    assert after["calls"][-1]["state"] == "cancelled"
    monkeypatch.setattr(invoke_calls, "WAITING_MOST", 0)
    refused = held.client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": '{"order": 100}'})
    assert refused.status_code == 409 and "waiting already" in refused.json()["message"]

    held.release.set()
    _look_until(held.client, _are_over)
    assert 99 not in held.sent


def test_a_call_waiting_when_the_server_stops_is_never_sent(held):
    calls = invoke_calls.FunctionCalls()
    job = invoke_calls.Job("lambda_functions", "invoke", "invoke()", {})
    call = calls.add("Order 1", invoke_calls.InvokeAsked("etl-nightly"), b"{}", job)
    job.stop.set()
    assert calls.begin(call) is False and call.sent_at is None


def test_a_look_answers_what_changed_and_clearing_forgets_what_is_over(seeded):  # noqa: F811
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking({"ok": True}, tail=OK_TAIL)))
    _send(client, "One")
    _look_until(client, _are_over)
    seen = _look(client)
    _send(client, "Two")
    _look_until(client, lambda calls: len(calls) == 2 and _are_over(calls))
    changed = _look(client, board=seen["board"], after=seen["version"])
    assert changed["numbers"] == [1, 2] and [call["label"] for call in changed["calls"]] == ["Two"]
    assert len(_look(client, board="another", after=seen["version"])["calls"]) == 2
    cleared = client.delete(f"{BASE}/etl-nightly/invoke/calls", headers=HEADERS).json()
    assert cleared["numbers"] == [] and cleared["version"] > changed["version"]


def test_a_call_aws_refuses_says_why(seeded):  # noqa: F811
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking({"ok": True})))
    client.post(f"{BASE}/nope/invoke", headers=HEADERS, json={"event": "{}"})
    give_up = time.monotonic() + WAIT_SECONDS
    while _look(client, "nope")["calls"][0]["state"] != "failed":
        assert time.monotonic() < give_up
        time.sleep(0.02)
    assert "nope" in _look(client, "nope")["calls"][0]["notes"][0]["text"]


def _run(key: str, *, after_s: float) -> dict:
    start = (STARTED + timedelta(seconds=after_s)).isoformat()
    return {"key": key, "request_id": key, "start": start}


def test_each_call_gets_the_first_free_run_that_began_after_it():
    first, second = Awaited(1, STARTED), Awaited(2, STARTED + timedelta(seconds=10))
    runs = [_run("b", after_s=10.4), _run("a", after_s=0.3), _run("before", after_s=-60)]
    assert {number: run["key"] for number, run in match_runs([second, first], runs, set()).items()} == {1: "a", 2: "b"}


def test_a_run_an_answered_call_has_is_no_other_calls_and_one_given_is_kept():
    kept = Awaited(1, STARTED, given="b")
    runs = [_run("a", after_s=0.3), _run("b", after_s=0.4)]
    assert match_runs([kept, Awaited(2, STARTED)], runs, set())[1]["key"] == "b"
    assert match_runs([kept, Awaited(2, STARTED)], runs, {"b"}) == {1: runs[0]}


@pytest.mark.parametrize("since", ["", "2026-12-05T14:02:11Z"])
def test_the_lines_feed_takes_a_moment_to_start_from(since):
    from aws_analyzer.server.feeds import FEEDS, FeedProblem, feed_params

    feed = FEEDS[("lambda_functions", "lines")]
    given = {"name": "etl", **({"since": since} if since else {})}
    assert feed_params(feed, given) == given
    with pytest.raises(FeedProblem, match="isn't a time"):
        feed.make(object(), {"name": "etl", "since": "last tuesday"})
