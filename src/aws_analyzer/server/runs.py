"""
A Lambda function's runs as JSON, for its page's Logs tab (GET /api/lambda_functions/runs): what LambdaAnalyzer's
log_runs() reads (its log lines from `since`, grouped into a run per call, newest first, or the runs holding a search's
lines, each whole), with each run's status, run time, memory, cold start and what made it fail, and its lines as the
explorer window shows them (readable_line: a REPORT line summed up, JSON as its message), the lines a search matched
and the ones that report an error marked. A request ID searches the last day for that one run, as logs(request_id=)
does. Separate days (days=2026-11-09,2026-11-27) are read one UTC day at a time and their runs put together, newest
first. The analyzer is imported when a read is asked for, so importing the server loads no analyzer.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from .._kit.datasets import json_value

RUNS_SINCE = "1h"
RUN_SINCE = "24h"
LINES_READ = 3_000
FIELDS_SENT = 24
FIELD_CHARS = 400
MOST_DAYS = 14


class CantReadRuns(LookupError):
    """
    Runs that can't be read: no function named, or one that isn't there. The message says which, in words.
    """


def _field_text(value: Any) -> str:
    text = value if isinstance(value, str) else json.dumps(value, default=str, ensure_ascii=False)
    return text if len(text) <= FIELD_CHARS else f"{text[:FIELD_CHARS]}…"


def _fields_json(fields: dict[str, Any]) -> list[dict[str, str]]:
    """
    A JSON line's other fields as the panel draws them, {key, value} in the line's order, the first FIELDS_SENT,
    each value as text (a string as it is, anything else as compact JSON), cut at FIELD_CHARS.
    """
    pairs = list(fields.items())[:FIELDS_SENT]
    return [{"key": str(key), "value": _field_text(value)} for key, value in pairs]


def _failing_json(message: str) -> dict[str, Any] | None:
    from ..lambda_functions.analysis.errors import failing_frame

    frame = failing_frame(message)
    if frame is None:
        return None
    return {"path": frame.path, "line": frame.line, "function": frame.function}


def _invocation_json(report: Any) -> dict[str, Any]:
    if report is None:
        return {"duration_ms": None, "billed_ms": None, "memory_mb": None, "max_memory_mb": None, "init_ms": None}
    return {"duration_ms": report.duration, "billed_ms": report.billed, "memory_mb": report.memory,
            "max_memory_mb": report.max_memory, "init_ms": report.init}


def _line_json(event: Any) -> dict[str, Any]:
    """
    One line of a run: when, its text as a table shows it (readable_line), and as the run panel reads it: its level
    (line_level: 'error', 'warn', 'info', 'debug', 'platform', 'report' or ''), its body without what Lambda writes
    before it and its JSON fields (split_line), the REPORT line's numbers, and where its traceback says the function's
    own code failed.
    """
    from ..lambda_functions.analysis.errors import classify_error
    from ..lambda_functions.analysis.logs import line_level, parse_report, readable_line, split_line

    is_error = bool(classify_error(event.message))
    report = parse_report(event.message)
    parts = split_line(event.message)
    return {"time": json_value(event.time), "text": readable_line(event.message), "matched": event.matched,
            "error": is_error, "report": report is not None, "level": line_level(event.message),
            "body": parts.text, "fields": _fields_json(parts.fields),
            "numbers": _invocation_json(report) if report is not None else None,
            "failing": _failing_json(event.message) if is_error else None}


def run_json(run: Any) -> dict[str, Any]:
    """
    One run as the Logs tab lists and opens it: its key, request ID, stream, status, when, run time and memory (None
    until its REPORT line), cold start, what made it fail ({kind, summary}) and its lines.
    """
    from ..lambda_functions.helpers import stream_version

    error = run.error
    return {"key": run.key, "request_id": run.request_id, "stream": run.stream, "version": stream_version(run.stream),
            "status": run.status, "start": json_value(run.start), "end": json_value(run.end), "cold": run.cold,
            **_invocation_json(run.report), "error": {"kind": error[0], "summary": error[1]} if error else None,
            "lines": [_line_json(event) for event in run.events]}


def page_json(page: Any, *, search: str) -> dict[str, Any]:
    """
    A LogPage as the Logs tab reads it: the function, the window, the search, whether the read stopped before
    `since` (and how far back it reached), the newest line when the window had none, what couldn't be read, and the
    runs.
    """
    fn = page.function
    return {"function": fn.name, "region": fn.region, "log_group": page.log_group, "timeout_s": fn.timeout,
            "since": json_value(page.since), "until": json_value(page.until), "search": search,
            "pattern": page.pattern, "truncated": page.truncated, "covered_from": json_value(page.covered_from),
            "latest": json_value(page.latest), "errors": dict(page.errors),
            "runs": [run_json(run) for run in page.runs if run.request_id]}


@dataclass(frozen=True)
class RunsAsked:
    """
    What the Logs tab asks for, as the address's texts: the function, the window ('' for the server's own) and its end
    ('' for now), or separate UTC days ('2026-11-09,2026-11-27', which win over the window), a search, a request ID
    (which wins over the search) and a region ('' for the analyzer's).
    """

    name: str
    since: str = ""
    until: str = ""
    days: str = ""
    search: str = ""
    request_id: str = ""
    region: str = ""


def asked_days(text: str) -> list[date]:
    """
    The separate days a days= text names, oldest first, once each. Raises CantReadRuns for one that isn't a day, or
    for more than MOST_DAYS.
    """
    days: set[date] = set()
    for part in text.split(","):
        word = part.strip()
        if not word:
            continue
        try:
            days.add(date.fromisoformat(word))
        except ValueError as exc:
            raise CantReadRuns(f"{word!r} isn't a day: write days as 2026-11-09.") from exc
    if len(days) > MOST_DAYS:
        raise CantReadRuns(f"That's {len(days)} days: ask for at most {MOST_DAYS}, since each is a read of its own.")
    return sorted(days)


def _day_bounds(day: date) -> tuple[str, str]:
    return f"{day.isoformat()}T00:00:00Z", f"{(day + timedelta(days=1)).isoformat()}T00:00:00Z"


def _days_json(pages: list[Any], days: list[date], *, search: str) -> dict[str, Any]:
    """
    The pages read for separate days as one: the first day's start, the last one's end, every run newest first, and
    what couldn't be read on any of them.
    """
    joined = page_json(pages[-1], search=search)
    runs = [run for page in pages for run in page.runs if run.request_id]
    runs.sort(key=lambda run: run.start, reverse=True)
    errors: dict[str, str] = {}
    for page in pages:
        errors.update(page.errors)
    joined.update(since=json_value(pages[0].since), errors=errors, days=[day.isoformat() for day in days],
                  truncated=any(page.truncated for page in pages), covered_from=None,
                  latest=next((json_value(page.latest) for page in reversed(pages) if page.latest), None),
                  runs=[run_json(run) for run in runs])
    return joined


def read_runs(core: Any, asked: RunsAsked) -> dict[str, Any]:
    """
    A function's runs from `since` to `until` (the last hour; the last day for a request ID), or on separate UTC days,
    every one, or those a search or a request ID finds, as page_json. Raises CantReadRuns when no function is named,
    or the days can't be read.
    """
    name = asked.name.strip()
    if not name:
        raise CantReadRuns("Name the function whose runs to read: ?name=orders-etl")
    request_id = asked.request_id.strip()
    wanted = request_id or asked.search.strip()
    region = asked.region.strip() or None
    days = asked_days(asked.days)
    if days:
        pages = []
        for day in days:
            since, until = _day_bounds(day)
            pages.append(core.log_runs(name, since=since, until=until, search=wanted or None, limit=LINES_READ,
                                       region=region))
        return _days_json(pages, days, search=wanted)
    window = asked.since.strip() or (RUN_SINCE if request_id else RUNS_SINCE)
    page = core.log_runs(name, since=window, until=asked.until.strip() or None, search=wanted or None,
                         limit=LINES_READ, region=region)
    return page_json(page, search=wanted)
