"""
The terminal log `aws-analyzer serve` writes: a line per request and per AWS call, coloured, the token hidden.
"""

from __future__ import annotations

import io
import json
import logging
import threading

import boto3
import pytest
from botocore.client import BaseClient
from fastapi.testclient import TestClient
from moto import mock_aws
from starlette.websockets import WebSocketDisconnect

from aws_analyzer.server import cli
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.console_log import (
    RED,
    ConsoleLog,
    LevelColours,
    RequestLog,
    install_aws_log,
    named_params,
    shown_path,
    wants_colour,
)
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "secret-token"


def plain_log() -> ConsoleLog:
    return ConsoleLog(stream=io.StringIO(), colour=False, lock=threading.Lock())


@pytest.fixture
def logged():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket="acme-raw")
        s3.put_object(Bucket="acme-raw", Key="incoming/a.csv", Body=b"a,b\n1,2\n")
        log = plain_log()
        undo = install_aws_log(log)
        app = RequestLog(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN), log)
        try:
            yield TestClient(app), log
        finally:
            undo()


def lines(log: ConsoleLog) -> list[str]:
    return log.stream.getvalue().splitlines()


def test_each_request_is_a_line_with_its_status_and_the_token_hidden(logged):
    client, log = logged
    client.get(f"/?token={TOKEN}")
    client.get("/api/catalog", headers={TOKEN_HEADER: TOKEN})
    client.get("/api/nothing", headers={TOKEN_HEADER: TOKEN})

    written = lines(log)
    assert TOKEN not in log.stream.getvalue()
    assert any("GET" in line and " 200 " in line and "/?token=hidden" in line for line in written)
    assert any(" 200 " in line and "/api/catalog" in line for line in written)
    assert any(" 404 " in line and "/api/nothing" in line for line in written)


def test_an_aws_call_is_a_line_under_the_request_that_made_it(logged):
    client, log = logged
    client.get("/api/s3/folder?uri=s3://acme-raw/", headers={TOKEN_HEADER: TOKEN})
    client.get("/api/s3/folder?uri=s3://nope-bucket/", headers={TOKEN_HEADER: TOKEN})

    written = lines(log)
    found = next(line for line in written if "Bucket=acme-raw" in line)
    refused = next(line for line in written if "Bucket=nope-bucket" in line)
    assert "aws s3.ListObjectsV2 us-east-1" in found and "✓" in found
    assert "✗ NoSuchBucket (404)" in refused
    request_number = found.split("↳")[1].split()[0]
    assert any(line.split()[1] == request_number and "/api/s3/folder" in line for line in written)


def test_a_websocket_says_when_it_opens_and_closes(logged):
    client, log = logged
    with pytest.raises(WebSocketDisconnect), client.websocket_connect("/api/ping-socket") as socket:
        socket.send_text(json.dumps({"token": "wrong"}))
        socket.receive_text()
    written = lines(log)
    assert any("WS" in line and "opened" in line for line in written)
    assert any("WS" in line and "closed" in line for line in written)


def test_installing_twice_wraps_once_and_undo_puts_botocore_back():
    original = BaseClient._make_api_call
    install_aws_log(plain_log())
    undo = install_aws_log(plain_log())
    undo()
    assert BaseClient._make_api_call is original


def test_colour_follows_the_terminal_and_the_usual_variables():
    class Terminal(io.StringIO):
        def isatty(self) -> bool:
            return True

    assert wants_colour(Terminal(), {}) and not wants_colour(io.StringIO(), {})
    assert not wants_colour(Terminal(), {"NO_COLOR": "1"})
    assert wants_colour(io.StringIO(), {"FORCE_COLOR": "1"})


def test_what_a_line_shows_of_a_call_and_a_path():
    assert named_params({"Bucket": "acme", "Prefix": "in/", "MaxKeys": 10}) == "Bucket=acme Prefix=in/"
    assert named_params({"FunctionName": "x" * 100}).endswith("…")
    assert shown_path("/api/x", b"token=abc&uri=s3://a/b") == "/api/x?token=hidden&uri=s3://a/b"
    assert shown_path("/api/x", b"") == "/api/x"


def test_the_server_own_errors_have_their_level_in_red():
    log = ConsoleLog(stream=io.StringIO(), colour=True, lock=threading.Lock())
    record = logging.LogRecord("aws_analyzer.server", logging.ERROR, __file__, 1, "broke", None, None)
    assert f"{RED}ERROR" in LevelColours(log).format(record)


def test_serve_logs_unless_quiet(monkeypatch):
    served = []
    monkeypatch.setattr(cli.uvicorn, "run", lambda app, **kwargs: served.append(app))
    monkeypatch.setattr(cli, "install_aws_log", lambda log: None)
    monkeypatch.setattr(cli, "page_link", lambda *args, **kwargs: cli.PageLink(
        url="http://127.0.0.1:1/", local="http://127.0.0.1:1/", where="this machine", token="t"))
    cli.main(["serve", "--region", "us-east-1", "--port", "18765"])
    cli.main(["serve", "--region", "us-east-1", "--port", "18765", "--quiet"])
    assert isinstance(served[0], RequestLog) and not isinstance(served[1], RequestLog)
