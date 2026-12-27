"""
A stand-in for the model behind the Logs tab's *Ask in words*: `log_search_reply(request)` is what a model would answer to a
request about a function's runs, worked out from the words it knows (an error's name, timeouts, slow, cold, the last N
days). A request it knows nothing of gets an empty search, which the page says it couldn't write.
"""

from __future__ import annotations

import json
import re

PROMPT_START = "You turn a request about an AWS Lambda function's logs into a search"
SLOW_SECONDS = 5
_ERROR_RE = re.compile(r"\b[A-Z]\w*(?:Error|Exception)\b")
_QUOTED_RE = re.compile(r'"([^"]+)"')
_TIME_RE = re.compile(r"\blast (\d+) (minute|hour|day|week)s?\b", re.IGNORECASE)
_SLOWER_RE = re.compile(r"\b(?:slower|longer|more) than (\d+) ?s", re.IGNORECASE)
_CONDITIONS = ((re.compile(r"\bcold\b", re.IGNORECASE), "cold"),
               (re.compile(r"\btimed?[ -]?outs?\b", re.IGNORECASE), "status = timeout"),
               (re.compile(r"\bfail(?:ed|ing|s)?\b", re.IGNORECASE), "failed"))


def _conditions(request: str) -> tuple[list[str], str]:
    """
    The conditions on the runs' fields a request names, and how "slow" was read.
    """
    found = [condition for pattern, condition in _CONDITIONS if pattern.search(request)]
    slower = _SLOWER_RE.search(request)
    if slower:
        return [*found, f"duration > {slower.group(1)}s"], ""
    if re.search(r"\bslow\b", request, re.IGNORECASE):
        return [*found, f"duration > {SLOW_SECONDS}s"], f"'Slow' is read as over {SLOW_SECONDS} seconds."
    return found, ""


def log_search_reply(request: str) -> str:
    """
    The JSON a model answers a request with.
    """
    phrases = [f'"{text}"' for text in _QUOTED_RE.findall(request)] or _ERROR_RE.findall(request)
    joiner = " OR " if re.search(r"\bor\b", request) else " AND "
    conditions, note = _conditions(request)
    time = _TIME_RE.search(request)
    return json.dumps({
        "words": joiner.join(dict.fromkeys(phrases)), "where": " and ".join(conditions),
        "since": f"{time.group(1)}{time.group(2)[0].lower()}" if time else "", "until": "",
        "sort": "-duration" if re.search(r"\bslowest\b", request, re.IGNORECASE) else "",
        "group": "error_type" if re.search(r"\bper error\b|\bby error\b", request, re.IGNORECASE) else "",
        "note": note, "is_question": bool(re.match(r"\s*why\b", request, re.IGNORECASE))})
