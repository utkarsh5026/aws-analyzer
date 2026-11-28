"""
A Lambda function's runs as JSON, for its page's Logs tab (GET /api/lambda_functions/runs): what LambdaAnalyzer's
log_runs() reads (its log lines from `since`, grouped into a run per call, newest first, or the runs holding a search's
lines, each whole), with each run's status, run time, memory, cold start and what made it fail, and its lines as the
explorer window shows them (readable_line: a REPORT line summed up, JSON as its message), the lines a search matched
and the ones that report an error marked. A request ID searches the last day for that one run, as logs(request_id=)
does. The analyzer is imported when a read is asked for, so importing the server loads no analyzer.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .._kit.datasets import json_value

RUNS_SINCE = "1h"
RUN_SINCE = "24h"
LINES_READ = 3_000


class CantReadRuns(LookupError):
    """
    Runs that can't be read: no function named, or one that isn't there. The message says which, in words.
    """


def _line_json(event: Any) -> dict[str, Any]:
    from ..lambda_functions.analysis.errors import classify_error
    from ..lambda_functions.analysis.logs import parse_report, readable_line

    return {"time": json_value(event.time), "text": readable_line(event.message), "matched": event.matched,
            "error": bool(classify_error(event.message)), "report": parse_report(event.message) is not None}


def _invocation_json(report: Any) -> dict[str, Any]:
    if report is None:
        return {"duration_ms": None, "billed_ms": None, "memory_mb": None, "max_memory_mb": None, "init_ms": None}
    return {"duration_ms": report.duration, "billed_ms": report.billed, "memory_mb": report.memory,
            "max_memory_mb": report.max_memory, "init_ms": report.init}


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
    What the Logs tab asks for, as the address's texts: the function, the window ('' for the server's own), a search,
    a request ID (which wins over the search) and a region ('' for the analyzer's).
    """

    name: str
    since: str = ""
    search: str = ""
    request_id: str = ""
    region: str = ""


def read_runs(core: Any, asked: RunsAsked) -> dict[str, Any]:
    """
    A function's runs from `since` (the last hour; the last day for a request ID), every one, or those a search or a
    request ID finds, as page_json. Raises CantReadRuns when no function is named.
    """
    name = asked.name.strip()
    if not name:
        raise CantReadRuns("Name the function whose runs to read: ?name=orders-etl")
    request_id = asked.request_id.strip()
    wanted = request_id or asked.search.strip()
    window = asked.since.strip() or (RUN_SINCE if request_id else RUNS_SINCE)
    page = core.log_runs(name, since=window, search=wanted or None, limit=LINES_READ,
                         region=asked.region.strip() or None)
    return page_json(page, search=wanted)
