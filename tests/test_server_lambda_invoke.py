"""
A Lambda function's Invoke tab (src/aws_analyzer/server/lambda_invoke.py, its routes in invoke_routes.py, and the pure
analysis in lambda_functions/analysis/invoke_story.py): what the tab starts from, the call as a job whose lines arrive
while it runs, and what the call comes down to. moto can't run a function, so Invoke is test_lambda_invoke's handler.
"""

from __future__ import annotations

import json
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.invoke import Invoked, tail_events
from aws_analyzer.lambda_functions.analysis.invoke_story import (
    failing_place, invoke_command, invoke_passing, invoke_verdict, starting_events,
)
from aws_analyzer.lambda_functions.analysis.logs import split_runs
from aws_analyzer.lambda_functions.models import Function, LogEvent, Trigger
from aws_analyzer.server import lambda_invoke
from aws_analyzer.server.app import TOKEN_HEADER, create_app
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


def _events(client: TestClient, job_id: str) -> list[tuple[str, dict]]:
    with client.stream("GET", f"/api/jobs/{job_id}/events?token={TOKEN}") as stream:
        body = "".join(stream.iter_text())
    events, kind = [], ""
    for line in body.splitlines():
        if line.startswith("event: "):
            kind = line[len("event: "):]
        elif line.startswith("data: "):
            events.append((kind, json.loads(line[len("data: "):])))
    return events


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


def test_a_call_is_a_job_that_ends_in_the_call_as_the_tab_draws_it(seeded):  # noqa: F811
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking(FAILURE, tail=FAILED_TAIL, error="Unhandled")))
    started = client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": '{"order_id": 42}'})
    assert started.status_code == 200, started.text
    events = _events(client, started.json()["job"]["id"])
    kinds = [kind for kind, _ in events]
    assert kinds[0] == "sent" and kinds[-2:] == ["invoked", "done"]
    page = dict(events)["invoked"]["page"]
    assert page["verdict"]["headline"] == "Failed with KeyError: 'customer_id'" and page["verdict"]["tone"] == "bad"
    assert page["request_id"] == RID and page["ok"] is False and page["function_error"] == "Unhandled"
    assert page["answer"]["errorType"] == "KeyError" and page["answer_is_json"] is True
    assert page["run"]["request_id"] == RID and page["run"]["lines"]
    assert page["findings"][0]["level"] == "warn" and page["duration_ms"] == 12.0
    assert page["command"].startswith("aws lambda invoke --function-name etl-nightly")


def test_an_event_that_cant_be_sent_is_refused_before_anything_runs(seeded):  # noqa: F811
    calls: list[dict] = []
    client = _client(LambdaAnalyzer(region=REGION, clients=invoking({"ok": True}, calls=calls)))
    refused = client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": "{order_id: }"})
    assert refused.status_code == 400 and "looks like JSON but isn't" in refused.json()["message"]
    assert not calls


def _slow_invoking(answer: dict, tail: str, *, group: str, release: threading.Event) -> dict:
    """
    invoking()'s clients, but the call writes its run's lines to CloudWatch Logs first and waits for `release`, the
    way a long run's lines arrive while it's under way.
    """
    clients = invoking(answer, tail=tail)
    make = clients["lambda"]

    def factory(region):
        client = make(region)
        answer_now = client._handlers["invoke"]

        def invoke(**params):
            now = datetime.now(timezone.utc)
            put_logs(group, [(now, f"START RequestId: {RID} Version: $LATEST"),
                             (now + timedelta(milliseconds=5), "loading order 42")],
                     stream="2026/12/05/[$LATEST]live")
            assert release.wait(WAIT_SECONDS)
            return answer_now(**params)

        client._handlers["invoke"] = invoke
        return client

    return {"lambda": factory}


def test_its_lines_arrive_while_the_call_is_under_way_and_a_second_call_waits(seeded, monkeypatch):  # noqa: F811
    monkeypatch.setattr(lambda_invoke, "LINES_EVERY", 0.05)
    release = threading.Event()
    clients = _slow_invoking({"ok": True}, OK_TAIL, group="/aws/lambda/etl-nightly", release=release)
    client = _client(LambdaAnalyzer(region=REGION, clients=clients))
    started = client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": ""})
    job_id = started.json()["job"]["id"]
    busy = client.post(f"{BASE}/etl-nightly/invoke", headers=HEADERS, json={"event": ""})
    assert busy.status_code == 409 and "still running the last call" in busy.json()["message"]

    give_up = time.monotonic() + WAIT_SECONDS
    seen: list[str] = []
    while "lines" not in seen and time.monotonic() < give_up:
        job = client.get(f"/api/jobs/{job_id}", headers=HEADERS).json()
        seen = [event["kind"] for event in job["events_after"]]
        time.sleep(0.05)
    release.set()
    events = _events(client, job_id)
    kinds = [kind for kind, _ in events]
    assert kinds.index("lines") < kinds.index("invoked")
    lines = next(data for kind, data in events if kind == "lines")
    assert lines["runs"][0]["request_id"] == RID
    assert [line["text"] for line in lines["runs"][0]["lines"]][-1] == "loading order 42"
    assert lines["running"] and lines["running"][0]["request_id"] == RID


@pytest.mark.parametrize("since", ["", "2026-12-05T14:02:11Z"])
def test_the_lines_feed_takes_a_moment_to_start_from(since):
    from aws_analyzer.server.feeds import FEEDS, FeedProblem, feed_params

    feed = FEEDS[("lambda_functions", "lines")]
    given = {"name": "etl", **({"since": since} if since else {})}
    assert feed_params(feed, given) == given
    with pytest.raises(FeedProblem, match="isn't a time"):
        feed.make(object(), {"name": "etl", "since": "last tuesday"})
