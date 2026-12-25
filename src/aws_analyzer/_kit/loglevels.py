"""
When a log line says that something worked. No log format has one word for it, so a line counts only by what can't be
read two ways: a SUCCESS level (loguru's, for one) or an HTTP 2xx status, never by what its message seems to say.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Any

LEVEL_FIELDS = ("level", "levelname", "severity", "log.level", "loglevel", "lvl")
STATUS_FIELDS = ("status", "statusCode", "status_code")

_SUCCESS = "SUCCESS"
_GOOD_STATUSES = range(200, 300)
_LEADING_SUCCESS_RE = re.compile(
    r"^\s*(?:\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?Z?\]?)?[\s|\[]*SUCCESS\b(?=[\]:|\s]|$)")


def is_good_status(status: Any) -> bool:
    """
    Whether an HTTP status, a number or its text, is a 2xx.
    """
    return str(status).isdecimal() and int(status) in _GOOD_STATUSES


def text_says_success(text: str) -> bool:
    """
    Whether a line of text is written at the level SUCCESS: '[SUCCESS] done', '2026-12-01 10:00:00.123 | SUCCESS  | ...'.
    """
    return bool(_LEADING_SUCCESS_RE.match(text))


def fields_say_success(fields: Mapping[str, Any]) -> bool:
    """
    Whether a JSON line's fields say it worked: the level SUCCESS, or an HTTP 2xx status.
    """
    is_success_level = any(str(fields.get(name)).upper() == _SUCCESS for name in LEVEL_FIELDS)
    return is_success_level or any(is_good_status(fields.get(name)) for name in STATUS_FIELDS)
