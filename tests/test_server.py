"""
aws-analyzer serve (src/aws_analyzer/server/): the commands the page offers, how its boxes become arguments, the
runner on moto's S3, the FastAPI app (its token, its headers, its answers), the address it prints on SageMaker and
the terminal command. The page itself is driven in a real browser in tests/test_web_page.py.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
import os
import re
import subprocess
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import boto3
import pytest
from botocore.exceptions import NoRegionError
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from moto import mock_aws

from aws_analyzer.lambda_functions import LambdaView
from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server import cli, ping
from aws_analyzer.server import app as app_module
from aws_analyzer.server.app import POLICY, TOKEN_HEADER, create_app
from aws_analyzer.server.assets import DIST, MissingBuild, PageAssets, page_assets
from aws_analyzer.server.catalog import (
    NOT_SERVED, SERVICES, Parameter, argument_value, served_names, view_commands,
)
from aws_analyzer.server.links import page_link, read_metadata
from aws_analyzer.server.opening import RUNS_ON_OPEN
from aws_analyzer.server.titles import TITLES
from aws_analyzer.server import attention as attention_module
from aws_analyzer.server import resources as resources_module
from aws_analyzer.server import s3_browse
from aws_analyzer.server.attention import Target
from aws_analyzer.server.resources import Resource, is_searchable
from aws_analyzer.server.runner import CantList, CantRun, NoData, ReportRunner, Settings, _form_arguments, gives_data

TOKEN = "t0ken-for-tests"
BUCKET = "acme-lake"
STATIC = Path(__file__).resolve().parents[1] / "src" / "aws_analyzer" / "server" / "static"
WEB = Path(__file__).resolve().parents[1] / "web"
BUILD_SETTINGS = ("package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "sources.ts")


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
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _run(client: TestClient, **body: object):
    return client.post("/api/run", json=body, headers={TOKEN_HEADER: TOKEN})




def test_every_service_offers_its_report_commands_and_none_that_change_anything():
    for service in SERVICES:
        view_class = service.view_class()
        names = served_names(view_class)
        assert bool(names) is not service.pages_only, service.key
        assert not set(names) & (NOT_SERVED | set(view_class._CHANGES))
        groups = [command.group for command in view_commands(view_class)]
        known = [*view_class._GROUPS, "Other"]
        assert groups == sorted(groups, key=known.index), f"{service.key}'s commands aren't in help()'s order"
    assert "download" not in served_names(S3View) and "invoke" not in served_names(LambdaView)
    assert {"errors", "logs", "performance"} <= set(served_names(LambdaView))


def test_every_command_the_page_offers_has_a_title_in_plain_words():
    for service in SERVICES:
        view_class = service.view_class()
        names = set(served_names(view_class))
        titled = set(TITLES.get(service.key, {}))
        assert names <= titled, f"{service.key} needs a title in server/titles.py for {sorted(names - titled)}"
        assert titled <= names, f"server/titles.py names {sorted(titled - names)}, which {service.key} doesn't offer"
    errors = next(command for command in view_commands(LambdaView, titles=TITLES["lambda_functions"])
                  if command.name == "errors")
    assert errors.title == "Errors by cause"


def test_the_lists_run_on_opening_need_nothing_typed_and_change_nothing():
    for key, names in RUNS_ON_OPEN.items():
        service = next(each for each in SERVICES if each.key == key)
        view_class = service.view_class()
        commands = {command.name: command for command in view_commands(view_class, opening=names)}
        assert names <= set(commands), f"{key} doesn't offer {sorted(names - set(commands))}"
        for name in names:
            assert commands[name].runs_on_open
            assert not any(parameter.required for parameter in commands[name].parameters), f"{key}.{name} needs one"
        assert not names & set(getattr(view_class, "_CHANGES", ()))


def test_a_list_run_on_opening_leaves_its_match_to_the_page_filter(client):
    catalog = client.get("/api/catalog", headers={TOKEN_HEADER: TOKEN}).json()
    chat = next(service for service in catalog["services"] if service["key"] == "bedrock_chat")
    commands = {command["name"]: command for command in chat["commands"]}
    assert commands["inference_profiles"]["runs_on_open"] and commands["inference_profiles"]["filter"] == "match"
    assert commands["ask"]["runs_on_open"] is False and commands["ask"]["filter"] == ""
    s3 = next(service for service in catalog["services"] if service["key"] == "s3")
    buckets = next(command for command in s3["commands"] if command["name"] == "buckets")
    assert buckets["runs_on_open"] and buckets["filter"] == ""


def test_a_command_lists_its_parameters_as_the_form_shows_them():
    errors = next(command for command in view_commands(LambdaView) if command.name == "errors")
    params = {param.name: param for param in errors.parameters}
    assert params["name"] == Parameter("name", "", True, "text", True)
    assert params["since"].default == "'24h'" and not params["since"].positional
    assert errors.about.startswith("A function's errors") and "\n" not in errors.about
    assert errors.signature.startswith("(name, *, since='24h'")


@pytest.mark.parametrize(("text", "default", "kind", "expected"), [
    ("orders-etl", "", "text", "orders-etl"),
    ("42", "", "text", "42"),
    ("['a', 'b']", "", "text", ["a", "b"]),
    ("7d", "'24h'", "text", "7d"),
    ("1,000", "10000", "text", 1000),
    ("250", "None", "text", 250),
    ("s3://b/x", "None", "text", "s3://b/x"),
    ("None", "None", "text", None),
    ("yes", "False", "flag", True),
    ("false", "True", "flag", False),
])
def test_a_box_becomes_the_value_the_command_gets(text, default, kind, expected):
    assert argument_value(text, Parameter("p", default, not default, kind)) == expected


def test_the_boxes_go_in_order_while_they_can_then_by_name():
    params = (Parameter("uri", "", True, "text"), Parameter("limit", "None", False, "text", False))
    assert _form_arguments(params, {"uri": "s3://b/", "limit": "5"}) == (("s3://b/",), {"limit": 5})
    assert _form_arguments(params, {"uri": "s3://b/", "limit": " "}) == (("s3://b/",), {})
    with pytest.raises(CantRun, match="Fill in uri first"):
        _form_arguments(params, {"limit": "5"})
    with pytest.raises(CantRun, match="No parameter called depth"):
        _form_arguments(params, {"uri": "s3://b/", "depth": "2"})




def test_running_a_command_gives_the_notebooks_report_as_html(runner):
    report = runner.run("s3", "ls", {"uri": f"s3://{BUCKET}/raw/", "limit": "100"})
    assert report.call == f"ls('s3://{BUCKET}/raw/', limit=100)"
    assert report.arguments == {"uri": f"s3://{BUCKET}/raw/", "limit": "100"}
    assert report.html.startswith("<style>") and "events.csv" in report.html
    assert report.seconds >= 0


def test_a_call_runs_as_written_in_a_notebook_and_fills_the_form(runner):
    report = runner.run_call("s3", f"ui.summary('s3://{BUCKET}/', top_n=3)")
    assert report.command == "summary" and report.arguments == {"uri": f"s3://{BUCKET}/", "top_n": "3"}
    assert "Summary of" in report.html


@pytest.mark.parametrize(("call", "said"), [
    (f"download('s3://{BUCKET}/raw/events.csv')", "can't run download"),
    ("explore()", "can't run explore"),
    ("__import__('os').system('true')", "isn't one command"),
    ("ls(open('x'))", "isn't one command"),
])
def test_a_call_that_writes_opens_a_window_or_isnt_plain_is_refused(runner, call, said):
    with pytest.raises(CantRun, match=said):
        runner.run_call("s3", call)


def test_an_unknown_service_or_command_is_refused(runner):
    with pytest.raises(CantRun, match="no service called 'ec2'"):
        runner.run("ec2", "instances")
    with pytest.raises(CantRun, match="can't run to_excel"):
        runner.run("s3", "to_excel")


def test_an_aws_error_is_the_views_own_note(runner):
    report = runner.run("s3", "ls", {"uri": "s3://no-such-bucket/"})
    assert "note warn" in report.html and "NoSuchBucket" in report.html


def test_a_command_that_breaks_is_a_note_and_the_traceback_goes_to_the_log(runner, monkeypatch, caplog):
    def broken(self, *args, **kwargs):
        raise RuntimeError("the disk caught fire")

    monkeypatch.setattr(S3View, "buckets", broken)
    with caplog.at_level(logging.ERROR, logger="aws_analyzer.server"):
        report = runner.run("s3", "buckets")
    assert "RuntimeError:</span> the disk caught fire" in report.html and "terminal" in report.html
    assert "Traceback" in caplog.text
    assert "_show" not in vars(runner._services["s3"].lanes[0].view)


def test_a_view_that_cant_start_says_why_and_is_tried_again_next_time(aws, monkeypatch):
    runner = ReportRunner()
    calls = []

    def no_region(key):
        calls.append(key)
        raise NoRegionError()

    monkeypatch.setattr(runner, "_make_view", no_region)
    report = runner.run("lambda_functions", "functions")
    assert "start Lambda:</span> You must specify a region. Check the region (--region)" in report.html
    runner.run("lambda_functions", "functions")
    assert calls == ["lambda_functions", "lambda_functions"]


def test_views_are_made_once_per_service_from_the_settings(aws):
    runner = ReportRunner(Settings(region="us-east-1", max_rows=7))
    runner.run("s3", "buckets")
    view = runner._services["s3"].lanes[0].view
    runner.run("s3", "buckets")
    assert runner._services["s3"].lanes[0].view is view
    assert view.max_rows == 7 and view.progress == "off" and view.core.region == "us-east-1"




def test_the_page_needs_its_link_once_then_the_cookie_keeps_it(client):
    locked = client.get("/")
    assert locked.status_code == 403 and "?token=" in locked.text and TOKEN not in locked.text
    opened = client.get(f"/?token={TOKEN}")
    assert opened.status_code == 200 and f'content="{TOKEN}"' in opened.text
    assert "httponly" in opened.headers["set-cookie"].lower() and "samesite=strict" in opened.headers["set-cookie"].lower()
    assert client.get("/").status_code == 200
    assert TestClient(client.app).get("/?token=wrong").status_code == 403
    assert TestClient(client.app).get("/?token=caf%C3%A9").status_code == 403


def _asked_by_a_browser_that_left(app, path: str) -> list[str]:
    """
    A GET whose browser is gone before the answer (a tab closed while it loads): the kinds of message the app sent.
    """
    sent = []

    async def receive() -> dict:
        return {"type": "http.disconnect"}

    async def send(message: dict) -> None:
        sent.append(message["type"])

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "scheme": "http",
             "path": path, "raw_path": path.encode(), "root_path": "", "query_string": b"",
             "headers": [(b"accept-encoding", b"gzip"), (TOKEN_HEADER.lower().encode(), TOKEN.encode())],
             "client": ("127.0.0.1", 1), "server": ("127.0.0.1", 80)}
    asyncio.run(app(scope, receive, send))
    return sent


@pytest.mark.parametrize("path", ["/static/dist/manifest.json", "/api/catalog"])
def test_a_browser_that_leaves_before_its_answer_isnt_an_error(runner, path):
    app = create_app(runner, TOKEN, cookie="aws_analyzer_8765")
    assert set(_asked_by_a_browser_that_left(app, path)) <= {"http.response.start", "http.response.body"}


def test_the_api_needs_the_token_in_its_header(client):
    assert client.get("/api/catalog").status_code == 403
    assert client.post("/api/run", json={"service": "s3", "command": "buckets"}).json()["message"].startswith(
        "This needs the page's token")
    client.cookies.set("aws_analyzer_8765", TOKEN)
    assert client.get("/api/catalog").status_code == 403


def test_every_answer_runs_only_the_servers_own_scripts(client):
    script = f"/static/dist/{page_assets().scripts[0]}"
    for response in (client.get("/"), client.get(script), client.get("/api/catalog")):
        assert response.headers["content-security-policy"] == POLICY
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["referrer-policy"] == "same-origin"
    assert "script-src 'self';" in POLICY and "unsafe-eval" not in POLICY


def test_the_built_page_comes_compressed_and_kept_while_answers_are_never_kept(client):
    script = f"/static/dist/{page_assets().scripts[0]}"
    answer = client.get(script, headers={"Accept-Encoding": "gzip"})
    assert answer.headers["Content-Encoding"] == "gzip"
    assert answer.headers["Cache-Control"] == "public, max-age=31536000, immutable"
    catalog = client.get("/api/catalog", headers={"X-AWS-Analyzer-Token": TOKEN})
    assert catalog.headers["Cache-Control"] == "no-store"


def test_the_catalog_lists_every_service_with_its_commands(client):
    catalog = client.get("/api/catalog", headers={TOKEN_HEADER: TOKEN}).json()
    assert [service["key"] for service in catalog["services"]] == [service.key for service in SERVICES]
    assert catalog["region"] == "us-east-1"
    lambda_service = next(service for service in catalog["services"] if service["key"] == "lambda_functions")
    errors = next(command for command in lambda_service["commands"] if command["name"] == "errors")
    assert errors["parameters"][0] == {"name": "name", "default": "", "required": True, "kind": "text",
                                       "positional": True}


def test_running_from_the_page(client):
    form = _run(client, service="s3", command="ls", arguments={"uri": f"s3://{BUCKET}/raw/"})
    assert form.status_code == 200 and form.json()["call"] == f"ls('s3://{BUCKET}/raw/')"
    step = _run(client, service="s3", call=f"ui.ls('s3://{BUCKET}/raw/more/')")
    assert step.status_code == 200 and "a.json" in step.json()["html"]
    refused = _run(client, service="s3", call="clean_downloads()")
    assert refused.status_code == 400 and "can't run clean_downloads" in refused.json()["message"]
    assert _run(client, service="s3", command="ls").json()["message"].startswith("Fill in uri first")


def test_a_report_comes_as_its_tables_without_drawing_it(runner):
    report = runner.data("s3", "summary", {"uri": f"s3://{BUCKET}/", "top_n": "3"})
    assert report.call == f"summary('s3://{BUCKET}/', top_n=3)"
    assert report.arguments == {"uri": f"s3://{BUCKET}/", "top_n": "3"}
    assert report.data["title"] == f"Summary of s3://{BUCKET}/"
    assert {"label": "Objects", "value": "2", "tone": ""} in report.data["cards"]
    tables = {table["name"]: table for table in report.data["tables"]}
    assert tables and all(table["columns"] and table["row"] for table in tables.values())
    assert json.loads(json.dumps(report.data)) == report.data
    assert "_show" not in vars(runner._services["s3"].lanes[0].view)


def test_a_call_comes_as_its_tables_too(runner):
    report = runner.data_call("s3", f"ui.ls('s3://{BUCKET}/raw/')")
    assert report.command == "ls" and report.arguments == {"uri": f"s3://{BUCKET}/raw/"}
    rows = [row for table in report.data["tables"] for row in table["rows"]]
    assert any("events.csv" in json.dumps(row) for row in rows)


def test_a_report_with_no_tables_says_why(runner, monkeypatch, caplog):
    with pytest.raises(NoData, match="summary\\(\\) gave no tables. NoSuchBucket"):
        runner.data("s3", "summary", {"uri": "s3://no-such-bucket/"})
    with pytest.raises(NoData, match="SQS, SNS & EventBridge's reports don't come as data yet"):
        runner.data("messaging", "overview")
    with pytest.raises(CantRun, match="can't run download"):
        runner.data_call("s3", f"download('s3://{BUCKET}/raw/events.csv')")

    def broken(self, *args, **kwargs):
        raise RuntimeError("the disk caught fire")

    monkeypatch.setattr(S3View, "buckets", broken)
    with caplog.at_level(logging.ERROR, logger="aws_analyzer.server"), pytest.raises(NoData, match="disk caught"):
        runner.data("s3", "buckets")
    assert "Traceback" in caplog.text


def test_the_services_with_data_are_the_views_with_data_commands():
    assert gives_data("lambda_functions") and gives_data("s3") and not gives_data("athena")


def test_data_from_the_page(client):
    headers = {TOKEN_HEADER: TOKEN}
    answer = client.get("/api/data/s3/ls", params={"uri": f"s3://{BUCKET}/raw/"}, headers=headers)
    assert answer.status_code == 200 and answer.json()["data"]["tables"]
    called = client.get("/api/data/s3", params={"call": f"ls('s3://{BUCKET}/raw/')"}, headers=headers)
    assert called.status_code == 200 and called.json()["data"]["tables"] == answer.json()["data"]["tables"]
    missing = client.get("/api/data/s3/ls", params={"uri": "s3://no-such-bucket/"}, headers=headers)
    assert missing.status_code == 422 and "NoSuchBucket" in missing.json()["message"]
    refused = client.get("/api/data/s3/download", params={"uri": f"s3://{BUCKET}/raw/events.csv"}, headers=headers)
    assert refused.status_code == 400 and "can't run download" in refused.json()["message"]
    assert client.get("/api/data/s3/ls", params={"uri": f"s3://{BUCKET}/raw/"}).status_code == 403
    services = client.get("/api/catalog", headers=headers).json()["services"]
    assert {service["key"]: service["data"] for service in services}["s3"] is True


class _Lister:
    """
    An analyzer that only lists, as each lister calls it, counting the calls.
    """

    def __init__(self, **answers):
        self.answers = answers
        self.calls = 0

    def __getattr__(self, name):
        def answer(*args, **kwargs):
            self.calls += 1
            return self.answers[name]

        return answer


def test_each_service_lists_its_things_with_the_report_that_opens_them():
    from aws_analyzer.apigateway.models import Api
    from aws_analyzer.lambda_functions.models import Function

    function = Function(name="orders-etl", runtime="python3.12", memory=512, timeout=30, handler="app.handler",
                        code_size=2_400_000, last_modified=datetime(2026, 11, 2, tzinfo=timezone.utc))
    image = Function(name="thumbs", runtime=None, memory=1024, timeout=60, package_type="Image")
    listed = resources_module.lambda_resources(_Lister(list_functions=[function, image]))
    assert [(each.kind, each.name, each.detail, each.command, each.arguments) for each in listed] == [
        ("function", "orders-etl", "python3.12 · 512 MB · timeout 30 s", "function_info", {"name": "orders-etl"}),
        ("function", "thumbs", "container image · 1024 MB · timeout 60 s", "function_info", {"name": "thumbs"}),
    ]
    facts = {fact.label: fact.value for fact in listed[0].facts}
    assert facts["Handler"] == "app.handler" and facts["Package"] == "2.3 MB" and facts["Last changed"] == "02 Nov 2026"
    assert "Description" not in facts and "Layers" not in facts
    tables = resources_module.dynamodb_resources(_Lister(list_table_names=["orders"]))
    assert tables == [Resource("table", "orders", "DynamoDB table", "table_info", {"table": "orders"})]
    machines = resources_module.stepfunctions_resources(_Lister(list_state_machines=[
        {"name": "report-flow", "type": "EXPRESS", "creationDate": None}]))
    assert machines[0].detail == "Express workflow" and machines[0].arguments == {"name": "report-flow"}
    apis = resources_module.apigateway_resources(_Lister(list_apis=[Api(name="orders-api", kind="HTTP", id="a1")]))
    assert apis[0].detail == "HTTP API · a1" and apis[0].command == "api_info"
    assert {fact.label: fact.value for fact in apis[0].facts} == {"Kind": "HTTP API", "ID": "a1"}
    found = resources_module.messaging_resources(_Lister(
        queue_urls=["https://sqs.us-east-1.amazonaws.com/123/orders-dlq.fifo"],
        topic_arns=["arn:aws:sns:us-east-1:123:order-events"]))
    assert [(each.kind, each.name, each.command) for each in found] == [
        ("queue", "orders-dlq.fifo", "queue_info"), ("topic", "order-events", "topic_info")]
    assert found[0].facts[0].value == "FIFO queue" and found[1].facts[0].value == "Standard topic"
    assert is_searchable("s3") and is_searchable("athena") and not is_searchable("sagemaker_env")


def test_a_service_is_listed_once_then_kept_until_asked_again(runner, aws):
    first = runner.resources("s3")
    assert [(each.kind, each.name, each.command, each.arguments) for each in first.resources] == [
        ("bucket", BUCKET, "bucket_info", {"bucket": BUCKET})]
    assert not first.from_memory and first.seconds >= 0
    aws.create_bucket(Bucket="acme-new")
    kept = runner.resources("s3")
    assert kept.from_memory and [each.name for each in kept.resources] == [BUCKET]
    again = runner.resources("s3", refresh=True)
    assert not again.from_memory and [each.name for each in again.resources] == [BUCKET, "acme-new"]


def test_a_service_that_cant_be_listed_says_why(runner, monkeypatch):
    with pytest.raises(CantList, match="isn't ready yet"):
        runner.resources("sagemaker_env")
    with pytest.raises(CantRun, match="no service called 'ec2'"):
        runner.resources("ec2")

    def denied(core):
        from botocore.exceptions import ClientError

        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "not for you"}}, "ListBuckets")

    monkeypatch.setitem(resources_module.LISTERS, "s3", denied)
    with pytest.raises(CantList, match="Couldn't list S3: AWS refused it .AccessDenied.: not for you; needs s3:ListAllMyBuckets"):
        runner.resources("s3", refresh=True)


def test_resources_from_the_page(client):
    headers = {TOKEN_HEADER: TOKEN}
    answer = client.get("/api/resources/s3", headers=headers)
    assert answer.status_code == 200
    body = answer.json()
    assert body["service"] == "s3" and body["resources"][0]["name"] == BUCKET and body["read_at"]
    assert client.get("/api/resources/s3", headers=headers).json()["from_memory"] is True
    assert client.get("/api/resources/s3", params={"refresh": "true"}, headers=headers).json()["from_memory"] is False
    assert client.get("/api/resources/sagemaker_env", headers=headers).status_code == 422
    assert client.get("/api/resources/ec2", headers=headers).status_code == 400
    assert client.get("/api/resources/s3").status_code == 403
    services = client.get("/api/catalog", headers=headers).json()["services"]
    searchable = {service["key"]: service["searchable"] for service in services}
    assert searchable["lambda_functions"] and not searchable["sagemaker_env"]


def test_the_browser_lists_a_folder_a_page_at_a_time_keeping_nothing(client, aws, monkeypatch):
    headers = {TOKEN_HEADER: TOKEN}
    buckets = client.get("/api/s3/folder", headers=headers).json()
    assert [entry["name"] for entry in buckets["entries"]] == [BUCKET]
    assert buckets["crumbs"][0]["label"] == "All buckets" and buckets["entries"][0]["kind"] == "bucket"
    raw = client.get("/api/s3/folder", params={"uri": f"{BUCKET}/raw"}, headers=headers).json()
    assert raw["uri"] == f"s3://{BUCKET}/raw/"
    assert [crumb["label"] for crumb in raw["crumbs"]] == ["All buckets", BUCKET, "raw"]
    assert [(e["kind"], e["name"]) for e in raw["entries"]] == [("folder", "more"), ("file", "events.csv")]
    csv = raw["entries"][1]
    assert csv["type"] == "csv" and csv["size"] == 20 and not raw["more"]
    assert csv["modified"].startswith("20")
    assert raw["console"].startswith("https://console.aws.amazon.com/s3/buckets/acme-lake?prefix=raw%2F")

    monkeypatch.setattr(s3_browse, "PAGE_SIZE", 1)
    client = TestClient(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN))
    for i in range(3):
        aws.put_object(Bucket=BUCKET, Key=f"many/f{i}.txt", Body=b"x")
    first = client.get("/api/s3/folder", params={"uri": f"s3://{BUCKET}/many/"}, headers=headers).json()
    second = client.get("/api/s3/folder", params={"uri": f"s3://{BUCKET}/many/", "token": first["token"]},
                        headers=headers).json()
    assert first["more"] and [e["name"] for e in first["entries"] + second["entries"]] == ["f0.txt", "f1.txt"]
    deep = client.get("/api/s3/folder", params={"uri": f"s3://{BUCKET}/raw/", "deep": "true"}, headers=headers).json()
    assert deep["deep"] and deep["entries"][0]["key"] == "raw/events.csv"
    assert client.get("/api/s3/folder").status_code == 403


def test_a_folder_that_cant_be_listed_says_why_on_the_page(client):
    ghost = client.get("/api/s3/folder", params={"uri": "s3://ghost-bucket/"}, headers={TOKEN_HEADER: TOKEN}).json()
    assert ghost["error_code"] == "NoSuchBucket" and "no bucket named 'ghost-bucket'" in ghost["explanation"]
    assert ghost["entries"] == []
    assert s3_browse.list_explanation("NoCredentialsError", "b", "") == s3_browse.CREDENTIALS_HINT
    assert "--profile" in s3_browse.CREDENTIALS_HINT
    assert s3_browse.list_explanation("", "b", "") == ""


def test_the_browser_says_where_a_pasted_path_goes_and_looks_names_up(client):
    headers = {TOKEN_HEADER: TOKEN}
    opened = client.get("/api/s3/open", params={"path": f"s3://{BUCKET}/raw/events.csv"}, headers=headers).json()
    assert opened == {"folder": f"s3://{BUCKET}/raw/", "file": f"s3://{BUCKET}/raw/events.csv", "notice": ""}
    link = f"https://s3.console.aws.amazon.com/s3/buckets/{BUCKET}?prefix=raw/more/"
    opened_link = client.get("/api/s3/open", params={"path": link}, headers=headers).json()
    assert opened_link["folder"] == f"s3://{BUCKET}/raw/more/"
    missing = client.get("/api/s3/open", params={"path": f"{BUCKET}/raw/nope"}, headers=headers).json()
    assert "no file or folder named 'nope'" in missing["notice"]
    found = client.get("/api/s3/lookup", params={"uri": f"s3://{BUCKET}/raw/", "text": "ev"}, headers=headers).json()
    assert found["asked"] and [e["name"] for e in found["entries"]] == ["events.csv"]
    nothing = client.get("/api/s3/lookup", params={"uri": f"s3://{BUCKET}/raw/", "text": "a/b"}, headers=headers)
    assert nothing.json() == {"uri": f"s3://{BUCKET}/raw/", "text": "a/b", "asked": False, "entries": []}


def test_a_file_comes_whole_or_in_a_range_and_never_runs_in_the_page(client, aws):
    headers = {TOKEN_HEADER: TOKEN}
    whole = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/raw/events.csv"}, headers=headers)
    assert whole.status_code == 200 and whole.content == b"id,amount\n1,10\n2,20\n"
    assert whole.headers["content-type"] == "application/octet-stream"
    assert whole.headers["content-disposition"].startswith("attachment;")
    assert whole.headers["content-security-policy"].startswith("sandbox;")
    part = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/raw/events.csv"},
                      headers={**headers, "Range": "bytes=0-8"})
    assert part.status_code == 206 and part.content == b"id,amount"
    assert part.headers["content-range"] == "bytes 0-8/20" and part.headers["accept-ranges"] == "bytes"

    aws.put_object(Bucket=BUCKET, Key="pics/logo.svg", Body=b"<svg onload='alert(1)'/>", ContentType="text/html")
    aws.put_object(Bucket=BUCKET, Key="docs/a.pdf", Body=b"%PDF-1.4")
    svg = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/pics/logo.svg", "token": TOKEN})
    assert svg.headers["content-type"] == "image/svg+xml" and svg.headers["content-disposition"].startswith("inline")
    assert "sandbox" in svg.headers["content-security-policy"]
    pdf = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/docs/a.pdf", "token": TOKEN})
    assert pdf.headers["content-type"] == "application/pdf" and "sandbox" not in pdf.headers["content-security-policy"]
    saved = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/docs/a.pdf", "download": "1", "token": TOKEN})
    assert saved.headers["content-disposition"] == "attachment; filename*=UTF-8''a.pdf"


def test_a_file_that_cant_be_sent_says_why(client):
    headers = {TOKEN_HEADER: TOKEN}
    missing = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/raw/nope.csv"}, headers=headers)
    assert missing.status_code == 404 and "no file at" in missing.json()["message"]
    folder = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/raw/"}, headers=headers)
    assert folder.status_code == 400
    several = client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/raw/events.csv"},
                         headers={**headers, "Range": "bytes=0-1,4-5"})
    assert several.status_code == 416
    assert client.get("/api/s3/object", params={"uri": f"s3://{BUCKET}/raw/events.csv"}).status_code == 403


def test_picked_files_and_folders_come_as_one_zip_below_the_folder_they_share(client, aws):
    form = {"token": TOKEN, "uri": [f"s3://{BUCKET}/raw/more/", f"s3://{BUCKET}/raw/events.csv"], "name": ""}
    answer = client.post("/api/s3/zip", data=form)
    assert answer.status_code == 200 and answer.headers["content-type"] == "application/zip"
    assert answer.headers["content-disposition"] == "attachment; filename*=UTF-8''raw.zip"
    archive = zipfile.ZipFile(io.BytesIO(answer.content))
    assert sorted(archive.namelist()) == ["events.csv", "more/a.json"]
    assert archive.read("more/a.json") == b'{"a": 1}'
    assert client.post("/api/s3/zip", data={"uri": f"s3://{BUCKET}/raw/"}).status_code == 403
    empty = client.post("/api/s3/zip", data={"token": TOKEN, "uri": f"s3://{BUCKET}/nothing/"})
    assert empty.status_code == 404 and "no files" in empty.json()["message"]


def test_a_zips_plan_says_what_it_holds_before_the_download(client):
    headers = {TOKEN_HEADER: TOKEN}
    plan = client.post("/api/s3/zip-plan", json={"uris": [f"s3://{BUCKET}/raw/"], "name": "my lake"}, headers=headers)
    assert plan.json() == {"files": 2, "bytes": 28, "name": "my lake.zip"}
    empty = client.post("/api/s3/zip-plan", json={"uris": [f"s3://{BUCKET}/nothing/"]}, headers=headers)
    assert empty.status_code == 404
    assert client.post("/api/s3/zip-plan", json={"uris": []}).status_code == 403


def test_a_zip_too_big_is_refused_before_it_starts(client, monkeypatch):
    from aws_analyzer.server import s3_files
    monkeypatch.setattr(s3_files, "ZIP_MOST_FILES", 1)
    many = client.post("/api/s3/zip", data={"token": TOKEN, "uri": f"s3://{BUCKET}/raw/"})
    assert many.status_code == 413 and "more than 1 files" in many.json()["message"]
    monkeypatch.setattr(s3_files, "ZIP_MOST_FILES", 10)
    monkeypatch.setattr(s3_files, "ZIP_MOST_BYTES", 10)
    big = client.post("/api/s3/zip", data={"token": TOKEN, "uri": f"s3://{BUCKET}/raw/"})
    assert big.status_code == 413 and "aws s3 cp --recursive" in big.json()["message"]


def test_a_zips_paths_and_name_stay_inside_it():
    from aws_analyzer.server.s3_files import common_folder, zip_name, zip_path
    assert zip_path("raw/../../etc/passwd", "") == "raw/etc/passwd"
    assert zip_path("raw/2026/a.csv", "raw/") == "2026/a.csv"
    assert common_folder(["raw/2026/a.csv", "raw/2026/b/c.csv"]) == "raw/2026/"
    assert common_folder(["a.csv", "b/c.csv"]) == ""
    assert zip_name("../my files.zip", ["x"]) == "my files.zip"
    assert zip_name("", ["a.csv", "b.csv"], "lake") == "lake.zip"
    assert zip_name("", ["a.csv", "b.csv"]) == "files.zip"


def test_a_services_check_reads_its_overview_once_and_says_what_needs_attention(runner, aws):
    checked = runner.attention("s3")
    found = checked.attention
    assert found.call == "overview()" and not found.from_memory and not found.note
    assert checked.report.command == "overview" and "Turn on default encryption" in checked.report.html
    encryption = next(each for each in found.concerns if each.headline == "Turn on default encryption")
    assert encryption.level == "warn" and "SSE-S3 is free" in encryption.detail
    assert encryption.targets == [Target(BUCKET, "bucket_info", {"bucket": BUCKET})]
    assert [label for label, *_ in found.cards][:2] == ["Open to the internet", "Need attention"]
    assert runner.attention("s3").attention.from_memory
    assert not runner.attention("s3", refresh=True).attention.from_memory
    assert [each.service for each in runner.checked()] == ["s3"]
    with pytest.raises(CantRun, match="no service called 'ec2'"):
        runner.attention("ec2")


def test_a_check_that_cant_read_its_service_says_why(runner, monkeypatch):
    from botocore.exceptions import ClientError

    def denied(*args, **kwargs):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "ListBuckets")

    monkeypatch.setattr(runner._services["s3"].lanes[0].view.core, "list_buckets", denied)
    found = runner.attention("s3").attention
    assert found.concerns == [] and "AccessDenied" in found.note


def test_findings_become_concerns_worst_first_naming_their_resources():
    from aws_analyzer._kit.blocks import _Findings, _Note, _Table, _Verdict
    from aws_analyzer.lambda_functions.analysis.fleet import FINDING_KINDS, FleetIssue
    from aws_analyzer.lambda_functions.blocks.fleet import _Todo

    broken = FleetIssue(FINDING_KINDS[0], "warn", [("orders-etl (eu-west-1)", "It's in the Failed state.")])
    reports = [[
        _Verdict("2 of 5 functions need you.", tone="bad"),
        _Findings([("info", "orders-events has no subscriptions: nothing gets its messages."),
                   ("warn", "The queue orders is encrypted with a key SNS can't use: messages are dropped.")]),
        _Table(["Table", "Warning"], [["sessions", "Point-in-time recovery is off: a bad write can't be undone."]],
               title="Warnings (table_info(name) shows every finding)"),
        _Todo([broken]),
    ]]
    concerns = attention_module.concerns_of(reports, ["orders", "orders-events", "orders-etl"])
    assert [each.level for each in concerns] == ["warn", "warn", "warn", "info"]
    assert concerns[0].headline == "The queue orders is encrypted with a key SNS can't use"
    assert [target.name for target in concerns[0].targets] == ["orders"]
    assert concerns[1].targets == [Target("sessions")]
    assert concerns[2].headline == FINDING_KINDS[0].title and concerns[2].targets == [Target("orders-etl")]
    assert attention_module.verdict_of(reports) == ("2 of 5 functions need you.", "bad")
    assert attention_module.note_of([[_Note("Can't list: AccessDenied.", "warn")]]) == "Can't list: AccessDenied."
    assert attention_module.note_of(reports) == ""

    topic = Resource("topic", "orders-events", "SNS topic", "topic_info", {"name": "orders-events"})
    opened = attention_module.opened(concerns, attention_module.CHECKS["messaging"], {"orders-events": topic})
    assert opened[3].targets == [Target("orders-events", "topic_info", {"name": "orders-events"})]
    assert opened[0].targets == [Target("orders")]


def _pitr_off(table, price=""):
    return [table, f"Point-in-time recovery is off: a bad write can't be undone. Turning it on keeps 35 days{price}: "
                   f"aws dynamodb update-continuous-backups --table-name {table}"]


def test_one_finding_for_several_resources_is_one_concern_with_each_ones_command():
    from aws_analyzer._kit.blocks import _Table

    rows = [_pitr_off("orders"), _pitr_off("sessions")]
    [concern] = attention_module.concerns_of([[_Table(["Table", "Warning"], rows, title="Warnings")]])
    assert [target.name for target in concern.targets] == ["orders", "sessions"]
    assert "A bad write can't be undone." in str(concern.parts) and "Turning it on" in str(concern.parts)
    assert [(case.name, case.parts, case.commands) for case in concern.cases] == [
        ("orders", [], ["aws dynamodb update-continuous-backups --table-name orders"]),
        ("sessions", [], ["aws dynamodb update-continuous-backups --table-name sessions"])]


def test_what_differs_between_the_resources_stays_beside_each():
    from aws_analyzer._kit.blocks import _Table

    rows = [_pitr_off("orders", ", for about $4.10/month"), _pitr_off("sessions", ", for about $0.20/month")]
    [concern] = attention_module.concerns_of([[_Table(["Table", "Warning"], rows, title="Warnings")]])
    assert "Turning it on" not in str(concern.parts)
    assert "$4.10" in str(concern.cases[0].parts) and "$0.20" in str(concern.cases[1].parts)


def test_a_service_with_nothing_in_it_isnt_one_whose_checks_passed():
    from aws_analyzer._kit.blocks import _Cards, _Note, _Table

    check = attention_module.CHECKS["dynamodb"]
    zeros = _Cards([("Tables", "0"), ("Total size", "0 B"), ("Est. cost / month", "$0.00"), ("Idle", "-")])
    assert attention_module.nothing_of([[zeros, _Note("No tables here.")]], [], check) == "No DynamoDB tables"
    assert attention_module.nothing_of([[_Cards([("Tables", "3")])]], [], check) == ""
    assert attention_module.nothing_of([[zeros, _Table(["Table"], [["orders"]])]], [], check) == ""
    assert attention_module.nothing_of([[zeros, _Note("Couldn't read it all.", "warn")]], [], check) == ""


def test_an_empty_account_is_said_to_be_empty(aws):
    found = ReportRunner(Settings(region="eu-west-1")).attention("lambda_functions").attention
    assert found.nothing == "No Lambda functions" and found.is_regional and not found.concerns


def test_a_server_without_a_region_says_so_and_takes_one_once(aws, monkeypatch, tmp_path):
    for name in ("AWS_DEFAULT_REGION", "AWS_REGION", "AWS_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "none"))
    headers = {TOKEN_HEADER: TOKEN}
    with TestClient(create_app(ReportRunner(Settings()), TOKEN)) as client:
        def pick(region):
            return client.post("/api/region", json={"region": region}, headers=headers)

        assert client.get("/api/catalog", headers=headers).json()["region"] == ""
        refused = client.get("/api/resources/lambda_functions", headers=headers)
        assert refused.status_code == 422 and "No AWS region is set" in refused.json()["message"]
        assert client.post("/api/region", json={"region": "eu-west-1"}).status_code == 403
        assert pick("the moon").status_code == 400
        assert pick("eu-west-1").json() == {"region": "eu-west-1"}
        assert client.get("/api/catalog", headers=headers).json()["region"] == "eu-west-1"
        assert client.get("/api/resources/lambda_functions", headers=headers).status_code == 200
        assert pick("us-east-1").status_code == 409


def test_attention_from_the_page(client):
    headers = {TOKEN_HEADER: TOKEN}
    assert client.get("/api/attention", headers=headers).json() == {"checked": []}
    answer = client.get("/api/attention/s3", headers=headers)
    assert answer.status_code == 200
    body = answer.json()
    assert body["attention"]["service"] == "s3" and body["attention"]["concerns"] and body["report"]["html"]
    kept = client.get("/api/attention", headers=headers).json()["checked"]
    assert [each["service"] for each in kept] == ["s3"] and kept[0]["from_memory"] is True
    assert client.get("/api/attention/ec2", headers=headers).status_code == 400
    assert client.get("/api/attention/s3").status_code == 403
    services = client.get("/api/catalog", headers=headers).json()["services"]
    assert {service["key"] for service in services if not service["checkable"]} == {"cloudwatch_logs", "ecs", "glue", "iam", "rds", "redshift"}
    overviews = {service["key"]: service["overview"] for service in services}
    assert overviews["s3"] == "overview" and overviews["lambda_functions"] == "functions"


def test_the_pages_files_are_served_and_what_it_names_is_there(client):
    page = client.get(f"/?token={TOKEN}").text
    built = page_assets()
    assert built.scripts and built.styles
    for path in built.scripts + built.styles:
        assert f'"static/dist/{path}"' in page and client.get(f"/static/dist/{path}").status_code == 200
    assert '<div id="app">' in page and "__ASSETS__" not in page
    for service in SERVICES:
        assert (STATIC / "icons" / f"{service.icon}.svg").exists()
    assert client.get("/static/icons/favicon.svg").status_code == 200
    assert client.get("/static/../app.py").status_code == 404


def _source_hash(web: Path) -> str:
    """
    web/sources.ts's sourceHash, in Python: every file under web/src but tests, and the build's settings, sorted by
    their path from web/, each as its path, a newline, the SHA-256 of its bytes (Windows line endings made Unix
    ones) and a newline.
    """
    sources = [path.relative_to(web).as_posix() for path in (web / "src").rglob("*") if path.is_file()]
    sources = [path for path in sources if not re.search(r"\.test\.tsx?$", path)]
    digest = hashlib.sha256()
    for path in sorted(sources + list(BUILD_SETTINGS)):
        unix = (web / path).read_bytes().replace(b"\r\n", b"\n")
        digest.update(f"{path}\n{hashlib.sha256(unix).hexdigest()}\n".encode())
    return digest.hexdigest()


NEEDS_WEB = pytest.mark.skipif(not WEB.exists(), reason="web/ isn't here (an sdist ships only its build)")


@NEEDS_WEB
def test_the_committed_build_is_made_from_the_web_sources_as_they_are():
    built_from = (DIST / "sources.sha256").read_text().strip()
    assert built_from == _source_hash(WEB), (
        "src/aws_analyzer/server/static/dist/ was built from other sources than web/ holds: run `make web` (or "
        "`npm run build` in web/) and commit dist/ with the change.")


ROOTED_ADDRESS = re.compile(r"""["'`]/(api|static|ping)\b""")


@NEEDS_WEB
def test_the_page_asks_the_server_by_addresses_relative_to_itself():
    """
    On SageMaker the page is served under the notebook's /proxy/<port>/, so an address that starts with '/' skips the
    proxy and reaches Jupyter's own server, which answers 404 (the Errors tab's "The server answered 404.").
    """
    rooted = []
    for path in sorted((WEB / "src").rglob("*.ts*")):
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            if ROOTED_ADDRESS.search(line):
                rooted.append(f"{path.relative_to(WEB)}:{number}: {line.strip()}")
    assert not rooted, "Write the server's addresses as 'api/...', not '/api/...':\n" + "\n".join(rooted)


@NEEDS_WEB
def test_every_library_the_page_bundles_has_its_licence_beside_it():
    notices = (STATIC / "THIRD_PARTY.md").read_text(encoding="utf-8")
    bundled = json.loads((WEB / "package.json").read_text(encoding="utf-8"))["dependencies"]
    for name, version in bundled.items():
        assert f"| {name} | {version} |" in notices, f"{name} {version} isn't in server/static/THIRD_PARTY.md"


def test_the_build_settings_the_hash_reads_are_the_ones_web_lists():
    listed = re.search(r"BUILD_SETTINGS = \[([^\]]*)\]", (WEB / "sources.ts").read_text()).group(1)
    assert re.findall(r'"([^"]+)"', listed) == list(BUILD_SETTINGS)


def test_without_a_build_the_page_says_how_to_make_one_and_the_log_says_where(client, tmp_path, monkeypatch, caplog):
    with pytest.raises(MissingBuild, match="make web"):
        page_assets(tmp_path)
    monkeypatch.setattr(app_module, "page_assets", lambda: page_assets(tmp_path))
    with caplog.at_level(logging.ERROR, logger="aws_analyzer.server"):
        answer = client.get(f"/?token={TOKEN}")
    assert answer.status_code == 500 and "make web" in answer.text
    assert str(tmp_path) not in answer.text and TOKEN not in answer.text
    assert str(tmp_path / "manifest.json") in caplog.text


def test_the_pages_tags_name_its_built_files_from_the_static_folder():
    tags = PageAssets(scripts=("assets/main-1.js",), styles=("assets/main-2.css",)).tags()
    assert tags.splitlines() == ['<link rel="stylesheet" href="static/dist/assets/main-2.css">',
                                 '<script type="module" src="static/dist/assets/main-1.js"></script>']


@pytest.fixture
def quick_pings(monkeypatch):
    monkeypatch.setattr(ping, "PING_SECONDS", 0.05)
    monkeypatch.setattr(ping, "PINGS", 3)


def _events(text: str) -> list[tuple[str, dict]]:
    events = []
    for block in text.strip().split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.splitlines())
        events.append((fields["event"], json.loads(fields["data"])))
    return events


def test_the_proxy_check_page_needs_the_link_and_names_its_files(client):
    assert client.get("/ping").status_code == 403
    page = client.get(f"/ping?token={TOKEN}")
    assert page.status_code == 200 and f'content="{TOKEN}"' in page.text
    assert "static/ping.js" in page.text and "static/ping.css" in page.text and "socket_library" in page.text
    assert client.get("/ping").status_code == 200
    for name in ("ping.js", "ping.css"):
        assert client.get(f"/static/{name}").status_code == 200
    assert page.headers["Content-Security-Policy"] == POLICY


def test_the_ping_stream_sends_a_line_at_a_time_then_done(client, quick_pings):
    assert client.get("/api/ping-stream").status_code == 403
    assert client.get("/api/ping-stream?token=wrong").status_code == 403
    answer = client.get(f"/api/ping-stream?token={TOKEN}")
    assert answer.headers["content-type"].startswith("text/event-stream")
    assert answer.headers["x-accel-buffering"] == "no"
    events = _events(answer.text)
    assert [kind for kind, _ in events] == ["ping", "ping", "ping", "done"]
    assert [data["n"] for _, data in events[:3]] == [1, 2, 3]
    assert events[2][1]["sent"] - events[0][1]["sent"] >= 90
    assert client.get("/api/ping-stream", headers={TOKEN_HEADER: TOKEN}).status_code == 200


def test_the_ping_socket_wants_the_token_first_then_ticks_and_answers(client, quick_pings):
    with client.websocket_connect("/api/ping-socket") as socket:
        socket.send_text(json.dumps({"token": "wrong"}))
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
    assert closed.value.code == ping.WRONG_TOKEN

    with client.websocket_connect("/api/ping-socket") as socket:
        socket.send_text(json.dumps({"token": TOKEN}))
        assert socket.receive_json()["kind"] == "hello"
        socket.send_text("1")
        messages = []
        with pytest.raises(WebSocketDisconnect) as closed:
            while True:
                messages.append(socket.receive_json())
    assert closed.value.code == 1000
    assert [message["n"] for message in messages if message["kind"] == "tick"] == [1, 2, 3]
    assert [message["said"] for message in messages if message["kind"] == "pong"] == ["1"]


def test_the_server_says_which_websocket_library_it_has(monkeypatch):
    assert ping.socket_library().startswith(("websockets", "wsproto"))
    monkeypatch.setattr(ping.importlib.util, "find_spec", lambda name: None)
    assert ping.socket_library() == ""
    assert '&quot;socket_library&quot;: &quot;none&quot;' in ping.ping_page_html(TOKEN)


def test_on_sagemaker_the_terminal_also_gives_the_proxy_checks_link():
    metadata = {"ResourceArn": "arn:aws:sagemaker:ap-south-1:123456789012:notebook-instance/test2",
                "ResourceName": "test2"}
    link = page_link(8765, "abc", metadata=metadata, find_address=lambda name, region: "test2-kbmv.notebook."
                                                                                         "ap-south-1.sagemaker.aws")
    shown = cli.welcome(link, Settings(region="ap-south-1"), "127.0.0.1")
    assert "https://test2-kbmv.notebook.ap-south-1.sagemaker.aws/proxy/8765/ping?token=abc" in shown
    local = cli.welcome(page_link(8765, "abc", metadata={}), Settings(region="ap-south-1"), "127.0.0.1")
    assert "ping" not in local




def test_on_a_notebook_instance_the_link_goes_through_its_own_address():
    metadata = {"ResourceArn": "arn:aws:sagemaker:eu-west-1:123456789012:notebook-instance/churn-nb",
                "ResourceName": "churn-nb"}
    link = page_link(8765, "abc", metadata=metadata)
    assert link.url == "https://churn-nb.notebook.eu-west-1.sagemaker.aws/proxy/8765/?token=abc"
    assert link.local == "http://127.0.0.1:8765/?token=abc" and link.is_proxied
    assert link.where == "notebook instance churn-nb" and link.is_guess


def test_a_notebook_instance_link_uses_the_address_sagemaker_gives_it():
    metadata = {"ResourceArn": "arn:aws:sagemaker:ap-south-1:123456789012:notebook-instance/test2",
                "ResourceName": "test2"}
    asked = []

    def find_address(name, region):
        asked.append((name, region))
        return "test2-kbmv.notebook.ap-south-1.sagemaker.aws"

    link = page_link(8765, "abc", metadata=metadata, find_address=find_address)
    assert link.url == "https://test2-kbmv.notebook.ap-south-1.sagemaker.aws/proxy/8765/?token=abc"
    assert asked == [("test2", "ap-south-1")] and not link.is_guess
    shown = cli.welcome(link, Settings(region="ap-south-1"), "127.0.0.1")
    assert "guessed" not in shown


def test_when_sagemaker_doesnt_say_the_address_the_guess_says_how_to_mend_it():
    metadata = {"ResourceArn": "arn:aws:sagemaker:ap-south-1:123456789012:notebook-instance/test2",
                "ResourceName": "test2"}
    link = page_link(8765, "abc", metadata=metadata, find_address=lambda name, region: "")
    assert link.url == "https://test2.notebook.ap-south-1.sagemaker.aws/proxy/8765/?token=abc" and link.is_guess
    shown = cli.welcome(link, Settings(region="ap-south-1"), "127.0.0.1")
    assert "guessed from its name" in shown and "/proxy/8765/?token=abc" in shown


def test_the_notebook_instance_address_is_read_from_sagemaker(aws):
    import boto3

    from aws_analyzer.server.links import notebook_instance_address

    sagemaker = boto3.client("sagemaker", region_name="ap-south-1")
    sagemaker.create_notebook_instance(NotebookInstanceName="test2", InstanceType="ml.t3.medium",
                                       RoleArn="arn:aws:iam::123456789012:role/sm")
    address = notebook_instance_address("test2", "ap-south-1")
    assert address.endswith(".notebook.ap-south-1.sagemaker.aws") and not address.startswith("https://")
    assert notebook_instance_address("missing", "ap-south-1") == ""


@pytest.mark.parametrize(("app_type", "path"), [("JupyterLab", "jupyterlab/default"),
                                                ("CodeEditor", "codeeditor/default"),
                                                ("KernelGateway", "jupyter/default")])
def test_in_studio_the_link_goes_through_the_domains_address(app_type, path):
    metadata = {"ResourceArn": f"arn:aws:sagemaker:us-east-1:123456789012:app/d-abc123/churn/{app_type}/default",
                "DomainId": "d-abc123", "AppType": app_type, "SpaceName": "churn"}
    link = page_link(8800, "abc", metadata=metadata)
    assert link.url == f"https://d-abc123.studio.us-east-1.sagemaker.aws/{path}/proxy/8800/?token=abc"


def test_elsewhere_the_link_is_the_local_address(tmp_path):
    assert page_link(8765, "abc", metadata={}).url == "http://127.0.0.1:8765/?token=abc"
    assert not page_link(8765, "abc", metadata={}).is_proxied
    broken = tmp_path / "resource-metadata.json"
    broken.write_text("{not json")
    assert read_metadata(broken) == {} and read_metadata(tmp_path / "missing.json") == {}
    broken.write_text(json.dumps(["a list"]))
    assert read_metadata(broken) == {}




def test_a_taken_port_moves_to_the_next_free_one():
    import socket

    with socket.socket() as taken:
        taken.bind(("127.0.0.1", 0))
        port = taken.getsockname()[1]
        assert cli.free_port("127.0.0.1", port) != port


def test_serve_prints_the_link_then_runs_the_app(monkeypatch, capsys):
    started = {}
    monkeypatch.setattr(cli, "free_port", lambda host, wanted: wanted + 1)
    monkeypatch.setattr(cli, "page_link",
                        lambda port, token, host, **_: page_link(port, token, host=host, metadata={}))
    monkeypatch.setattr(cli.uvicorn, "run", lambda app, **options: started.update(app=app, **options))
    monkeypatch.setattr(cli, "install_aws_log", lambda log: None)
    assert cli.main(["serve", "--region", "eu-west-1", "--port", "9000"]) == 0
    shown = capsys.readouterr().out
    assert "Open: http://127.0.0.1:9001/?token=" in shown and "port 9000 was taken" in shown
    assert "Reads AWS in eu-west-1" in shown and "Ctrl+C stops it." in shown and shown.rstrip().endswith("Stopped.")
    assert started["host"] == "127.0.0.1" and started["port"] == 9001
    token = shown.split("?token=")[1].split()[0]
    assert TestClient(started["app"]).get(f"/?token={token}").status_code == 200


def test_listening_beyond_this_machine_says_who_can_reach_it():
    link = page_link(8765, "abc", host="0.0.0.0", metadata={})
    shown = cli.welcome(link, Settings(region="us-east-1"), "0.0.0.0")
    assert "anyone who can reach it" in shown


def test_without_a_command_it_shows_its_help(capsys):
    assert cli.main([]) == 2
    assert "serve" in capsys.readouterr().out


def test_python_dash_m_runs_the_same_command():
    src = Path(__file__).resolve().parents[1] / "src"
    shown = subprocess.run([sys.executable, "-m", "aws_analyzer", "serve", "--help"], cwd=src, capture_output=True,
                           text=True, check=True).stdout
    assert "--port" in shown and "--region" in shown


def _server(port, *, pid=None, started="2026-12-21T10:00:00+00:00", url=None):
    from aws_analyzer.server.running import RunningServer

    return RunningServer(url=url or f"http://127.0.0.1:{port}/?token=abc", local=f"http://127.0.0.1:{port}/?token=abc",
                         host="127.0.0.1", port=port, pid=pid or os.getpid(), region="eu-west-1", started=started)


def test_url_prints_the_link_of_the_server_serve_wrote_down(tmp_path, monkeypatch, capsys):
    import socket

    from aws_analyzer.server import running

    monkeypatch.setenv("AWS_ANALYZER_SERVERS", str(tmp_path))
    with socket.socket() as listening:
        listening.bind(("127.0.0.1", 0))
        listening.listen()
        port = listening.getsockname()[1]
        record = running.record_server(_server(port), running.servers_folder())
        assert record == tmp_path / f"{port}.json" and (record.stat().st_mode & 0o777) == 0o600
        assert cli.main(["url"]) == 0
        shown = capsys.readouterr().out
        assert f"Open: http://127.0.0.1:{port}/?token=abc" in shown and "reading eu-west-1" in shown
        assert cli.main(["url", "--plain"]) == 0
        assert capsys.readouterr().out == f"http://127.0.0.1:{port}/?token=abc\n"
        assert cli.main(["url", "--port", str(port + 1)]) == 1
        assert f"Running on another port: {port}" in capsys.readouterr().out
    running.forget_server(record, os.getpid())
    assert not record.exists()


def test_url_forgets_a_server_that_is_gone_and_says_how_to_start_one(tmp_path, monkeypatch, capsys):
    import socket

    from aws_analyzer.server import running

    monkeypatch.setenv("AWS_ANALYZER_SERVERS", str(tmp_path))
    with socket.socket() as closed:
        closed.bind(("127.0.0.1", 0))
        port = closed.getsockname()[1]
    record = running.record_server(_server(port), tmp_path)
    (tmp_path / "broken.json").write_text("{not json")
    assert cli.main(["url"]) == 1
    assert "No aws-analyzer server is running here." in capsys.readouterr().out
    assert not record.exists() and not (tmp_path / "broken.json").exists()


def test_url_lists_several_servers_newest_first_and_keeps_another_servers_file():
    from aws_analyzer.server import running

    older, newer = _server(8765, started="2026-12-21T09:00:00+00:00"), _server(8766)
    shown, code = cli.show_url([newer, older])
    assert code == 0 and "2 aws-analyzer servers" in shown and shown.index(":8766/") < shown.index(":8765/")
    proxied = _server(8765, url="https://nb.notebook.eu-west-1.sagemaker.aws/proxy/8765/?token=abc")
    assert "On this machine: http://127.0.0.1:8765/" in cli.show_url([proxied])[0]
    assert running.record_server(older, None) is None


def test_serve_writes_its_link_down_while_it_runs(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("AWS_ANALYZER_SERVERS", str(tmp_path))
    seen = {}
    monkeypatch.setattr(cli, "free_port", lambda host, wanted: wanted)
    monkeypatch.setattr(cli, "page_link",
                        lambda port, token, host, **_: page_link(port, token, host=host, metadata={}))
    monkeypatch.setattr(cli, "install_aws_log", lambda log: None)
    monkeypatch.setattr(cli.uvicorn, "run", lambda app, **options: seen.update(
        record=json.loads((tmp_path / "9000.json").read_text())))
    assert cli.main(["serve", "--port", "9000"]) == 0
    shown = capsys.readouterr().out
    assert seen["record"]["url"] in shown and seen["record"]["pid"] == os.getpid()
    assert "aws-analyzer url" in shown and not (tmp_path / "9000.json").exists()
