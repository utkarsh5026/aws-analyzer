"""
One Lambda run's page: how far a run got in its code (run_path), what sets it apart from the other runs (run_compare),
its story (run_story, run_code), and the three endpoints that answer it (server/lambda_run.py) on moto's etl-nightly.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import boto3
import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.codemap.model import AwsCall, CodeMap, EventField
from aws_analyzer.lambda_functions.analysis.logs import LogRun, split_runs
from aws_analyzer.lambda_functions.analysis.run_compare import compare_run, text_fields
from aws_analyzer.lambda_functions.analysis.run_path import (
    MAYBE, NOT_REACHED, RAN, STOPPED, logging_lines, run_path,
)
from aws_analyzer.lambda_functions.analysis.run_story import (
    StoryFacts, added_lines, failing_spot, likely_caller, run_story, time_parts,
)
from aws_analyzer.lambda_functions.analysis.runs import RunRow
from aws_analyzer.lambda_functions.models import (
    AsyncConfig, FileChange, Function, FunctionDetail, LogEvent, QueueState, Trigger,
)
from aws_analyzer.lambda_functions.run_reads import compared_window
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from test_lambda_functions import CODE, REGION, RID, aws, lambda_clients, put_logs, role, seeded  # noqa: F401

START = datetime(2026, 11, 9, 14, tzinfo=timezone.utc)
STREAM = "2026/11/09/[$LATEST]abc"
TOKEN = "t0ken-for-tests"
QUEUE = "arn:aws:sqs:us-east-1:123456789012:orders-queue"
DLQ = "arn:aws:sqs:us-east-1:123456789012:orders-dlq"

ETL = '''import boto3

def handler(event, context):
    loaded = 0
    for row in event["rows"]:
        if row.get("skip"):
            continue
        db.insert("orders", row)
        table.put_item(Item=row["customer_id"])
        loaded += 1
    else:
        note("done")
    try:
        flush()
    except OSError:
        retry()
    print(f"loaded {loaded} orders")
    return loaded
'''


def states_of(source: str, line: int, **kwargs) -> dict[int, str]:
    path = run_path(source, line, **kwargs)
    assert path is not None
    return path.states


def a_run(request_id: str, *lines: tuple[float, str], ms: float = 1000, minutes: float = 0,
          version: str = "$LATEST", done: bool = True) -> LogRun:
    """
    A run whose own lines are (seconds from its start, text), `minutes` after START, with Lambda's lines around them.
    """
    began = START + timedelta(minutes=minutes)
    stream = f"2026/11/09/[{version}]{request_id}"
    ended = began + timedelta(milliseconds=ms)
    texts = [(began, f"START RequestId: {request_id} Version: {version}"),
             *((began + timedelta(seconds=at), text) for at, text in lines)]
    if done:
        texts += [(ended, f"END RequestId: {request_id}"), (ended, (
            f"REPORT RequestId: {request_id}\tDuration: {ms} ms\tBilled Duration: {ms} ms\tMemory Size: 1024 MB\t"
            "Max Memory Used: 100 MB"))]
    events = [LogEvent(time=moment, message=text, stream=stream, request_id=request_id) for moment, text in texts]
    return next(run for run in split_runs(events) if run.request_id == request_id)


def key_error(line: int = 9, file: str = "etl.py", key: str = "customer_id") -> str:
    return (f"[ERROR] KeyError: '{key}'\nTraceback (most recent call last):\n"
            f'  File "/var/task/{file}", line {line}, in handler\n    row["{key}"]')


def rows_of(*runs: LogRun) -> list[RunRow]:
    return [RunRow(run, {}) for run in runs]


def test_a_failed_runs_lines_ran_up_to_the_one_that_failed():
    states = states_of(ETL, 9, stopped=True)
    assert [states[line] for line in (3, 4, 5, 6, 8)] == [RAN] * 5
    assert states[7] == MAYBE and states[9] == STOPPED
    assert states[10] == MAYBE, "an earlier round of the loop may have run it"
    assert states[12] == NOT_REACHED and states[17] == NOT_REACHED and states[18] == NOT_REACHED


def test_a_run_that_stopped_in_an_except_passed_through_part_of_the_try():
    states = states_of(ETL, 16, stopped=True)
    assert states[14] == MAYBE and states[16] == STOPPED and states[17] == NOT_REACHED
    assert states[8] == MAYBE and states[4] == RAN


def test_the_other_branch_of_an_if_wasnt_reached():
    source = "def f(x):\n    if x:\n        a()\n    else:\n        b()\n    c()\n"
    states = states_of(source, 5, stopped=True)
    assert states[3] == NOT_REACHED and states[5] == STOPPED and states[6] == NOT_REACHED


def test_a_finished_run_ran_every_line_but_behind_a_branch():
    states = states_of(ETL, 3)
    assert states[4] == RAN and states[8] == MAYBE and states[18] == RAN
    early = states_of("def f(x):\n    if not x:\n        return\n    work(x)\n", 1)
    assert early[2] == RAN and early[4] == MAYBE, "it may have returned early"


def test_a_body_that_may_have_been_cut_short_isnt_said_to_have_run():
    caught = "def f(x):\n    try:\n        a()\n        b()\n    except KeyError:\n        c()\n    d(x)\n"
    assert states_of(caught, 1)[4] == MAYBE and states_of(caught, 7, stopped=True)[4] == MAYBE
    raised = caught.replace("c()", "raise")
    assert states_of(raised, 1)[4] == RAN and states_of(raised, 7, stopped=True)[4] == RAN
    returns = "def f(x):\n    with x as y:\n        if y:\n            return 1\n        a()\n    b()\n"
    assert [states_of(returns, 1)[line] for line in (3, 5, 6)] == [RAN, MAYBE, MAYBE]
    assert states_of(returns, 6, stopped=True)[5] == RAN, "it got past the return"
    hidden = "def f(x):\n    with suppress(KeyError):\n        a()\n    b()\n"
    assert states_of(hidden, 1)[3] == MAYBE
    inner = "def f(x):\n    def key(y):\n        return y\n    b(key)\n"
    assert states_of(inner, 1)[4] == RAN


def test_after_the_last_line_that_logged_anything_may_have_run():
    states = states_of(ETL, 4, last_seen=True)
    assert states[4] == RAN and states[8] == MAYBE and states[18] == MAYBE
    assert STOPPED not in states.values() and NOT_REACHED not in states.values()


def test_code_that_doesnt_parse_or_holds_no_function_has_no_path():
    assert run_path("def f(:\n", 1, stopped=True) is None
    assert run_path("x = 1\n", 1, stopped=True) is None
    assert run_path(ETL, 400, stopped=True) is None


def test_writes_are_told_by_their_names():
    source = ("def f(db, items, cursor, s):\n    db.insert('t', 1)\n    items.insert(0, 1)\n    seen.update(s)\n"
              "    cursor.execute('SELECT 1')\n    cursor.execute('DELETE FROM t')\n    self.queue.send(1)\n")
    assert [write.line for write in run_path(source, 1).writes] == [2, 6, 7]


def test_a_log_line_is_matched_to_the_call_that_wrote_it():
    source = ('def f(n, log):\n    print(f"loaded {n} orders")\n    log.info("wrote %s rows to %s", n, "t")\n'
              '    print(n)\n    print("same thing")\n    print("same thing")\n')
    texts = ["loaded 1,172 orders", "wrote 4 rows to orders", "7", "same thing"]
    assert logging_lines(source, 2, texts) == [2, 3, None, None]


def test_new_lines_are_read_from_the_diff():
    change = FileChange("etl.py", "changed", lines=["@@ -1,3 +1,4 @@", " a", "-b", "+B", "+new", " c",
                                                    "@@ -20,2 +21,3 @@", " x", "+y"])
    assert added_lines(change) == {2, 3, 22}
    assert added_lines(None) == set()


def test_text_lines_give_fields_to_compare():
    run = a_run("a", (0.1, "loading 4,812 rows from s3://acme/orders/b-1.json"), (0.2, "source=mobile-v3 took 12 seconds"),
                (0.3, key_error()))
    assert text_fields(run) == {"file": "s3://acme/orders/b-1.json", "folder": "s3://acme/orders/", "rows": 4812.0,
                                "source": "mobile-v3"}


def test_a_field_only_the_failing_runs_share_leads():
    failed = [a_run(f"f{n}", (0.1, f"source=mobile-v3 order=o-{n}"), (0.5, key_error()), minutes=n) for n in range(4)]
    good = [a_run(f"g{n}", (0.1, f"source=web order=o-{n + 50}"), minutes=10 + n) for n in range(6)]
    found = compare_run(rows_of(*failed, *good), failed[0], timeout=60)
    assert found.headline == "source = mobile-v3: all of the 4 runs that failed this way, none of the 6 good ones"
    assert "not proof" in found.detail
    assert found.fields[0].name == "source" and found.fields[0].differs
    assert "order" not in [each.name for each in found.fields], "an ID says nothing about the other runs"
    assert found.nearest.request_id == "g0"
    assert found.nearest.fields[0].differs


def test_a_number_is_compared_by_how_big_it_is():
    failed = [a_run(f"f{n}", (0.1, f"read {5000 + n} rows"), (0.5, key_error()), minutes=n) for n in range(3)]
    good = [a_run(f"g{n}", (0.1, f"read {100 + n} rows"), minutes=10 + n) for n in range(8)]
    found = compare_run(rows_of(*failed, *good), failed[1], timeout=60)
    assert found.fields[0].test == "rows ≥ 5,000" and found.fields[0].good == 0


def test_the_same_error_on_another_line_is_another_failure():
    here = [a_run(f"f{n}", (0.5, key_error(9)), minutes=n) for n in range(3)]
    there = [a_run(f"t{n}", (0.5, key_error(20)), minutes=5 + n) for n in range(3)]
    good = [a_run(f"g{n}", (0.1, "ok"), minutes=10 + n) for n in range(3)]
    assert compare_run(rows_of(*here, *there, *good), here[0], timeout=60).like == 3


def test_a_comparison_says_when_it_cant_tell():
    failed = a_run("f", (0.5, key_error()))
    good = [a_run(f"g{n}", (0.1, "ok"), minutes=n + 1) for n in range(3)]
    assert compare_run(rows_of(failed, *good), failed).headline == "Too few runs to compare"
    alike = [a_run(f"f{n}", (0.5, key_error()), minutes=n) for n in range(3)]
    assert compare_run(rows_of(*alike, *good), alike[0]).headline == "Nothing they logged tells them apart"
    assert compare_run(rows_of(*good), good[0]).headline == "It ran like the others"
    assert compare_run(rows_of(failed), failed).nearest is None


def test_a_slow_run_is_compared_with_the_quick_ones():
    slow = [a_run(f"s{n}", (0.1, "source=batch"), ms=9000, minutes=n) for n in range(3)]
    quick = [a_run(f"q{n}", (0.1, "source=web"), ms=1000, minutes=10 + n) for n in range(9)]
    found = compare_run(rows_of(*slow, *quick), slow[0])
    assert found.like_words == "took over 2.00 s" and found.fields[0].test == "source = batch"


def test_the_same_input_seen_again_is_counted():
    first = a_run("f", (0.1, "reading b-2.json"), (0.5, key_error()))
    again = a_run("r", (0.1, "reading b-2.json"), (0.5, key_error()), minutes=1)
    others = [a_run(f"g{n}", (0.1, f"reading b-{n + 5}.json"), minutes=n + 2) for n in range(6)]
    same = compare_run(rows_of(first, again, *others), first).same_input
    assert (same.failed, same.worked, same.request_ids) == (1, 0, ["r"])
    greeting = [a_run(f"h{n}", (0.1, "version 2 started"), minutes=n) for n in range(6)]
    assert compare_run(rows_of(*greeting), greeting[0]).same_input is None


def test_a_runs_time_is_cut_at_its_log_lines():
    run = a_run("a", (0.04, "loading"), (12.6, "wrote 2,000 rows"), (12.7, "and more"), (27.9, "wrote 4,000 rows"),
                ms=41_000)
    parts = time_parts(run)
    assert [round(part.seconds, 1) for part in parts] == [12.7, 15.2, 13.1]
    assert [part.after for part in parts] == ["loading", "and more", "wrote 4,000 rows"]
    assert time_parts(a_run("b", (0.1, "x"), done=False)) == []


def sqs() -> Trigger:
    return Trigger("SQS queue", "orders-queue", arn=QUEUE)


def s3() -> Trigger:
    return Trigger("S3 bucket", "acme-uploads", arn="arn:aws:s3:::acme-uploads")


def a_field(*path: str) -> EventField:
    return EventField(path=path, file="etl.py", line=5, required=True)


def test_the_caller_is_told_by_the_event_the_code_or_being_the_only_one():
    run = a_run("a", (0.1, "hi"))
    logged = a_run("b", (0.1, '{"level": "INFO", "message": "got", "event": {"Records": [{"eventSource": "aws:s3"}]}}'))
    assert likely_caller([sqs(), s3()], [], logged).trigger.source == "acme-uploads"
    by_code = likely_caller([sqs(), s3()], [a_field("Records", "[]", "body")], run)
    assert by_code.trigger.source == "orders-queue" and by_code.basis.startswith("Most likely")
    assert likely_caller([s3()], [], run).trigger.source == "acme-uploads"
    unknown = likely_caller([sqs(), s3()], [], run)
    assert unknown.trigger is None and "doesn't record" in unknown.basis
    assert likely_caller([], [], run).trigger is None


def a_story(run: LogRun, trigger: Trigger | None = None, **detail):
    fn = Function("etl", timeout=60, memory=1024)
    path = run_path(ETL, 9, stopped=True)
    facts = StoryFacts(fn, FunctionDetail(fn, triggers=[trigger] if trigger else [], **detail), CodeMap(fn, "etl.handler"),
                       {"etl.py": [path]}, new_since="3")
    return run_story(run, facts)


def test_a_failed_runs_story():
    queue = QueueState("orders-queue", arn=QUEUE, dead_letter_arn=DLQ, max_receives=5)
    story = a_story(a_run("a", (0.1, "reading"), (0.8, key_error())), sqs(), queues={QUEUE: queue})
    assert story.verdict.headline == "It needed 'customer_id', and the data it was given didn't have it"
    assert story.verdict.detail == ("Line 9 of etl.py failed 800 ms in. That line is new: version 3 doesn't have it.")
    assert [(stop.name, stop.state) for stop in story.stops] == [("db.insert", RAN), ("table.put_item", STOPPED)]
    assert story.next_step.endswith("After 5 tries in all it moves to orders-dlq.")
    assert story.left_behind.startswith("db.insert (line 8) came before the line that failed")
    assert story.advice.steps


def test_what_happens_next_follows_the_caller():
    failed = a_run("a", (0.8, key_error()))
    dropped = a_story(failed, s3(), async_config=AsyncConfig(retries=2))
    assert dropped.next_step == ("Lambda tries it up to 2 more times; an event that still fails is dropped: nothing "
                                 "keeps it.")
    web = a_story(failed, Trigger("Function URL", "https://x"))
    assert "doesn't try it again" in web.next_step
    fine = a_story(a_run("b", (0.1, "ok")), s3())
    assert fine.next_step == "" and fine.left_behind == ""


def test_a_verdict_for_each_way_a_run_ends():
    late = "2026-11-09T14:01:00.000Z a Task timed out after 60.00 seconds"
    cut_off = a_story(a_run("a", (0.1, "reading b-2.json"), (60, late), ms=60_000))
    assert cut_off.verdict.headline == "Lambda cut it off at its 60 s limit"
    assert cut_off.verdict.detail.endswith("The last thing it logged was: reading b-2.json")
    assert a_story(a_run("b", (0.1, "ok"), ms=40_000)).verdict.tone == "warn"
    assert a_story(a_run("c", (0.1, "ok"))).verdict.headline == "It worked, in 1.00 s"
    assert a_story(a_run("d", (0.1, "ok"), done=False)).verdict.headline.startswith("It hasn't finished")


def test_a_refused_aws_call_is_found_in_the_code_without_a_traceback():
    denied = ("[ERROR] ClientError: An error occurred (AccessDeniedException) when calling the PutItem operation: "
              "User: arn:aws:sts::1:assumed-role/r/f is not authorized to perform: dynamodb:PutItem")
    run = a_run("a", (0.5, denied))
    call = AwsCall(service="dynamodb", operation="PutItem", access="writes", permission="dynamodb:PutItem",
                   file="etl.py", line=9, function="etl.handler", code="table.put_item(...)")
    fn = Function("etl", timeout=60, memory=1024)
    spot = failing_spot(run, CodeMap(fn, "etl.handler", aws=[call]))
    assert (spot.path, spot.line, spot.function) == ("etl.py", 9, "handler")
    assert a_story(run).verdict.headline == "Its role isn't allowed to call PutItem"
    twice = AwsCall(**{**vars(call), "line": 30})
    assert failing_spot(run, CodeMap(fn, "etl.handler", aws=[call, twice])) is None, "two calls: it could be either"


def test_the_day_around_a_run():
    now = START + timedelta(days=5)
    assert compared_window(START, now) == (START - timedelta(hours=12), START + timedelta(hours=12))
    assert compared_window(START, START + timedelta(hours=1)) == (START - timedelta(hours=23),
                                                                  START + timedelta(hours=1))


@pytest.fixture
def client(seeded):  # noqa: F811
    core = LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})
    core._download = lambda url, most: CODE
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/lambda_functions/functions/etl-nightly/runs/{path}", params=params,
                      headers={TOKEN_HEADER: TOKEN})


def test_a_runs_page_is_its_log_then_its_code_then_the_others(client):
    first = _get(client, RID)
    assert first.status_code == 200
    page = first.json()
    assert page["function"] == "etl-nightly" and page["run"]["request_id"] == RID
    assert page["run"]["status"] == "failed" and page["verdict"]["tone"] == "bad"
    assert not any(line["matched"] for line in page["run"]["lines"]), "the ID was looked up, not searched for"
    side = _get(client, f"{RID}/story", at=page["run"]["start"]).json()
    assert side["code"]["file"] == "app.py" and side["code"]["line"] == 2
    assert [line["state"] for line in side["code"]["lines"]] == [RAN, STOPPED]
    assert side["stops"][-1]["state"] == STOPPED and side["means"] and side["steps"]
    assert "hunter2" not in _get(client, f"{RID}/story").text
    around = _get(client, f"{RID}/compare").json()
    assert around["runs"] >= 1 and around["comparison"]["headline"]


def test_a_run_that_isnt_there_and_a_time_that_isnt_one_say_so(client):
    missing = _get(client, "00000000-0000-0000-0000-000000000000")
    assert missing.status_code == 404 and "There's no run" in missing.json()["message"]
    assert _get(client, RID, at="yesterday").status_code == 400
    assert _get(client, RID, at="2026-11-09T14:00:00").status_code == 400
    assert client.get(f"/api/lambda_functions/functions/etl-nightly/runs/{RID}").status_code in (401, 403)
    gone = client.get(f"/api/lambda_functions/functions/nope/runs/{RID}", headers={TOKEN_HEADER: TOKEN})
    assert gone.status_code == 404 and "There's no function" in gone.json()["message"]


def test_a_retry_under_the_same_id_opens_the_try_asked_for(client):
    retried = "11111111-2222-4333-8444-555555555555"
    now = datetime.now(timezone.utc).replace(microsecond=0)
    tries = [now - timedelta(hours=9), now - timedelta(hours=5)]
    for number, began in enumerate(tries):
        put_logs("/aws/lambda/etl-nightly", [
            (began, f"START RequestId: {retried} Version: $LATEST"),
            (began + timedelta(seconds=1), f"REPORT RequestId: {retried}\tDuration: 1000 ms\tBilled Duration: 1000 ms\t"
                                           "Memory Size: 1024 MB\tMax Memory Used: 100 MB")],
            stream=f"2026/11/09/[$LATEST]try{number}")
    newest, first = _get(client, retried).json(), _get(client, retried, at=tries[0].isoformat()).json()
    assert newest["run"]["start"].startswith(f"{tries[1]:%Y-%m-%dT%H:%M}")
    assert first["run"]["start"].startswith(f"{tries[0]:%Y-%m-%dT%H:%M}")


def test_a_runs_page_reads_and_changes_nothing(client, monkeypatch):
    calls = []
    original = boto3.client("lambda", region_name=REGION)._make_api_call.__func__

    def watched(self, operation, params):
        calls.append(operation)
        return original(self, operation, params)

    monkeypatch.setattr("botocore.client.BaseClient._make_api_call", watched)
    for part in (RID, f"{RID}/story", f"{RID}/compare"):
        assert _get(client, part).status_code == 200
    assert calls and all(name.startswith(("Get", "List", "Describe", "Filter")) for name in calls), sorted(set(calls))
