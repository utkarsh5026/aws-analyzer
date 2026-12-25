"""
A log line read as a person would: how serious it is, what it says without the time and IDs written before it, its
JSON fields, the request it belongs to and, for an error, the text that makes two of them the same problem.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any

from ..._kit.loglevels import (
    LEVEL_FIELDS, STATUS_FIELDS, fields_say_success, is_good_status, text_says_success,
)
from ..._kit.text import _clip

ERROR, WARN, OK, INFO, DEBUG, PLATFORM, PLAIN = "error", "warn", "ok", "info", "debug", "platform", ""

_LEVELS = {
    "FATAL": ERROR, "CRITICAL": ERROR, "SEVERE": ERROR, "ERROR": ERROR, "ERR": ERROR, "EMERGENCY": ERROR,
    "ALERT": ERROR, "WARN": WARN, "WARNING": WARN, "INFO": INFO, "NOTICE": INFO, "DEBUG": DEBUG, "TRACE": DEBUG,
}
_MESSAGE_FIELDS = ("message", "msg", "errorMessage", "event", "log")
_REQUEST_FIELDS = ("requestId", "request_id", "aws_request_id", "function_request_id", "AWSRequestId")
_ERROR_TYPE_FIELDS = ("errorType", "exception_name", "error_type")
SHOWN_FIELDS = frozenset((*LEVEL_FIELDS, *_MESSAGE_FIELDS, *_REQUEST_FIELDS, "time", "timestamp", "@timestamp", "ts"))
"""
The fields every line of the list shows already: its time, level, message and request.
"""
_EMPTY = (None, "", "-", 0, False)
_LEVEL_HEAD = 200
_BODY_MOST = 2_000
_SIGNATURE_MOST = 200
_SERVER_ERROR, _CLIENT_ERROR = 500, 400

_LEVEL_RE = re.compile(r"\b(FATAL|CRITICAL|SEVERE|ERROR|WARNING|WARN|NOTICE|INFO|DEBUG|TRACE)\b")
_KEYED_LEVEL_RE = re.compile(r"\blevel=\"?(\w+)", re.I)
_PLATFORM_RE = re.compile(r"^(START|END|REPORT) RequestId:|^(INIT_START|INIT_REPORT|EXTENSION|TELEMETRY|LOGS)\b")
_FAILURE_RE = re.compile(
    r"Traceback \(most recent call last\)|Task timed out after|Runtime exited|^\s*error\b|"
    r"\b[A-Za-z_][\w.]*(?:Error|Exception)\b\s*(?::|$)", re.I | re.M)
_ACCESS_STATUS_RE = re.compile(r"\" (\d{3}) ")
_UUID = r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
_UUID_RE = re.compile(rf"\b{_UUID}\b")
_WRITTEN_FIRST_RE = re.compile(
    rf"^(?:\s*(?:\[?(?:FATAL|CRITICAL|SEVERE|ERROR|WARNING|WARN|SUCCESS|NOTICE|INFO|DEBUG|TRACE)\]?:?(?=\s)|"
    rf"\[?\d{{4}}-\d{{2}}-\d{{2}}[T ]\d{{2}}:\d{{2}}:\d{{2}}(?:[.,]\d+)?(?:Z|[+-]\d{{2}}:?\d{{2}})?\]?|"
    rf"(?:RequestId: )?{_UUID}(?=\s)))+[\s:-]*")
_VARYING = (
    (_UUID_RE, "<id>"),
    (re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?Z?"), "<time>"),
    (re.compile(r"\b(?=[0-9a-fA-F]*\d)[0-9a-fA-F]{8,}\b"), "<id>"),
    (re.compile(r"\d+(?:\.\d+)?"), "<n>"),
)


@dataclass
class ReadLine:
    """
    A line's level ('error', 'warn', 'ok' for one that says something worked, 'info', 'debug', 'platform' for what the
    service writes itself, '' when it says none), what it says, its JSON fields but the ones already shown, the request it belongs to, and every field as
    written (`written`, empty for a line of text).
    """

    level: str
    body: str
    fields: dict[str, Any] = field(default_factory=dict)
    request_id: str = ""
    written: dict[str, Any] = field(default_factory=dict)


def field_text(value: Any) -> str:
    """
    A JSON field's value as text: a string as it is, anything else as JSON writes it (true, 504, {"a": 1}).
    """
    return value if isinstance(value, str) else json.dumps(value, default=str)


def _json_of(message: str) -> dict[str, Any] | None:
    text = message.strip()
    if not (text.startswith("{") and text.endswith("}")):
        return None
    try:
        found = json.loads(text)
    except (ValueError, RecursionError):
        return None
    return found if isinstance(found, dict) else None


def json_fields(message: str) -> dict[str, Any]:
    """
    A JSON line's fields, empty for a line of text.
    """
    return _json_of(message) or {}


def _first_field(fields: dict[str, Any], names: tuple[str, ...]) -> tuple[str, Any]:
    return next(((name, fields[name]) for name in names if fields.get(name) not in _EMPTY), ("", None))


def _status_level(status: Any) -> str:
    code = int(status) if str(status).isdigit() else 0
    if code >= _SERVER_ERROR:
        return ERROR
    if code >= _CLIENT_ERROR:
        return WARN
    return OK if is_good_status(status) else PLAIN


def _platform_json(fields: dict[str, Any]) -> ReadLine | None:
    """
    One of the lines Lambda writes about a run itself in its JSON format ({"type": "platform.report", ...}).
    """
    kind = str(fields.get("type") or "")
    if not kind.startswith("platform."):
        return None
    record = fields.get("record") if isinstance(fields.get("record"), dict) else {}
    outcome = str(record.get("status") or "")
    body = " ".join(part for part in (kind, outcome) if part)
    return ReadLine(PLATFORM, body, record, str(record.get("requestId") or ""), fields)


def _access_body(fields: dict[str, Any], status_name: str) -> tuple[str, set[str]]:
    asked = _first_field(fields, ("routeKey", "resourcePath", "path", "uri"))
    method = _first_field(fields, ("httpMethod", "method"))
    has_method = str(method[1]) in str(asked[1]).split()
    parts = (fields[status_name], None if has_method else method[1], asked[1])
    return " ".join(str(part) for part in parts if part), {status_name, method[0], asked[0]}


def _json_body(fields: dict[str, Any]) -> tuple[str, set[str]]:
    """
    What a JSON line says, and the fields that say it: its message with its error's type before it (Node.js writes an
    error as an object in the message), or for an access log's line its status, method and path.
    """
    name, said = _first_field(fields, _MESSAGE_FIELDS)
    if isinstance(said, dict) and _first_field(said, _MESSAGE_FIELDS)[0]:
        return _json_body(said)[0], set()
    type_name, error_type = _first_field(fields, _ERROR_TYPE_FIELDS)
    if name:
        text = said if isinstance(said, str) else json.dumps(said, default=str)
        has_type = not error_type or str(error_type) in text
        return (text if has_type else f"{error_type}: {text}"), {name, type_name} - {""}
    status_name = _first_field(fields, STATUS_FIELDS)[0]
    if status_name:
        return _access_body(fields, status_name)
    return json.dumps(fields, default=str), set()


def _json_level(fields: dict[str, Any], written: str) -> str:
    """
    How serious a JSON line is: by the level it's `written` at, else by its HTTP status or its error; one that's only
    information is 'ok' when it says something worked.
    """
    level = _LEVELS.get(written.upper(), PLAIN)
    if not level:
        level = _status_level(_first_field(fields, STATUS_FIELDS)[1])
    has_error = _first_field(fields, (*_ERROR_TYPE_FIELDS, "errorMessage", "exception"))[0]
    if level in (PLAIN, OK) and has_error:
        return ERROR
    return OK if level in (PLAIN, INFO) and fields_say_success(fields) else level


def _read_json(fields: dict[str, Any], message: str) -> ReadLine:
    platform = _platform_json(fields)
    if platform:
        return platform
    level_name, written = _first_field(fields, LEVEL_FIELDS)
    level = _json_level(fields, str(written))
    body, used = _json_body(fields)
    request_name, request = _first_field(fields, _REQUEST_FIELDS)
    shown = used | {level_name, request_name}
    rest = {name: value for name, value in fields.items() if name not in shown}
    return ReadLine(level, body[:_BODY_MOST], rest, str(request or ""), fields)


def _text_level(message: str) -> str:
    """
    How serious a line of text is: by the first level it names near its start, else by the error or HTTP status in it.
    """
    if _PLATFORM_RE.match(message):
        return PLATFORM
    keyed = _KEYED_LEVEL_RE.search(message)
    if keyed and keyed.group(1).upper() in _LEVELS:
        return _LEVELS[keyed.group(1).upper()]
    if text_says_success(message):
        return OK
    named = _LEVEL_RE.search(message[:_LEVEL_HEAD])
    if named:
        return _LEVELS[named.group(1)]
    if _FAILURE_RE.search(message):
        return ERROR
    status = _ACCESS_STATUS_RE.search(message)
    return _status_level(status.group(1)) if status else PLAIN


def read_line(message: str) -> ReadLine:
    """
    A log line's level, what it says, its fields and its request, from JSON or text.
    """
    fields = _json_of(message)
    if fields:
        return _read_json(fields, message)
    level = _text_level(message)
    found = _UUID_RE.search(message)
    body = message.strip() if level == PLATFORM else _WRITTEN_FIRST_RE.sub("", message, count=1).strip()
    return ReadLine(level, (body or message.strip())[:_BODY_MOST], {}, found.group(0) if found else "")


def line_headline(body: str) -> str:
    """
    A line's one-line summary: its first line, or for a Python traceback the last, which names the error.
    """
    rows = [row.strip() for row in body.splitlines() if row.strip()]
    if not rows:
        return ""
    return rows[-1] if rows[0].startswith("Traceback (most recent") else rows[0]


def signature_of(headline: str) -> str:
    """
    A headline with what varies from one error to the next (IDs, times, numbers) taken out, so two lines of the same
    problem read the same: 'Timeout after 30.1 s' -> 'Timeout after <n> s'.
    """
    for varying, mark in _VARYING:
        headline = varying.sub(mark, headline)
    return _clip(headline, _SIGNATURE_MOST)
