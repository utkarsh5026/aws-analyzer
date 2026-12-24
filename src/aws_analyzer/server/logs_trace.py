"""
One request followed through the region's log groups, as data for the web page's Follow a request tab (GET
/api/cloudwatch_logs/trace): the lines that name its ID, the ones that name the other IDs it goes by, and the whole of
each Lambda run among them (its code's own lines rarely name the request). The reads are CloudWatchLogsAnalyzer's and
what they say is the pure cloudwatch_logs/analysis/trace.py's.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.fmt import _utcnow
from ..cloudwatch_logs.analysis import (
    FoundLine, LinkedId, Verdict, found_lines, linked_ids, read_line, trace_of,
)
from ..cloudwatch_logs.helpers import LAMBDA_KIND, group_kind, short_name
from ..cloudwatch_logs.models import GroupRead, LogGroup, LogLine
from .logs_pages import PICKED_MOST, LogsPages, PageLine, page_line

AROUND_REQUEST = timedelta(minutes=15)
TRACE_LINES = 500
HOPS = 2
ID_LONGEST = 200
_SHORTEST_ID = 6


@dataclass
class TraceAsked:
    """
    The request to follow: its ID, when one of its lines was written (`at`, an ISO time: the minutes around it are
    read) or else the time to look in, and the log group that line is in ('' for none).
    """

    id: str
    at: str = ""
    since: str = "24h"
    until: str = ""
    group: str = ""


@dataclass
class PageStop:
    """
    A log group the request went through: from when to when it wrote about it, its lines and its errors.
    """

    group: str
    label: str
    kind_label: str
    first: datetime
    last: datetime
    lines: int
    errors: int


@dataclass
class PageSilence:
    """
    The longest time nothing was logged: from the line before it (its ID) to the one after.
    """

    start: datetime
    end: datetime
    after: str
    seconds: float


@dataclass
class PageLink:
    """
    Another ID the request goes by, the field that gave it and the log group whose line did.
    """

    id: str
    name: str
    label: str


@dataclass
class TracePage:
    """
    A request's story: the answer in a sentence, its lines oldest first (at most TRACE_LINES of `lines_there`), the log
    groups it went through in order, its longest silence, the IDs it was followed by, and how much was searched.
    """

    id: str
    region: str
    start: datetime
    end: datetime
    verdict: Verdict
    lines: list[PageLine]
    lines_there: int
    stops: list[PageStop]
    silence: PageSilence | None
    linked: list[PageLink]
    searched: int
    not_whole: list[str]
    seconds: float
    read_at: datetime


def _window(core: Any, asked: TraceAsked) -> tuple[datetime, datetime]:
    if not asked.at:
        return core.time_range(asked.since, asked.until or None)
    try:
        moment = datetime.fromisoformat(asked.at.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"at= is an ISO time like 2026-12-01T10:00:00Z; got {asked.at!r}") from exc
    return core.time_range(moment - AROUND_REQUEST, moment + AROUND_REQUEST)


def _groups(pages: LogsPages, core: Any, first: str) -> list[LogGroup]:
    """
    The log groups to look in: the busiest PICKED_MOST, the one a line came from before them.
    """
    busiest = pages.picked(core, "", [], most=PICKED_MOST)
    if not first:
        return busiest
    named = pages.picked(core, "", [first])
    return [*named, *(group for group in busiest if group.name != first)]


def _quoted(values: list[str]) -> str:
    return " OR ".join(f'"{value}"' for value in values)


def _follow(core: Any, groups: list[LogGroup], request: str, window: tuple[datetime, datetime]
            ) -> tuple[list[GroupRead], list[LinkedId]]:
    """
    The lines that name the request, then, for as many as HOPS times, the ones that name the IDs those lead to.
    """
    reads = core.read_lines(groups, *window, search=_quoted([request]))
    linked: list[LinkedId] = []
    for _ in range(HOPS):
        more = linked_ids(reversed(found_lines(reads)), [request, *(each.value for each in linked)])
        if not more:
            break
        linked += more
        reads += core.read_lines(groups, *window, search=_quoted([each.value for each in more]))
    return reads, linked


def _run_lines(core: Any, found: list[LogLine], ids: set[str]) -> list[LogLine]:
    """
    What a Lambda run wrote between its first and last lines found, from its own stream, which holds one run at a time.
    A line that names another request is left out, and a stream that can't be read adds nothing.
    """
    first, last = found[0], found[-1]
    try:
        between = core.stream_lines(first.group, first.stream, first.time, last.time)
    except (ClientError, BotoCoreError):
        return []
    return [line for line in between if read_line(line.message).request_id.lower() in ids | {""}]


def _whole_runs(core: Any, lines: list[LogLine], ids: set[str]) -> list[LogLine]:
    streams: dict[tuple[str, str], list[LogLine]] = {}
    for line in sorted(lines, key=lambda each: each.time):
        if group_kind(line.group).key == LAMBDA_KIND:
            streams.setdefault((line.group, line.stream), []).append(line)
    return [line for found in streams.values() if len(found) > 1 for line in _run_lines(core, found, ids)]


def _once(lines: list[LogLine]) -> list[FoundLine]:
    by_id = {line.id or (line.group, line.stream, line.time, line.message): line for line in lines}
    return [FoundLine(line, read_line(line.message)) for line in by_id.values()]


def trace_page(pages: LogsPages, core: Any, asked: TraceAsked) -> TracePage:
    """
    The Follow a request tab. ValueError for an ID too short to mean one request, or a time that can't be read.
    """
    began, request = time.monotonic(), asked.id.strip().strip('"')
    if not _SHORTEST_ID <= len(request) <= ID_LONGEST or '"' in request:
        raise ValueError(f"id= is a request's ID, {_SHORTEST_ID} to {ID_LONGEST} characters long; got {request!r}")
    window = _window(core, asked)
    groups = _groups(pages, core, asked.group)
    reads, linked = _follow(core, groups, request, window)
    named = [line for read in reads for line in read.lines]
    ids = {request.lower(), *(each.value.lower() for each in linked)}
    not_whole = sorted({short_name(read.group) for read in reads if read.cut_short or read.error})
    trace = trace_of(_once([*named, *_whole_runs(core, named, ids)]), is_partial=bool(not_whole))
    silence = trace.silence
    return TracePage(
        id=request, region=core.region, start=window[0], end=window[1], verdict=trace.verdict,
        lines=[page_line(each.line) for each in trace.lines[:TRACE_LINES]], lines_there=len(trace.lines),
        stops=[PageStop(stop.group, short_name(stop.group), group_kind(stop.group).label, stop.first, stop.last,
                        stop.lines, stop.errors) for stop in trace.stops],
        silence=PageSilence(silence.before.time, silence.after.time, page_line(silence.before).id,
                            silence.length.total_seconds()) if silence else None,
        linked=[PageLink(each.value, each.name, short_name(each.group)) for each in linked],
        searched=len(groups), not_whole=not_whole, seconds=time.monotonic() - began, read_at=_utcnow())
