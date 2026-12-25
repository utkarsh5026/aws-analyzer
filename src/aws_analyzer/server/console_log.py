"""
What `aws-analyzer serve` writes to its terminal while it runs: a line per request the browser sends (its method,
path, status and time) and a line per AWS call the server makes for it (service, operation, region, the names it
asked about, how it ended and how long it took), coloured so a failure stands out. Only the terminal command turns it
on (`install_aws_log`, `RequestLog`); a notebook never sees it, and `--quiet` turns it off.

Every request gets a number (`#12`), and an AWS call made while it's being answered carries the same number, so the
reads behind a slow or failed page are easy to find. A command run as a job reads on a thread of its own, which
doesn't know its request, so its calls carry the job's thread name instead. The link's token never reaches the log.
"""

from __future__ import annotations

import itertools
import logging
import os
import sys
import threading
import time
from collections.abc import Awaitable, Callable, MutableMapping
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime
from typing import Any, TextIO
from urllib.parse import parse_qsl, urlencode

from botocore.client import BaseClient
from botocore.exceptions import ClientError

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
App = Callable[[Scope, Receive, Send], Awaitable[None]]

HIDDEN_QUERY = ("token",)
HIDDEN_VALUE = "hidden"
QUIET_PREFIXES = ("/assets/", "/static/", "/icons/")
POLLED = ("GET", "/api/watch")
SLOW_MS = 1000
VERY_SLOW_MS = 5000
NAMED_PARAMS = ("Bucket", "Key", "Prefix", "FunctionName", "TableName", "IndexName", "LogGroupName", "QueueUrl",
                "TopicArn", "StateMachineArn", "ExecutionArn", "RestApiId", "ApiId", "knowledgeBaseId",
                "dataSourceId", "QueryExecutionId", "WorkGroup", "DatabaseName", "Name", "DomainName")
MOST_PARAMS = 3
PARAM_CHARS = 60
PATH_WIDTH = 44

RESET = "\033[0m"
BOLD = "\033[1m"
DIM = "\033[2m"
RED = "\033[31m"
GREEN = "\033[32m"
YELLOW = "\033[33m"
BLUE = "\033[34m"
MAGENTA = "\033[35m"
CYAN = "\033[36m"
METHOD_COLOURS = {"GET": BLUE, "POST": MAGENTA, "DELETE": RED, "PUT": YELLOW, "WS": CYAN}

_request_number: ContextVar[int | None] = ContextVar("aws_analyzer_request", default=None)
_numbers = itertools.count(1)

QUIET_THREADS = frozenset({"demo-queue"})


def wants_colour(stream: TextIO, environ: MutableMapping[str, str] | None = None) -> bool:
    """
    Whether to colour the log: never with NO_COLOR set, always with FORCE_COLOR, else only on a terminal.
    """
    environ = os.environ if environ is None else environ
    if environ.get("NO_COLOR"):
        return False
    if environ.get("FORCE_COLOR"):
        return True
    is_terminal = getattr(stream, "isatty", None)
    return bool(is_terminal and is_terminal())


@dataclass
class ConsoleLog:
    """
    Where the lines go and whether they're coloured; one lock, so lines from threads never interleave.
    """

    stream: TextIO
    colour: bool
    lock: threading.Lock

    def paint(self, text: str, *codes: str) -> str:
        """
        The text in the given ANSI colours, or as it is when the log isn't coloured.
        """
        if not self.colour or not codes:
            return text
        return f"{''.join(codes)}{text}{RESET}"

    def write(self, line: str) -> None:
        """
        One line, with the time first.
        """
        stamp = self.paint(datetime.now().strftime("%H:%M:%S"), DIM)
        with self.lock:
            self.stream.write(f"{stamp} {line}\n")
            self.stream.flush()


def console_log(stream: TextIO | None = None) -> ConsoleLog:
    """
    The log for the terminal: stderr unless told otherwise, coloured when it's a terminal.
    """
    stream = stream or sys.stderr
    return ConsoleLog(stream=stream, colour=wants_colour(stream), lock=threading.Lock())


def shown_path(path: str, query_string: bytes) -> str:
    """
    The path and query as the log shows them, with the token's value hidden.
    """
    query = query_string.decode("latin-1")
    if not query:
        return path
    pairs = [(name, HIDDEN_VALUE if name in HIDDEN_QUERY else value)
             for name, value in parse_qsl(query, keep_blank_values=True)]
    return f"{path}?{urlencode(pairs, safe='/:@,')}"


def status_colour(status: int) -> str:
    """
    Green for success, cyan for a redirect, yellow for the browser's mistake, red for the server's.
    """
    if status >= 500:
        return RED
    if status >= 400:
        return YELLOW
    if status >= 300:
        return CYAN
    return GREEN


def time_colour(milliseconds: float) -> str:
    """
    Dim for quick, yellow past a second, red past five.
    """
    if milliseconds >= VERY_SLOW_MS:
        return RED
    if milliseconds >= SLOW_MS:
        return YELLOW
    return DIM


def took(milliseconds: float) -> str:
    """
    84 -> '84 ms', 2350 -> '2.35 s'.
    """
    if milliseconds >= SLOW_MS:
        return f"{milliseconds / 1000:.2f} s"
    return f"{milliseconds:.0f} ms"


@dataclass
class Asked:
    """
    One request as the log knows it: its number, method, path (token hidden) and when it came in.
    """

    number: int
    method: str
    path: str
    started: float

    def milliseconds(self) -> float:
        """
        How long it's been since it came in.
        """
        return (time.perf_counter() - self.started) * 1000


def asked(scope: Scope, method: str) -> Asked:
    """
    A new request's record, numbered, with the token hidden from its path.
    """
    path = shown_path(scope.get("path", ""), scope.get("query_string", b""))
    return Asked(number=next(_numbers), method=method, path=path, started=time.perf_counter())


def request_line(log: ConsoleLog, request: Asked, *, status: int, milliseconds: float, note: str = "") -> str:
    """
    A request's line: number, method, status, path and time, each coloured by what it says.
    """
    is_quiet = request.path.startswith(QUIET_PREFIXES)
    method_text = log.paint(f"{request.method:<6}", BOLD, METHOD_COLOURS.get(request.method, ""))
    status_text = log.paint(str(status), BOLD, status_colour(status)) if status else log.paint("---", RED)
    path_text = f"{request.path:<{PATH_WIDTH}}"
    if is_quiet:
        path_text = log.paint(path_text, DIM)
    time_text = log.paint(f"{took(milliseconds):>8}", time_colour(milliseconds))
    note_text = f"  {log.paint(note, DIM)}" if note else ""
    return f"{log.paint(f'#{request.number:<4}', DIM)} {method_text} {status_text}  {path_text} {time_text}{note_text}"


@dataclass
class _Answer:
    """
    What a request's response said, as it went out.
    """

    status: int = 0
    is_stream: bool = False


class RequestLog:
    """
    ASGI middleware writing a line per HTTP request, once its response is sent, and a line when a WebSocket opens
    and when it closes; the page asking how the watched things are (POLLED), every few seconds and without an AWS call,
    is left out unless it fails. It numbers each request for the AWS calls made while it's answered.
    """

    def __init__(self, app: App, log: ConsoleLog) -> None:
        self.app = app
        self.log = log

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            await self._http(scope, receive, send)
        elif scope["type"] == "websocket":
            await self._websocket(scope, receive, send)
        else:
            await self.app(scope, receive, send)

    async def _http(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = asked(scope, scope["method"])
        token = _request_number.set(request.number)
        answer = _Answer()

        async def sending(message: Message) -> None:
            if message["type"] == "http.response.start":
                answer.status = message["status"]
                content_type = dict(message.get("headers", [])).get(b"content-type", b"")
                answer.is_stream = content_type.startswith(b"text/event-stream")
            await send(message)

        try:
            await self.app(scope, receive, sending)
        except BaseException:
            self._write(request, answer.status or 500, "failed: see the error below")
            raise
        finally:
            _request_number.reset(token)
        if (request.method, request.path) == POLLED and answer.status == 200:
            return
        self._write(request, answer.status, "stream ended" if answer.is_stream else "")

    async def _websocket(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = asked(scope, "WS")
        token = _request_number.set(request.number)
        self.log.write(request_line(self.log, request, status=101, milliseconds=0, note="opened"))
        try:
            await self.app(scope, receive, send)
        finally:
            _request_number.reset(token)
            self._write(request, 101, "closed")

    def _write(self, request: Asked, status: int, note: str) -> None:
        line = request_line(self.log, request, status=status, milliseconds=request.milliseconds(), note=note)
        self.log.write(line)


def named_params(params: MutableMapping[str, Any]) -> str:
    """
    The names an AWS call asked about ('Bucket=acme-raw Prefix=incoming/'), the first few, each cut short.
    """
    shown = []
    for name in NAMED_PARAMS:
        value = params.get(name)
        if isinstance(value, str) and value:
            clipped = value if len(value) <= PARAM_CHARS else f"{value[:PARAM_CHARS - 1]}…"
            shown.append(f"{name}={clipped}")
        if len(shown) == MOST_PARAMS:
            break
    return " ".join(shown)


def _caller() -> str:
    """
    Who made the call: the request's number when it's known, else the thread's name.
    """
    number = _request_number.get()
    if number is not None:
        return f"#{number}"
    return threading.current_thread().name


@dataclass
class AwsCall:
    """
    One AWS call as the log says it.
    """

    service: str
    operation: str
    region: str
    params: str
    milliseconds: float
    error_code: str = ""
    http_status: int = 0
    retries: int = 0


def aws_line(log: ConsoleLog, call: AwsCall, caller: str) -> str:
    """
    An AWS call's line, under its request: 'aws lambda.GetFunction us-east-1 FunctionName=etl  84 ms', in red with
    the error code when AWS refused it.
    """
    arrow = log.paint(f"  ↳ {caller:<6}", DIM)
    label = log.paint("aws", BOLD, YELLOW)
    name = log.paint(f"{call.service}.{call.operation}", BOLD)
    region = log.paint(call.region or "-", DIM)
    params = f"  {log.paint(call.params, DIM)}" if call.params else ""
    time_text = log.paint(took(call.milliseconds), time_colour(call.milliseconds))
    retries = f"  {log.paint(f'{call.retries} retries', YELLOW)}" if call.retries else ""
    if call.error_code:
        status = f" ({call.http_status})" if call.http_status else ""
        outcome = log.paint(f"✗ {call.error_code}{status}", BOLD, RED)
    else:
        outcome = log.paint("✓", GREEN)
    return f"{arrow} {label} {name} {region}{params}  {outcome}  {time_text}{retries}"


def _described(client: BaseClient, operation: str, params: MutableMapping[str, Any], started: float) -> AwsCall:
    return AwsCall(service=client.meta.service_model.service_name, operation=operation,
                   region=client.meta.region_name or "", params=named_params(params),
                   milliseconds=(time.perf_counter() - started) * 1000)


_installed: dict[str, Any] = {}


def install_aws_log(log: ConsoleLog) -> Callable[[], None]:
    """
    Writes a line for every AWS call any boto3 client in this process makes, from now on, and returns what undoes
    it. It wraps botocore's one entry point for a call, so the clients the analyzers already hold are covered too.
    Calling it again replaces the log, never wraps twice.
    """
    original = _installed.get("original") or BaseClient._make_api_call
    _installed["original"] = original

    def logged_call(client: BaseClient, operation: str, params: MutableMapping[str, Any]) -> Any:
        if threading.current_thread().name in QUIET_THREADS:
            return original(client, operation, params)
        started = time.perf_counter()
        try:
            response = original(client, operation, params)
        except ClientError as exc:
            call = _described(client, operation, params, started)
            call.error_code = exc.response.get("Error", {}).get("Code", "") or type(exc).__name__
            call.http_status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode", 0)
            log.write(aws_line(log, call, _caller()))
            raise
        except Exception as exc:
            call = _described(client, operation, params, started)
            call.error_code = type(exc).__name__
            log.write(aws_line(log, call, _caller()))
            raise
        call = _described(client, operation, params, started)
        call.retries = response.get("ResponseMetadata", {}).get("RetryAttempts", 0) if isinstance(response, dict) else 0
        log.write(aws_line(log, call, _caller()))
        return response

    BaseClient._make_api_call = logged_call

    def undo() -> None:
        BaseClient._make_api_call = original
        _installed.pop("original", None)

    return undo


class LevelColours(logging.Formatter):
    """
    The server's own log lines (an error's traceback, a warning) with the level coloured: red for errors, yellow
    for warnings.
    """

    LEVELS = {"CRITICAL": RED, "ERROR": RED, "WARNING": YELLOW, "INFO": GREEN, "DEBUG": DIM}

    def __init__(self, log: ConsoleLog) -> None:
        super().__init__("%(levelname)s %(name)s: %(message)s")
        self.log = log

    def format(self, record: logging.LogRecord) -> str:
        """
        The line as the plain format writes it, its level in its colour.
        """
        line = super().format(record)
        level = record.levelname
        return line.replace(level, self.log.paint(level, BOLD, self.LEVELS.get(level, "")), 1)
