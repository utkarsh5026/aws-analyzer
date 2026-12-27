"""
A Lambda function's runs as JSON, for its page's Logs tab (GET /api/lambda_functions/runs): what LambdaAnalyzer's
log_runs() reads (its log lines from `since`, grouped into a run per call, newest first, or the runs holding a search's
lines, each whole), with each run's status, run time, memory, cold start and what made it fail, and its lines as the
explorer window shows them (readable_line: a REPORT line summed up, JSON as its message), the lines a search matched
and the ones that report an error marked. A request ID searches the last day for that one run, as logs(request_id=)
does. Separate days (days=2026-11-09,2026-11-27) are read one UTC day at a time and their runs put together, newest
first. A search that compares the runs' fields (duration > 15s and cold, search_box_query) is a query, not words: the
window is read whole and the runs kept are those it matches, as runs(where=) does; sort= orders them by any field and
group_by= sums them up per value of one, each group naming its runs. where= is such a query beside words: the runs
holding the words that also match it. lines= is how many log lines the read may go through; one that stopped short says
what it left out and the limit that would do (run_limits.py). The fields the runs have, Lambda's and the ones
the function logs, come with every read, for the tab's list of them. The analyzer is imported when a read is asked
for, so importing the server loads no analyzer.
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from datetime import date, timedelta
from typing import Any

from .._kit.datasets import json_value

from .run_limits import LINES_PER_HIT, LINES_PER_RUN, RUNS_SENT_MOST, asked_limit, logs_kept, more_json

RUNS_SINCE = "1h"
RUN_SINCE = "24h"
FIELDS_SENT = 24
FIELD_CHARS = 400
MOST_DAYS = 14
FIELDS_LISTED = 80
WARM = "warm"
SHOWN_ALREADY = frozenset({"status", "started", "duration", "memory", "cold", "summary", "request_id", "text", "failed",
                           "error_type", "error"})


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
    (shown_level: 'error', 'warn', 'ok', 'info', 'debug', 'platform', 'report' or ''), its body without what Lambda writes
    before it and its JSON fields (split_line), the REPORT line's numbers, and where its traceback says the function's
    own code failed.
    """
    from ..lambda_functions.analysis.errors import classify_error
    from ..lambda_functions.analysis.logs import parse_report, readable_line, shown_level, split_line

    is_error = bool(classify_error(event.message))
    report = parse_report(event.message)
    parts = split_line(event.message)
    return {"time": json_value(event.time), "text": readable_line(event.message), "matched": event.matched,
            "error": is_error, "report": report is not None, "level": shown_level(event.message),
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
    ('' for now), or separate UTC days ('2026-11-09,2026-11-27', which win over the window), a search (words, or a
    query of the runs' fields), a request ID (which wins over the search), a region ('' for the analyzer's), the
    field to sort by ('-duration', longest first), the one to group by ('error_type'), a query beside the search's
    words (`where`), and how many log lines to go through (`lines`, '' for the usual).
    """

    name: str
    since: str = ""
    until: str = ""
    days: str = ""
    search: str = ""
    request_id: str = ""
    region: str = ""
    sort: str = ""
    group_by: str = ""
    where: str = ""
    lines: str = ""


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


def _joined_page(pages: list[Any], days: list[date], *, search: str) -> dict[str, Any]:
    """
    The pages read for separate days as one page's JSON, without its runs: the first day's start, the last one's end,
    and what couldn't be read on any of them.
    """
    joined = page_json(pages[-1], search=search)
    errors: dict[str, str] = {}
    for page in pages:
        errors.update(page.errors)
    joined.update(since=json_value(pages[0].since), errors=errors, days=[day.isoformat() for day in days],
                  truncated=any(page.truncated for page in pages), covered_from=None,
                  latest=next((json_value(page.latest) for page in reversed(pages) if page.latest), None))
    return joined


def _table_of(pages: list[Any]) -> Any:
    """
    The runs every page read as one RunTable, newest first.
    """
    from ..lambda_functions.analysis.runs import run_table

    tables = [run_table(page) for page in pages]
    rows = [row for table in tables for row in table.rows]
    rows.sort(key=lambda row: row.run.start, reverse=True)
    first = tables[0]
    first.rows = rows
    first.read = len(rows)
    return first


def fields_json(table: Any) -> list[dict[str, Any]]:
    """
    The fields the runs have, as the tab lists them: Lambda's first, then the ones the function logs, the most common
    first, each with how many runs have it, what it is, its kind ('ms', 'mb', 'pct', 'bool', 'time', '') and whether
    the function logged it; at most FIELDS_LISTED.
    """
    from ..lambda_functions.analysis.query import FIELD_KINDS
    from ..lambda_functions.analysis.runs import BUILTIN_FIELDS

    listed = table.fields()[:FIELDS_LISTED]
    return [{"name": info.name, "runs": info.runs, "about": info.about, "kind": FIELD_KINDS.get(info.name, ""),
             "logged": info.name not in BUILTIN_FIELDS} for info in listed]


def _query_json(asked_text: str, table: Any, kept: Any, problem: str) -> dict[str, Any] | None:
    """
    What the search did as a query: its text, how many runs it kept of how many read, what's wrong with it, and the
    fields it names that no run has with the one most likely meant. None when the search is words.
    """
    if kept is None and not problem:
        return None
    unknown = table.unknown_fields(asked_text) if kept is not None and table.rows else []
    return {"text": asked_text, "kept": 0 if kept is None else len(kept.rows), "read": len(table.rows),
            "problem": problem, "unknown": [{"field": name, "meant": meant} for name, meant in unknown]}


def _shown_fields(table: Any, query: Any, sort: list[tuple[str, bool]], group_by: str) -> list[str]:
    """
    The fields a run's line shows besides its own numbers: those the query compares (short names spelled out), the
    sort orders by and the grouping sums up by, once each, only ones the runs have, without the ones the line has
    already.
    """
    compared = table.resolve(query).fields if query is not None else []
    named = [table.spelled(name) for name in [*compared, *(name for name, _ in sort), group_by] if name]
    known = set(table.field_names())
    return [name for name in dict.fromkeys(named) if name in known and name not in SHOWN_ALREADY]


def _plain_value(by: str, value: Any) -> str:
    """
    A group's value when the reports leave it blank: a warm start, or the value as written.
    """
    return WARM if by == "cold" else str(value)


def group_json(group: Any, by: str) -> dict[str, Any]:
    """
    One group of runs: its value in words, how many runs, failed and cold, the median and longest run time, and the
    keys of its runs, which the tab lists under it.
    """
    from ..lambda_functions.analysis.runs import format_value

    value = "(none)" if group.value is None else format_value(by, group.value) or _plain_value(by, group.value)
    return {"value": value, "runs": group.runs, "failed": group.failed, "cold": group.cold,
            "median_ms": group.median, "slowest_ms": group.slowest, "keys": [row.run.key for row in group.rows]}


def _run_with_values(row: Any, shown: list[str]) -> dict[str, Any]:
    from ..lambda_functions.analysis.runs import format_value

    data = run_json(row.run)
    data["values"] = {name: format_value(name, row.values.get(name)) for name in shown}
    return data


def _read_pages(core: Any, asked: RunsAsked, *, wanted: str, limit: int) -> tuple[list[Any], list[date]]:
    """
    The LogPages the ask needs: one per separate day, else one for its window (the last hour; the last day for a
    request ID). `wanted` is what CloudWatch searches for: the request ID or the search's words, '' for a query.
    `limit` is the lines each goes through, and a search's reach grows with it.
    """
    from ..lambda_functions import SearchReach

    options = {"search": wanted or None, "limit": limit, "region": asked.region.strip() or None,
               "reach": SearchReach(hits=max(1, limit // LINES_PER_HIT), runs=max(1, limit // LINES_PER_RUN))}
    days = asked_days(asked.days)
    if days:
        pages = []
        for day in days:
            since, until = _day_bounds(day)
            pages.append(core.log_runs(asked.name.strip(), since=since, until=until, **options))
        return pages, days
    window = asked.since.strip() or (RUN_SINCE if asked.request_id.strip() else RUNS_SINCE)
    page = core.log_runs(asked.name.strip(), since=window, until=asked.until.strip() or None, **options)
    return [page], []


@dataclass(frozen=True)
class _Search:
    """
    What a search box's text and the query beside it come to: the words CloudWatch looks for, the query the runs are
    then asked (its text, None when there's none), and what's wrong with one that can't be read.
    """

    words: str
    query: Any = None
    text: str = ""
    problem: str = ""


def _read_search(asked: RunsAsked) -> _Search:
    """
    A request ID wins over the search. A search that's a query itself is joined to `where`.
    """
    from ..lambda_functions.analysis.query import QueryError, parse_query, search_box_query

    where = asked.where.strip()
    if asked.request_id.strip():
        return _Search(asked.request_id.strip())
    search = asked.search.strip()
    query, problem = search_box_query(search)
    is_words = query is None and not problem
    if not where or problem:
        return _Search(search if is_words else "", query, search, problem)
    text = where if is_words else f"({search}) and ({where})"
    words = search if is_words else ""
    try:
        return _Search(words, parse_query(text), text)
    except QueryError as exc:
        return _Search(words, None, text, str(exc))


def _limits_json(core: Any, pages: list[Any], *, limit: int, is_narrowed: bool) -> dict[str, Any]:
    """
    What the read left out: what its limit cut (`more`), and the days the log group no longer has (`kept`).
    """
    kept = logs_kept(core, pages[-1], pages[0].since, pages[-1].until)
    return {"more": more_json(pages, limit=limit, is_narrowed=is_narrowed), "kept": asdict(kept) if kept else None}


def read_runs(core: Any, asked: RunsAsked) -> dict[str, Any]:
    """
    A function's runs from `since` to `until` (the last hour; the last day for a request ID), or on separate UTC days,
    every one, or those a search, a query of their fields, both, or a request ID finds, sorted and grouped as asked, as
    page_json with the query's outcome, the fields the runs have, the fields each line shows, the groups and what the
    read's limit left out. At most RUNS_SENT_MOST runs are sent, `matched` saying how many there are. Raises
    CantReadRuns when no function is named, the days can't be read, or the sort or grouping names nothing.
    """
    from ..lambda_functions.analysis.query import QueryError
    from ..lambda_functions.analysis.runs import parse_sort

    if not asked.name.strip():
        raise CantReadRuns("Name the function whose runs to read: ?name=orders-etl")
    limit = asked_limit(asked.lines)
    search = _read_search(asked)
    query, problem = search.query, search.problem
    pages, days = _read_pages(core, asked, wanted=search.words, limit=limit)
    table = _table_of(pages)
    try:
        kept = table.where(query) if query is not None else None
    except QueryError as exc:
        kept, problem = None, str(exc)
    sort, group_by = asked.sort.strip(), asked.group_by.strip()
    shown_table = (kept or table).sorted_by(sort or None)
    shown = _shown_fields(table, query, parse_sort(sort or None), group_by)
    answer = _joined_page(pages, days, search=search.words) if days else page_json(pages[0], search=search.words)
    rows = [row for row in shown_table.rows if row.run.request_id]
    is_narrowed = bool(search.words) or kept is not None
    answer.update(runs=[_run_with_values(row, shown) for row in rows[:RUNS_SENT_MOST]], matched=len(rows),
                  query=_query_json(search.text, table, kept, problem), fields=fields_json(table), shown=shown,
                  sort=sort, group_by=group_by,
                  groups=[group_json(group, group_by) for group in shown_table.group(group_by)] if group_by else [],
                  **_limits_json(core, pages, limit=limit, is_narrowed=is_narrowed))
    return answer
