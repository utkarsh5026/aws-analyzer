"""
aws-analyzer serve's Phase 3: a report's blocks as JSON (and the stylesheet they're drawn with), commands run as jobs
(progress, each report as it's shown, Stop, a second View when the first is busy) followed as Server-Sent Events,
and the live streams, read once however many pages follow them. The rest of the server is tests/test_server.py.
"""

from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3
import pytest
from starlette.websockets import WebSocketDisconnect
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer._kit.blockjson import _label, _report_json
from aws_analyzer._kit.blocks import _Cards, _Findings, _Next, _Note, _Table, _Tabs, _Text, _Title, _Tone
from aws_analyzer._kit.charts import _Bars
from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions import style as lambda_style
from aws_analyzer.lambda_functions.blocks.wiring import _Wiring
from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server import feeds as feeds_module
from aws_analyzer.server import live as live_module
from aws_analyzer.server.app import TOKEN_HEADER, _job_events, create_app
from aws_analyzer.server.feeds import FEEDS, Feed, FeedProblem, feed_params
from aws_analyzer.server.jobs import Job, JobStopped
from aws_analyzer.server.live import LiveHub, Sent
from aws_analyzer.server.runner import VIEWS_PER_SERVICE, CantRun, ReportRunner, Settings, style_of
from aws_analyzer.server.streams import WRONG_TOKEN, last_seen, sse_message

TOKEN = "t0ken-for-tests"
BUCKET = "acme-lake"
HEADERS = {TOKEN_HEADER: TOKEN}
WAIT_SECONDS = 10
DEMO = Path(__file__).resolve().parents[1] / ".claude" / "skills" / "demo" / "demo.py"


@pytest.fixture
def aws():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket=BUCKET)
        s3.put_object(Bucket=BUCKET, Key="raw/events.csv", Body=b"id,amount\n1,10\n2,20\n")
        s3.put_object(Bucket=BUCKET, Key="raw/more/a.json", Body=b'{"a": 1}')
        yield s3


@pytest.fixture
def runner(aws):
    view = S3View(S3Analyzer(region="us-east-1"), mode="html", progress="off")
    return ReportRunner(Settings(region="us-east-1"), views={"s3": view})


@pytest.fixture
def client(runner):
    with TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765")) as test_client:
        yield test_client


def _events(text: str) -> list[tuple[str, dict]]:
    """
    The messages of a Server-Sent Events body, heartbeats left out.
    """
    events = []
    for block in text.strip().split("\n\n"):
        lines = [line for line in block.splitlines() if not line.startswith(":")]
        if not lines:
            continue
        fields = dict(line.split(": ", 1) for line in lines)
        events.append((fields["event"], json.loads(fields["data"])))
    return events


def _wait_until(done, seconds: float = WAIT_SECONDS) -> None:
    deadline = time.monotonic() + seconds
    while not done():
        if time.monotonic() > deadline:
            raise AssertionError("waited too long")
        time.sleep(0.02)


class Gate:
    """
    A command for the main View that ticks progress until the test lets it go (or Stop stops it), so a job can be
    watched while it runs.
    """

    def __init__(self, view: S3View, *, total: int = 100):
        self.view, self.total = view, total
        self.started, self.go = threading.Event(), threading.Event()
        self.ticks = 0

    def summary(self, uri: str = "", **options: object) -> None:
        with self.view._progress("Scanning", "objects") as tick:
            self.started.set()
            while not self.go.is_set():
                self.ticks += 1
                tick(min(self.ticks, self.total), self.total)
                time.sleep(0.01)
        self.view._show([_Title("Summary held back"), _Note("done")])


class _StayingPage:
    """
    A request whose page never leaves, for following a job's stream without a server.
    """

    async def is_disconnected(self) -> bool:
        return False


@pytest.fixture
def gate(runner):
    view = runner._services["s3"].lanes[0].view
    held = Gate(view)
    view.summary = held.summary
    yield held
    held.go.set()



def test_each_shared_block_comes_as_its_parts():
    blocks = [_Title("Lambda functions", "the last 30 days"), _Cards([("Calls", "1,234"), ("Errors", "3", "warn")]),
              _Findings([("info", "A note."), ("warn", "Something's wrong: why.")]),
              _Table(["name", "state"], [["etl", _Tone("failing", "bad")], ["api", "ok"]], title="Functions"),
              _Next([("errors('etl')", "its errors")]), _Bars(["mon"], [3.0], ["3"]),
              _Tabs([("One", [_Note("in a tab", "ok")])])]
    report = _report_json(blocks, 50, lambda_style._LOOK, theme="console")
    kinds = [block["kind"] for block in report["blocks"]]
    assert kinds == ["title", "cards", "findings", "table", "next", "bars", "tabs"]
    title, cards, findings, table, steps, bars, tabs = report["blocks"]
    assert title["badge"] == lambda_style._BADGE and title["sub"] == "the last 30 days"
    assert cards["items"][1] == {"label": "Errors", "value": "3", "tone": "warn"}
    assert [item["level"] for item in findings["items"]] == ["warn", "info"]
    assert table["rows"][0] == ["etl", {"text": "failing", "tone": "bad"}] and table["max_rows"] == 50
    assert steps["items"] == [{"call": "errors('etl')", "why": "its errors", "why_parts": [{"text": "its errors"}],
                               "action": {"call": "errors('etl')", "command": "errors", "args": ["etl"], "kwargs": {}}}]
    assert bars["values"] == [3.0] and tabs["tabs"][0]["blocks"][0]["kind"] == "note"
    assert report["box_class"] == f"{lambda_style._ROOT} theme-console"
    assert json.loads(json.dumps(report)) == report


def test_a_block_with_no_json_drawing_comes_as_its_html_and_its_fields():
    wiring = _Wiring([("SQS", "orders", "", "")], ("etl", "python3.12"), [])
    report = _report_json([wiring], 50, lambda_style._LOOK)
    block = report["blocks"][0]
    assert block["kind"] == "html" and block["block"] == "Wiring" and block["label"] == ""
    assert "<style" not in block["html"]
    assert block["data"]["inputs"] == [["SQS", "orders", "", ""]] and block["data"]["center"] == ["etl", "python3.12"]


def test_a_block_drawn_as_html_is_labelled_by_its_title_or_first_heading():
    titled = _Wiring([("SQS", "orders", "", "")], ("etl", "python3.12"), [], title="How it's wired")
    folded = _Text("{}", title="Raw &amp; JSON")
    blocks = _report_json([titled], 50, lambda_style._LOOK)["blocks"]
    assert blocks[0]["label"] == "How it's wired"
    assert _label(folded, "<details><summary><b>Raw &amp; <i>JSON</i></b></summary></details>") == "Raw &amp; JSON"
    assert _label(object(), "<div><h4>Errors by <b>cause</b> &amp; why</h4></div>") == "Errors by cause & why"


def test_the_calls_a_report_names_come_as_actions():
    message = "Logs are kept forever: they cost money. See errors('etl', since='7d') or run aws logs put-retention-policy --log-group-name /aws/lambda/etl --retention-in-days 30"
    report = _report_json([_Findings([("warn", message)]), _Next([("ui.logs('etl', n=20)", "")])], 50,
                          lambda_style._LOOK)
    findings, steps = report["blocks"]
    python_call, cli = findings["items"][0]["actions"]
    assert python_call == {"call": "errors('etl', since='7d')", "command": "errors", "args": ["etl"],
                           "kwargs": {"since": "7d"}}
    assert cli["cli"] is True and cli["call"].startswith("aws logs put-retention-policy")
    assert steps["items"][0]["action"]["command"] == "logs" and steps["items"][0]["action"]["kwargs"] == {"n": 20}


def test_the_sentences_a_report_wrote_come_as_parts():
    message = "Logs are kept forever: they cost $12.40/month. See errors('etl', since='7d'). Then set a retention."
    report = _report_json([_Findings([("warn", message)]), _Note("Versioning is on: see bucket_info('b')."),
                           _Table(["what"], [["Run errors('etl') first."]], title="Warnings", prose_cols=(0,))],
                          50, lambda_style._LOOK)
    findings, note, table = report["blocks"]
    finding = findings["items"][0]
    assert finding["headline"] == [{"text": "Logs are kept forever"}]
    cost, see, then = finding["points"]
    assert cost == [{"text": "They cost "}, {"money": "$12.40/month"}, {"text": "."}]
    assert see[1]["call"] == "errors('etl', since='7d')" and see[1]["action"]["kwargs"] == {"since": "7d"}
    assert then == [{"text": "Then set a retention."}]
    assert note["lead"] == [{"text": "Versioning is on:"}] and note["body"][1]["action"]["command"] == "bucket_info"
    assert table["prose"]["0"][0][1]["call"] == "errors('etl')"


def test_a_chart_comes_with_its_html_until_the_page_draws_charts():
    bars = _report_json([_Bars(["mon"], [3.0], ["3"])], 50, lambda_style._LOOK)["blocks"][0]
    assert bars["kind"] == "bars" and bars["values"] == [3.0] and bars["html"].startswith("<div")
    titled = _report_json([_Bars(["mon"], [3.0], ["3"], title="Calls a day")], 50, lambda_style._LOOK)["blocks"][0]
    assert bars["label"] == "" and titled["label"] == "Calls a day"


def test_a_tables_cells_come_with_what_they_sort_by():
    table = _Table(["file", "size", "changed"], [["a.csv", "2 KB", "3d ago"], ["b.csv", "1.5 MB", "just now"],
                                                 ["c.csv", "", "1h ago"]])
    block = _report_json([table], 50, lambda_style._LOOK)["blocks"][0]
    assert block["sort_kinds"] == ["text", "number", "age"]
    assert [row[1] for row in block["sort_values"]] == [2048.0, 1572864.0, None]
    assert [row[0] for row in block["sort_values"]] == [None, None, None]


def test_a_services_stylesheet_is_plain_css_with_its_themes_rules():
    css = style_of("lambda_functions")
    assert css.startswith(f".{lambda_style._ROOT}") and "<style" not in css and "</style" not in css


def test_a_run_gives_each_report_as_blocks_and_its_html(client):
    answer = client.post("/api/run", json={"service": "s3", "command": "ls", "arguments": {"uri": f"s3://{BUCKET}/"}},
                         headers=HEADERS).json()
    assert answer["html"].startswith("<style")
    kinds = [block["kind"] for block in answer["reports"][0]["blocks"]]
    assert kinds[0] == "title" and "table" in kinds
    style = client.get("/api/style/s3", headers=HEADERS).json()
    assert style["css"] and "<style" not in style["css"]
    assert client.get("/api/style/nothing", headers=HEADERS).status_code == 400
    assert client.get("/api/style/s3").status_code == 403



def test_a_job_answers_at_once_then_streams_its_progress_reports_and_end(client, gate):
    started = client.post("/api/jobs", json={"service": "s3", "command": "summary",
                                             "arguments": {"uri": f"s3://{BUCKET}/"}}, headers=HEADERS).json()
    assert started["state"] == "running" and started["call"] == f"summary('s3://{BUCKET}/')"
    assert gate.started.wait(WAIT_SECONDS)
    _wait_until(lambda: client.get(f"/api/jobs/{started['id']}", headers=HEADERS).json()["progress"])
    listed = client.get("/api/jobs", headers=HEADERS).json()["jobs"]
    assert [job["id"] for job in listed] == [started["id"]] and listed[0]["state"] == "running"
    gate.go.set()
    text = client.get(f"/api/jobs/{started['id']}/events?token={TOKEN}").text
    events = _events(text)
    kinds = [kind for kind, _ in events]
    assert kinds[0] == "progress" and kinds[-2:] == ["report", "done"]
    progress = events[0][1]
    assert progress["label"] == "Scanning" and progress["unit"] == "objects" and progress["total"] == 100
    report = events[-2][1]
    assert "Summary held back" in report["html"] and report["report"]["blocks"][0]["kind"] == "title"
    assert events[-1][1]["state"] == "done"
    assert "id: 1\n" in text


def _socket_messages(client, path: str, token: str = TOKEN) -> list[dict]:
    with client.websocket_connect(path) as socket:
        socket.send_text(json.dumps({"token": token}))
        messages = []
        while not messages or messages[-1]["kind"] != "done":
            messages.append(socket.receive_json())
    return messages


def test_a_jobs_events_come_over_a_websocket_too_for_a_proxy_that_holds_streams_back(client, gate):
    job = client.post("/api/jobs", json={"service": "s3", "command": "summary", "arguments": {"uri": BUCKET}},
                      headers=HEADERS).json()
    gate.go.set()
    messages = _socket_messages(client, f"/api/jobs/{job['id']}/socket")
    events = [message for message in messages if message["kind"] != "heartbeat"]
    assert [event["kind"] for event in events][-2:] == ["report", "done"]
    assert [event["number"] for event in events] == list(range(1, len(events) + 1))
    assert "Summary held back" in events[-2]["data"]["html"] and events[-1]["data"]["state"] == "done"
    missed = _socket_messages(client, f"/api/jobs/{job['id']}/socket?after={len(events) - 1}")
    assert [event["kind"] for event in missed] == ["done"]


def test_a_job_socket_needs_the_token_and_says_when_there_is_no_such_job(client):
    with client.websocket_connect("/api/jobs/nope/socket") as socket:
        socket.send_text(json.dumps({"token": "wrong"}))
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
    assert closed.value.code == 1008
    messages = _socket_messages(client, "/api/jobs/nope/socket")
    assert [message["kind"] for message in messages] == ["note", "done"]
    assert "no such job" in messages[0]["data"]["text"] and messages[1]["data"]["state"] == "failed"


def test_stop_ends_a_job_at_its_next_tick_and_says_so(client, gate):
    job = client.post("/api/jobs", json={"service": "s3", "call": f"summary('s3://{BUCKET}/')"},
                      headers=HEADERS).json()
    assert gate.started.wait(WAIT_SECONDS)
    stopping = client.delete(f"/api/jobs/{job['id']}", headers=HEADERS).json()
    assert stopping["stopping"] is True
    events = _events(client.get(f"/api/jobs/{job['id']}/events", headers=HEADERS).text)
    kinds = [kind for kind, _ in events]
    assert "note" in kinds and kinds[-1] == "done"
    assert events[-1][1]["state"] == "stopped"
    report = next(data for kind, data in events if kind == "report")
    assert "Stopped before it finished" in report["html"]
    assert "_progress" not in vars(gate.view) and "_show" not in vars(gate.view)


def test_a_report_added_as_the_job_ends_is_sent_before_its_end():
    job = Job("s3", "summary", "summary()", {})
    events_after = job.events_after

    def ends_while_read(number: int) -> list:
        read = events_after(number)
        if job.is_running:
            job.add("report", {"html": "<p>the report</p>"})
            job.finish("done")
        return read

    job.events_after = ends_while_read

    async def stream() -> list[str]:
        return [message async for message in _job_events(job, 0, _StayingPage())]

    messages = asyncio.run(stream())
    kinds = [line.removeprefix("event: ") for message in messages for line in message.splitlines()
             if line.startswith("event: ")]
    assert kinds == ["report", "done"]


def test_a_stream_opened_late_or_again_gets_what_it_missed(client, gate):
    job = client.post("/api/jobs", json={"service": "s3", "command": "summary", "arguments": {"uri": BUCKET}},
                      headers=HEADERS).json()
    gate.go.set()
    whole = _events(client.get(f"/api/jobs/{job['id']}/events?token={TOKEN}").text)
    again = _events(client.get(f"/api/jobs/{job['id']}/events?token={TOKEN}",
                               headers={"Last-Event-ID": str(len(whole) - 1)}).text)
    assert again == whole[-1:]
    after_the_end = _events(client.get(f"/api/jobs/{job['id']}/events?token={TOKEN}&after={len(whole)}").text)
    assert after_the_end == [("done", {"state": "done", "seconds": after_the_end[0][1]["seconds"]})]
    snapshot = client.get(f"/api/jobs/{job['id']}?after=1", headers=HEADERS).json()
    assert [event["number"] for event in snapshot["events_after"]] == list(range(2, len(whole) + 1))


def test_a_second_command_runs_on_a_view_beside_the_busy_one(runner, gate):
    job = runner.start_job("s3", "summary", {"uri": BUCKET})
    assert gate.started.wait(WAIT_SECONDS)
    report = runner.run("s3", "ls", {"uri": f"s3://{BUCKET}/raw/"})
    assert "events.csv" in report.html and job.is_running
    lanes = runner._services["s3"].lanes
    assert len(lanes) == 2 and lanes[1].view.core is lanes[0].view.core
    gate.go.set()
    _wait_until(lambda: not job.is_running)
    assert job.state == "done" and VIEWS_PER_SERVICE >= 2


def test_a_job_that_cant_run_is_refused_before_it_starts(client, runner):
    refused = client.post("/api/jobs", json={"service": "s3", "command": "summary", "arguments": {}}, headers=HEADERS)
    assert refused.status_code == 400 and "Fill in uri" in refused.json()["message"]
    assert client.post("/api/jobs", json={"service": "s3", "call": "download('x')"}, headers=HEADERS).status_code == 400
    assert client.get("/api/jobs/nope", headers=HEADERS).status_code == 404
    assert client.delete("/api/jobs/nope", headers=HEADERS).status_code == 404
    assert client.get("/api/jobs/nope/events").status_code == 403
    assert client.post("/api/jobs", json={"service": "s3", "command": "ls"}).status_code == 403
    with pytest.raises(CantRun):
        runner.start_job("s3", "nothing")
    assert runner.jobs.all() == []


def test_a_real_scan_sends_progress_and_its_report(client):
    job = client.post("/api/jobs", json={"service": "s3", "command": "summary",
                                         "arguments": {"uri": f"s3://{BUCKET}/"}}, headers=HEADERS).json()
    events = _events(client.get(f"/api/jobs/{job['id']}/events?token={TOKEN}").text)
    kinds = [kind for kind, _ in events]
    assert kinds[-1] == "done" and events[-1][1]["state"] == "done"
    assert any("raw" in data["html"] for kind, data in events if kind == "report")


def test_stopped_is_a_base_exception_so_a_commands_guard_lets_it_through():
    assert not issubclass(JobStopped, Exception)


def test_the_last_event_seen_comes_from_the_browser_else_the_address():
    assert last_seen("4", 2) == 4 and last_seen(None, 2) == 2 and last_seen("x", None) == 0
    assert sse_message("note", {"a": 1}, 3) == 'id: 3\nevent: note\ndata: {"a":1}\n\n'



def _counting_feed(reads: list[int], *, every: float = 0.02) -> Feed:
    def make(core: object, params: dict[str, str]):
        def read() -> dict:
            reads.append(1)
            return {"n": len(reads), **params}

        return read

    return Feed("s3", "count", every, "a count", make, ("name",), 1)


def test_a_live_stream_is_read_once_for_every_page_and_stops_when_they_leave(runner):
    reads: list[int] = []
    feed = _counting_feed(reads)
    hub = LiveHub(runner)

    async def follow_twice() -> tuple[list[str], list[str]]:
        stream, first = hub.follow(feed, {"name": "a"})
        same, second = hub.follow(feed, {"name": "a"})
        assert same is stream
        got = [await asyncio.wait_for(first.get(), WAIT_SECONDS) for _ in range(3)]
        also = [await asyncio.wait_for(second.get(), WAIT_SECONDS) for _ in range(3)]
        hub.leave(stream, first)
        hub.leave(stream, second)
        await asyncio.wait_for(stream.task, WAIT_SECONDS)
        assert hub._streams == {}
        return got, also

    got, also = asyncio.run(follow_twice())
    assert got == also and len(reads) <= 5
    assert [message.data["n"] for message in got] == [1, 2, 3]


def test_a_newcomer_gets_the_newest_sample_at_once(runner):
    reads: list[int] = []
    hub = LiveHub(runner)

    async def late() -> Sent:
        stream, first = hub.follow(_counting_feed(reads, every=5), {"name": "a"})
        await asyncio.wait_for(first.get(), WAIT_SECONDS)
        _same, second = hub.follow(stream.feed, {"name": "a"})
        newest = second.get_nowait()
        await hub.close()
        return newest

    assert asyncio.run(late()).data["n"] == 1 and reads == [1]


def test_a_read_that_fails_is_a_note_and_the_stream_goes_on(runner):
    def make(core: object, params: dict[str, str]):
        raise FeedProblem("There's no queue called nope.")

    hub = LiveHub(runner)

    async def follow() -> Sent:
        stream, queue = hub.follow(Feed("s3", "broken", 0.02, "", make), {})
        message = await asyncio.wait_for(queue.get(), WAIT_SECONDS)
        await hub.close()
        return message

    message = asyncio.run(follow())
    assert message.kind == "note" and "no queue called nope" in message.data["text"]


def test_a_live_stream_from_the_page_starts_says_what_it_is_and_ends(client, monkeypatch):
    reads: list[int] = []
    monkeypatch.setitem(FEEDS, ("s3", "count"), _counting_feed(reads))
    monkeypatch.setattr(live_module, "LIVE_MINUTES", 0.002)
    events = _events(client.get(f"/api/live/s3/count?name=x&token={TOKEN}").text)
    kinds = [kind for kind, _ in events]
    assert kinds[0] == "start" and kinds[-1] == "done" and "sample" in kinds
    assert events[0][1]["params"] == {"name": "x"} and events[1][1]["name"] == "x"
    listed = client.get("/api/live", headers=HEADERS).json()["feeds"]
    assert {(feed["service"], feed["feed"]) for feed in listed} >= {("lambda_functions", "activity"),
                                                                   ("messaging", "queue")}


def test_a_live_stream_can_be_polled_as_json_for_a_proxy_that_holds_streams_back(runner):
    reads: list[int] = []
    hub = LiveHub(runner)
    feed = _counting_feed(reads)

    async def poll() -> tuple[list, list, list]:
        first = await hub.poll(feed, {"name": "a"}, 0, wait=WAIT_SECONDS)
        later = await hub.poll(feed, {"name": "a"}, first[-1].number, wait=WAIT_SECONDS)
        stream, queue = hub.follow(feed, {"name": "a"})
        shared = await hub.poll(feed, {"name": "a"}, 0, wait=WAIT_SECONDS)
        hub.leave(stream, queue)
        await hub.close()
        return first, later, shared

    first, later, shared = asyncio.run(poll())
    assert [message.kind for message in first] == ["sample"] and first[0].data["n"] == 1
    assert later and all(message.number > first[-1].number for message in later)
    assert [message.data["n"] for message in shared] == sorted(message.data["n"] for message in shared)


def test_a_polled_stream_stops_once_nobody_polls_it(runner, monkeypatch):
    reads: list[int] = []
    hub = LiveHub(runner)
    monkeypatch.setattr(live_module, "POLL_LEASE_SECONDS", 0.05)

    async def poll_once() -> None:
        await hub.poll(_counting_feed(reads), {"name": "a"}, 0, wait=WAIT_SECONDS)
        stream = next(iter(hub._streams.values()))
        await asyncio.wait_for(stream.task, WAIT_SECONDS)

    asyncio.run(poll_once())
    assert hub._streams == {}


def test_the_poll_route_answers_the_start_and_the_messages_after_the_one_asked(client, monkeypatch):
    reads: list[int] = []
    monkeypatch.setitem(FEEDS, ("s3", "count"), _counting_feed(reads))
    answer = client.get("/api/live/s3/count/poll?name=x&after=0", headers=HEADERS).json()
    assert answer["start"]["params"] == {"name": "x"} and answer["start"]["minutes"] == live_module.LIVE_MINUTES
    assert answer["messages"][0]["kind"] == "sample" and answer["messages"][0]["data"]["name"] == "x"
    assert client.get("/api/live/s3/count/poll?name=x").status_code == 403
    assert client.get(f"/api/live/s3/nothing/poll?token={TOKEN}").status_code == 404
    assert client.get(f"/api/live/lambda_functions/lines/poll?token={TOKEN}").status_code == 400


def test_a_live_stream_needs_its_token_a_feed_there_is_and_what_it_needs(client):
    assert client.get("/api/live/lambda_functions/activity").status_code == 403
    assert client.get(f"/api/live/s3/nothing?token={TOKEN}").status_code == 404
    missing = client.get(f"/api/live/lambda_functions/lines?token={TOKEN}")
    assert missing.status_code == 400 and "needs name" in missing.json()["message"]
    unknown = client.get(f"/api/live/lambda_functions/activity?region=x&token={TOKEN}")
    assert unknown.status_code == 400 and "takes no region" in unknown.json()["message"]


def test_a_live_stream_comes_over_a_websocket_too_for_a_proxy_that_holds_streams_back(client, monkeypatch):
    reads: list[int] = []
    monkeypatch.setitem(FEEDS, ("s3", "count"), _counting_feed(reads))
    monkeypatch.setattr(live_module, "LIVE_MINUTES", 0.002)
    messages = [message for message in _socket_messages(client, "/api/live/s3/count/socket?name=x")
                if message["kind"] != "heartbeat"]
    kinds = [message["kind"] for message in messages]
    assert kinds[0] == "start" and kinds[-1] == "done" and "sample" in kinds
    assert messages[0]["data"]["params"] == {"name": "x"} and messages[1]["data"]["name"] == "x"
    assert isinstance(messages[1]["number"], int)


def _socket_with_hello(client, path: str, hello: dict) -> list[dict]:
    with client.websocket_connect(path) as socket:
        socket.send_text(json.dumps({"token": TOKEN, **hello}))
        messages = []
        while not messages or messages[-1]["kind"] != "done":
            messages.append(socket.receive_json())
    return messages


def test_a_live_socket_takes_its_parameters_from_the_first_message_when_a_proxy_drops_the_query(client, monkeypatch):
    reads: list[int] = []
    monkeypatch.setitem(FEEDS, ("s3", "count"), _counting_feed(reads))
    monkeypatch.setattr(live_module, "LIVE_MINUTES", 0.002)
    dropped = _socket_messages(client, "/api/live/s3/count/socket")
    assert dropped[0]["kind"] == "note" and "needs name" in dropped[0]["data"]["text"]
    messages = [message for message in _socket_with_hello(client, "/api/live/s3/count/socket",
                                                          {"params": {"name": "x"}})
                if message["kind"] != "heartbeat"]
    assert messages[0]["kind"] == "start" and messages[0]["data"]["params"] == {"name": "x"}
    assert any(message["kind"] == "sample" and message["data"]["name"] == "x" for message in messages)
    both = _socket_with_hello(client, "/api/live/s3/count/socket?name=y", {"params": {"name": "x"}})
    assert both[0]["data"]["params"] == {"name": "y"}


def test_a_live_sockets_first_message_takes_only_text_parameters_the_feed_knows(client):
    odd = _socket_with_hello(client, "/api/live/lambda_functions/lines/socket", {"params": {"name": 3}})
    assert odd[0]["kind"] == "note" and "needs name" in odd[0]["data"]["text"]
    unknown = _socket_with_hello(client, "/api/live/lambda_functions/lines/socket",
                                 {"params": {"name": "etl", "region": "x"}})
    assert unknown[0]["kind"] == "note" and "takes no region" in unknown[0]["data"]["text"]
    junk = _socket_with_hello(client, "/api/live/lambda_functions/lines/socket", {"params": "name=etl"})
    assert "needs name" in junk[0]["data"]["text"]


def test_a_live_socket_needs_the_token_and_says_what_it_cant_follow(client):
    with client.websocket_connect("/api/live/lambda_functions/activity/socket") as socket:
        socket.send_text(json.dumps({"token": "wrong"}))
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
    assert closed.value.code == WRONG_TOKEN
    missing = _socket_messages(client, "/api/live/lambda_functions/lines/socket")
    assert [message["kind"] for message in missing] == ["note", "done"] and "needs name" in missing[0]["data"]["text"]
    nothing = _socket_messages(client, "/api/live/s3/nothing/socket")
    assert "no live nothing" in nothing[0]["data"]["text"]


def test_feed_parameters_are_checked_and_trimmed():
    feed = FEEDS[("lambda_functions", "lines")]
    assert feed_params(feed, {"name": " etl "}) == {"name": "etl"}
    with pytest.raises(FeedProblem):
        feed_params(feed, {})


@pytest.fixture
def demo_lambda():
    spec = importlib.util.spec_from_file_location("demo", DEMO)
    demo = importlib.util.module_from_spec(spec)
    sys.modules["demo"] = demo
    spec.loader.exec_module(demo)
    with mock_aws():
        clients = demo.seed_lambda_functions() or {}
        yield LambdaAnalyzer(region="us-east-1", **clients)


def test_lambdas_live_feeds_read_activity_and_new_lines(demo_lambda):
    activity = FEEDS[("lambda_functions", "activity")].make(demo_lambda, {})()
    names = {row["name"] for row in activity["functions"]}
    assert activity["quiet"] + len(names) == len(demo_lambda.list_functions("us-east-1"))
    assert activity["minutes"] == 10 and activity["read_at"].endswith("Z")
    lines = FEEDS[("lambda_functions", "lines")].make(demo_lambda, {"name": "orders-etl"})
    first, second = lines(), lines()
    assert first["function"] == "orders-etl" and first["timeout"] == 60
    assert second["lines"] == [] or len(second["lines"]) < len(first["lines"])
    assert json.loads(json.dumps(first)) == first


def test_lambdas_live_lines_come_with_their_runs_whole_and_only_the_runs_touched(demo_lambda):
    lines = FEEDS[("lambda_functions", "lines")].make(demo_lambda, {"name": "orders-etl"})
    first = lines()
    runs = first["runs"]
    assert runs and all(run["request_id"] and run["lines"] for run in runs)
    assert [run["start"] for run in runs] == sorted((run["start"] for run in runs), reverse=True)
    assert {"key", "status", "duration_ms", "error"} <= set(runs[0])
    assert lines()["runs"] == []


def test_lambdas_live_lines_keep_a_line_cloudwatch_made_readable_late(demo_lambda):
    lines = FEEDS[("lambda_functions", "lines")].make(demo_lambda, {"name": "orders-etl"})
    lines()
    logs = boto3.client("logs", region_name="us-east-1")
    logs.create_log_stream(logGroupName="/aws/lambda/orders-etl", logStreamName="late")
    ten_seconds_ago = int(time.time() * 1000) - 10_000
    logs.put_log_events(logGroupName="/aws/lambda/orders-etl", logStreamName="late",
                        logEvents=[{"timestamp": ten_seconds_ago, "message": "START RequestId: late-run Version: 1"}])
    late = lines()
    assert [run["request_id"] for run in late["runs"]] == ["late-run"]
    assert late["running"][0]["request_id"] == "late-run"


def _put_run(stream: str, request_id: str, seconds_ago: float) -> None:
    logs = boto3.client("logs", region_name="us-east-1")
    logs.create_log_stream(logGroupName="/aws/lambda/orders-etl", logStreamName=stream)
    at = int((time.time() - seconds_ago) * 1000)
    logs.put_log_events(logGroupName="/aws/lambda/orders-etl", logStreamName=stream,
                        logEvents=[{"timestamp": at, "message": f"START RequestId: {request_id} Version: 1"}])


def test_lambdas_live_lines_find_a_line_that_came_minutes_late(demo_lambda, monkeypatch):
    lines = FEEDS[("lambda_functions", "lines")].make(demo_lambda, {"name": "orders-etl"})
    lines()
    _put_run("minutes-late", "minutes-late", 120)
    assert lines()["runs"] == []
    now = feeds_module._utcnow()
    monkeypatch.setattr(feeds_module, "_utcnow", lambda: now + timedelta(seconds=61))
    assert [run["request_id"] for run in lines()["runs"]] == ["minutes-late"]
    assert lines()["runs"] == []


def test_lambdas_live_lines_go_on_from_long_before_the_live_window(demo_lambda):
    _put_run("missed", "missed-run", 40 * 60)
    an_hour_ago = (feeds_module._utcnow() - timedelta(hours=1)).isoformat()
    feed = FEEDS[("lambda_functions", "lines")]
    resumed = feed.make(demo_lambda, {"name": "orders-etl", "since": an_hour_ago})()
    assert "missed-run" in [run["request_id"] for run in resumed["runs"]] and not resumed["skipped"]
    fresh = feed.make(demo_lambda, {"name": "orders-etl"})()
    assert "missed-run" not in [run["request_id"] for run in fresh["runs"]]


def test_lambdas_live_lines_say_what_they_left_out(demo_lambda, monkeypatch):
    monkeypatch.setattr(feeds_module, "RUNS_SENT", 1)
    monkeypatch.setattr(feeds_module, "NEW_LINES", 5)
    _put_run("one", "one-run", 20)
    _put_run("another", "another-run", 10)
    feed = FEEDS[("lambda_functions", "lines")]
    first = feed.make(demo_lambda, {"name": "orders-etl"})()
    assert len(first["runs"]) == 1 and first["runs_cut"] > 0 and not first["skipped"]
    a_day_ago = (feeds_module._utcnow() - timedelta(days=1)).isoformat()
    assert feed.make(demo_lambda, {"name": "orders-etl", "since": a_day_ago})()["skipped"]


def test_a_live_feed_on_the_runner_uses_its_views_analyzer(demo_lambda):
    view = LambdaView(demo_lambda, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"lambda_functions": view})
    assert runner.core("lambda_functions") is demo_lambda
    assert feeds_module.ACTIVITY_SECONDS >= 60


def test_a_functions_live_lines_come_over_a_socket_whose_query_a_proxy_dropped(demo_lambda, monkeypatch):
    monkeypatch.setattr(live_module, "LIVE_MINUTES", 0.002)
    with _runs_client(demo_lambda) as client:
        messages = _socket_with_hello(client, "/api/live/lambda_functions/lines/socket",
                                      {"params": {"name": "orders-etl"}})
    samples = [message["data"] for message in messages if message["kind"] == "sample"]
    assert samples and samples[0]["function"] == "orders-etl" and samples[0]["runs"]
    assert not [message for message in messages if message["kind"] == "note"]


def _runs_client(core: LambdaAnalyzer) -> TestClient:
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region="us-east-1"), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def test_a_functions_runs_come_as_json_newest_first_each_with_its_lines(demo_lambda):
    answer = _runs_client(demo_lambda).get("/api/lambda_functions/runs?name=orders-etl&since=24h", headers=HEADERS)
    assert answer.status_code == 200
    page = answer.json()
    assert page["function"] == "orders-etl" and page["timeout_s"] == 60 and page["search"] == ""
    runs = page["runs"]
    assert runs and [run["start"] for run in runs] == sorted((run["start"] for run in runs), reverse=True)
    failed = next(run for run in runs if run["status"] == "failed")
    assert failed["error"] == {"kind": "KeyError", "summary": "KeyError: 'customer_id'", "shape": "KeyError: 'customer_id'"}
    assert any(line["error"] for line in failed["lines"]) and failed["lines"][-1]["report"]
    assert failed["duration_ms"] > 0 and failed["memory_mb"] == 1024
    assert {run["status"] for run in runs} >= {"ok", "failed", "timeout"}
    assert json.loads(json.dumps(page)) == page


def test_each_line_comes_with_its_level_body_fields_numbers_and_failing_line(demo_lambda):
    page = _runs_client(demo_lambda).get("/api/lambda_functions/runs?name=orders-etl&since=24h", headers=HEADERS).json()
    failed = next(run for run in page["runs"] if run["status"] == "failed")
    error = next(line for line in failed["lines"] if line["error"])
    assert error["level"] == "error" and error["body"].startswith("KeyError: 'customer_id'")
    assert error["failing"]["path"].endswith(".py") and error["failing"]["line"] > 0
    report = failed["lines"][-1]
    assert report["level"] == "report" and report["numbers"]["memory_mb"] == 1024
    assert failed["lines"][0]["level"] == "platform" and failed["lines"][0]["numbers"] is None
    json_page = _runs_client(demo_lambda).get("/api/lambda_functions/runs?name=report-api&since=24h",
                                              headers=HEADERS).json()
    fielded = [line for run in json_page["runs"] for line in run["lines"] if line["fields"]]
    assert fielded and all(set(field) == {"key", "value"} for field in fielded[0]["fields"])


def test_a_request_id_finds_its_one_run_in_the_last_day(demo_lambda):
    client = _runs_client(demo_lambda)
    every = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h", headers=HEADERS).json()["runs"]
    wanted = next(run for run in every if run["status"] == "failed")["request_id"]
    page = client.get(f"/api/lambda_functions/runs?name=orders-etl&request_id={wanted}", headers=HEADERS).json()
    assert page["search"] == wanted and [run["request_id"] for run in page["runs"]] == [wanted]
    assert any(line["matched"] for line in page["runs"][0]["lines"])


def test_runs_on_separate_days_come_together_newest_first(demo_lambda):
    client = _runs_client(demo_lambda)
    today = datetime.now(timezone.utc).date()
    days = [today - timedelta(days=1), today]
    asked = ",".join(day.isoformat() for day in reversed(days))
    page = client.get(f"/api/lambda_functions/runs?name=orders-etl&days={asked}", headers=HEADERS).json()
    assert page["days"] == [day.isoformat() for day in days]
    starts = [run["start"] for run in page["runs"]]
    assert starts and starts == sorted(starts, reverse=True)
    assert {start[:10] for start in starts} <= {day.isoformat() for day in days}
    stretch = client.get(f"/api/lambda_functions/runs?name=orders-etl&since={days[0].isoformat()}", headers=HEADERS)
    assert {run["key"] for run in page["runs"]} == {run["key"] for run in stretch.json()["runs"]}


def test_runs_end_where_the_window_asks(demo_lambda):
    client = _runs_client(demo_lambda)
    every = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h", headers=HEADERS).json()["runs"]
    middle = sorted(run["start"] for run in every)[len(every) // 2]
    page = client.get(f"/api/lambda_functions/runs?name=orders-etl&since=24h&until={middle}", headers=HEADERS).json()
    assert page["runs"] and all(run["start"] <= middle for run in page["runs"])
    assert len(page["runs"]) < len(every)


def test_a_search_that_compares_fields_is_a_query_of_the_runs(demo_lambda):
    client = _runs_client(demo_lambda)
    every = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h", headers=HEADERS).json()
    assert every["query"] is None and {"duration", "cold", "error_type"} <= {f["name"] for f in every["fields"]}
    asked = "/api/lambda_functions/runs?name=orders-etl&since=24h&search=duration+%3E+5s+and+cold"
    page = client.get(asked, headers=HEADERS).json()
    assert page["query"] == {"text": "duration > 5s and cold", "kept": len(page["runs"]), "read": len(every["runs"]),
                             "problem": "", "unknown": []}
    assert page["runs"] and all(run["cold"] and run["duration_ms"] > 5000 for run in page["runs"])
    assert page["search"] == ""
    words = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h&search=KeyError", headers=HEADERS).json()
    assert words["query"] is None and words["search"] == "KeyError"


def test_a_query_says_what_it_couldnt_read_and_the_field_meant(demo_lambda):
    client = _runs_client(demo_lambda)
    typo = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h&search=duraton+%3E+5s",
                      headers=HEADERS).json()
    assert typo["query"]["unknown"] == [{"field": "duraton", "meant": "duration"}] and typo["runs"] == []
    assert typo["shown"] == []
    wrong = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h&search=duration+%3E+5x",
                       headers=HEADERS).json()
    assert "15s" in wrong["query"]["problem"] and wrong["runs"]


def test_runs_sort_and_group_by_any_field_the_function_logs(demo_lambda):
    client = _runs_client(demo_lambda)
    grouped = client.get("/api/lambda_functions/runs?name=orders-etl&since=24h&search=failed&group_by=error_type",
                         headers=HEADERS).json()
    groups = {group["value"]: group for group in grouped["groups"]}
    assert set(groups) == {"KeyError", "Timeout", "ClientError"}
    assert sum(group["runs"] for group in groups.values()) == len(grouped["runs"])
    assert {key for group in groups.values() for key in group["keys"]} == {run["key"] for run in grouped["runs"]}
    sorted_page = client.get("/api/lambda_functions/runs?name=report-api&since=24h&sort=-rows&group_by=region",
                             headers=HEADERS).json()
    assert {"rows", "query.region"} <= {f["name"] for f in sorted_page["fields"] if f["logged"]}
    rows = [int(run["values"]["rows"]) for run in sorted_page["runs"] if run["values"]["rows"]]
    assert rows == sorted(rows, reverse=True) and sorted_page["shown"] == ["rows", "query.region"]
    assert {group["value"] for group in sorted_page["groups"]} == {"APAC", "AMER", "EMEA"}


def test_runs_say_what_was_wrong_with_the_days(demo_lambda):
    client = _runs_client(demo_lambda)
    wrong = client.get("/api/lambda_functions/runs?name=orders-etl&days=2026-11-31", headers=HEADERS)
    assert wrong.status_code == 400 and "isn't a day" in wrong.json()["message"]
    many = ",".join(f"2026-10-{day:02d}" for day in range(1, 17))
    too_many = client.get(f"/api/lambda_functions/runs?name=orders-etl&days={many}", headers=HEADERS)
    assert too_many.status_code == 400 and "at most 14" in too_many.json()["message"]


def test_runs_say_what_was_wrong_with_the_question(demo_lambda):
    client = _runs_client(demo_lambda)
    unnamed = client.get("/api/lambda_functions/runs", headers=HEADERS)
    assert unnamed.status_code == 400 and "Name the function" in unnamed.json()["message"]
    missing = client.get("/api/lambda_functions/runs?name=no-such-function", headers=HEADERS)
    assert missing.status_code == 404 and "no-such-function" in missing.json()["message"]
    assert client.get("/api/lambda_functions/runs?name=orders-etl").status_code == 403
