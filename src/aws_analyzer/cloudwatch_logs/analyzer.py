"""
CloudWatchLogsAnalyzer: the reads behind the logs pages. It lists the region's log groups, asks CloudWatch what each
was sent, and reads the newest lines of many groups at once. Every call only reads; none is Logs Insights, which charges
for what it scans.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.days import day_end
from .._kit.errors import _error_name
from .._kit.fmt import _utcnow, parse_time

from .analysis import LineQuery, lines_per_second, parse_line_query, read_line
from .analysis.lines import ERROR
from .models import DayLogs, GroupList, GroupRead, LogGroup, LogLine
from .prices import CLOUDWATCH_LOGS_PRICES

GROUPS_MOST = 2_000
MEASURED_MOST = 500
ACTIVITY_DAYS = 7
LONGEST_DAYS = 90
LINES_PER_GROUP = 500
AROUND_LINES = 25
READ_SECONDS = 25.0
ERROR_SECONDS = 15.0
STREAM_LINES = 1_000

_METRICS = ("IncomingLogEvents", "IncomingBytes")
_QUERIES_PER_CALL = 500
_REQUESTS_IN_ALL = 240
_FEWEST_REQUESTS, _MOST_REQUESTS = 12, 60
_SLICE_PAGES = 5
_SHORTEST_SLICE = 60_000
_FIRST_SLICE = 15 * 60_000
_GROWTH, _SHRINK = 8, 16

PERMISSIONS = {"groups": "logs:DescribeLogGroups", "activity": "cloudwatch:GetMetricData",
               "lines": "logs:FilterLogEvents", "around": "logs:GetLogEvents"}


def _to_ms(moment: datetime) -> int:
    return int(moment.timestamp() * 1000)


def _from_ms(milliseconds: int) -> datetime:
    return datetime.fromtimestamp(milliseconds / 1000, tz=timezone.utc)


def _midnight(moment: datetime) -> datetime:
    return moment.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)


def _group_from(raw: dict[str, Any]) -> LogGroup:
    created = raw.get("creationTime")
    return LogGroup(name=raw["logGroupName"], arn=raw.get("arn", ""), stored_bytes=raw.get("storedBytes") or 0,
                    retention_days=raw.get("retentionInDays"), created=_from_ms(created) if created else None,
                    log_class=raw.get("logGroupClass") or "STANDARD")


@dataclass
class _Search:
    """
    What a read looks for: the window in ms, the words, whether only errors count, the lines wanted from each group,
    the requests each may make and the moment (time.monotonic) reading stops.
    """

    low: int
    high: int
    query: LineQuery
    errors_only: bool
    limit: int
    requests: int
    deadline: float

    def wants(self, message: str) -> bool:
        return self.query.matches(message) and (not self.errors_only or read_line(message).level == ERROR)


@dataclass
class _Slice:
    lines: list[LogLine]
    is_whole: bool


class CloudWatchLogsAnalyzer(_BaseAnalyzer):
    """
    Reads CloudWatch Logs in one region: log groups (groups), what each was sent (add_activity), the newest matching
    lines of many groups (read_lines) and the lines beside one (lines_around). Returns dataclasses, never prints.
    """

    _LIST_PRICES = CLOUDWATCH_LOGS_PRICES

    def __init__(self, session: Any = None, *, region: str | None = None, profile: str | None = None,  # noqa: PLR0913
                 client: Any = None, clients: dict[str, Any] | None = None, prices: dict[str, float] | None = None):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients = dict(clients or {})
        self._lock = threading.Lock()
        self.max_workers = 4
        self.metrics_read = 0
        self.client = client or self._clients.get("logs") or self.session.client("logs", config=self._config)

    def _cloudwatch(self) -> Any:
        return self._cached_client("cloudwatch", lambda: self.session.client("cloudwatch", config=self._config))

    def groups(self) -> GroupList:
        """
        The region's log groups by name, up to GROUPS_MOST.
        """
        found: list[LogGroup] = []
        for page in self.client.get_paginator("describe_log_groups").paginate():
            found += [_group_from(raw) for raw in page.get("logGroups", [])]
            if len(found) >= GROUPS_MOST:
                return GroupList(found[:GROUPS_MOST], cut_short=bool(page.get("nextToken")))
        return GroupList(found)

    def add_activity(self, listing: GroupList, *, days: int = ACTIVITY_DAYS, until: date | None = None) -> None:
        """
        Fills in what each group was sent on each of the last `days` UTC days, today so far included, or of those
        up to the day `until`, for the MEASURED_MOST that keep the most (two CloudWatch metrics each). A refusal is noted in listing.errors.
        """
        measured = sorted(listing.groups, key=lambda group: -group.stored_bytes)[:MEASURED_MOST]
        end = day_end(until, _utcnow())
        start = end - timedelta(days=days)
        queries = [self._activity_query(f"m{index * len(_METRICS) + place}", group.name, metric)
                   for index, group in enumerate(measured) for place, metric in enumerate(_METRICS)]
        batches = [queries[at:at + _QUERIES_PER_CALL] for at in range(0, len(queries), _QUERIES_PER_CALL)]
        try:
            answers = self._map(lambda batch: self._metric_values(batch, start, end), batches)
        except (ClientError, BotoCoreError) as exc:
            listing.errors["activity"] = _error_name(exc)
            return
        self.metrics_read += len(queries)
        values = {name: points for answer in answers for name, points in answer.items()}
        for index, group in enumerate(measured):
            lines, sent = (values.get(f"m{index * len(_METRICS) + place}", {}) for place in range(len(_METRICS)))
            moments = [start + timedelta(days=day) for day in range(days)]
            group.daily = [DayLogs(day, lines.get(day, 0.0), sent.get(day, 0.0)) for day in moments]

    @staticmethod
    def _activity_query(query_id: str, group: str, metric: str) -> dict[str, Any]:
        named = {"Namespace": "AWS/Logs", "MetricName": metric, "Dimensions": [{"Name": "LogGroupName", "Value": group}]}
        return {"Id": query_id, "MetricStat": {"Metric": named, "Period": 86_400, "Stat": "Sum"}}

    def _metric_values(self, queries: list[dict[str, Any]], start: datetime, end: datetime
                       ) -> dict[str, dict[datetime, float]]:
        values: dict[str, dict[datetime, float]] = {}
        pages = self._cloudwatch().get_paginator("get_metric_data").paginate(
            MetricDataQueries=queries, StartTime=start, EndTime=end)
        for page in pages:
            for result in page.get("MetricDataResults", []):
                points = values.setdefault(result["Id"], {})
                for moment, value in zip(result.get("Timestamps", []), result.get("Values", [])):
                    day = _midnight(moment)
                    points[day] = points.get(day, 0.0) + value
        return values

    @staticmethod
    def time_range(since: Any = "1h", until: Any = None) -> tuple[datetime, datetime]:
        """
        (start, end) from since= / until=: '1h', '24h', '7d', '2026-12-01' or a datetime.
        """
        now = _utcnow()
        start, end = parse_time(since, now=now), parse_time(until, now=now) if until else now
        if start is None or end is None or start >= end:
            raise ValueError(f"since= ({since!r}) must be before until=; try since='24h'")
        return start, end

    def read_lines(self, groups: list[LogGroup], start: datetime, end: datetime, *, search: str = "",  # noqa: PLR0913
                   errors_only: bool = False, limit: int = LINES_PER_GROUP, every_error: bool = False
                   ) -> list[GroupRead]:
        """
        The newest `limit` lines of each group from start to end that match `search` (and, with errors_only, report an
        error), several groups at once. Each group is read back from the end, so a busy one never crowds out a quiet
        one, and says how far back it got; reading stops after READ_SECONDS. With every_error, a group that had more
        lines than that has the rest of the window's errors read too (GroupRead.older_errors).
        """
        share = _REQUESTS_IN_ALL // max(len(groups), 1)
        wanted = _Search(_to_ms(start), _to_ms(end), parse_line_query(search), errors_only, limit,
                         min(max(share, _FEWEST_REQUESTS), _MOST_REQUESTS), time.monotonic() + READ_SECONDS)
        reads = self._map(lambda group: self._read_group(group, wanted), groups)
        if every_error and not errors_only:
            cut = [(group, read) for group, read in zip(groups, reads) if read.cut_short]
            errors = replace(wanted, errors_only=True, deadline=time.monotonic() + ERROR_SECONDS)
            self._map(lambda each: self._read_older_errors(*each, errors), cut)
        return reads

    def _read_older_errors(self, group: LogGroup, read: GroupRead, wanted: _Search) -> None:
        """
        Fills in the errors a group wrote before the lines read from it. Its pace says nothing about how often it
        fails, so the whole time is asked for at once.
        """
        high = _to_ms(read.covered_from) - 1 if read.covered_from else wanted.high
        older = self._read_group(replace(group, daily=[]), replace(wanted, high=high))
        held = {line.id for line in read.lines if line.id}
        read.older_errors = [line for line in older.lines if line.id not in held]
        read.has_every_error = not (older.cut_short or older.error)
        read.requests += older.requests

    def stream_lines(self, group: str, stream: str, start: datetime, end: datetime) -> list[LogLine]:
        """
        The lines one stream was sent from start to end, both included, oldest first, up to STREAM_LINES.
        """
        answer = self.client.filter_log_events(  # read-only: FilterLogEvents only reads log events
            logGroupName=group, logStreamNames=[stream], startTime=_to_ms(start), endTime=_to_ms(end),
            limit=STREAM_LINES)
        return [_line_from(group, {"logStreamName": stream, **event}) for event in answer.get("events", [])]

    def _read_group(self, group: LogGroup, wanted: _Search) -> GroupRead:
        read = GroupRead(group.name)
        try:
            self._read_back(group, wanted, read)
        except (ClientError, BotoCoreError) as exc:
            read.error = _error_name(exc)
            read.cut_short = False
        read.lines.sort(key=lambda line: (line.time, line.id))
        if len(read.lines) > wanted.limit:
            read.lines = read.lines[-wanted.limit:]
            read.covered_from, read.cut_short = read.lines[0].time, True
        return read

    def _read_back(self, group: LogGroup, wanted: _Search, read: GroupRead) -> None:
        """
        Reads a group from the window's end in slices: the first as long as its pace says holds the lines wanted, each
        next one longer. CloudWatch hands a slice's oldest lines first, so one with too many pages is dropped and read
        again shorter: what's kept has no holes.
        """
        end, width = wanted.high, _first_width(group, wanted)
        while end >= wanted.low:
            if len(read.lines) >= wanted.limit or not self._may_read(read, wanted):
                read.cut_short = True
                return
            begin = max(end - width + 1, wanted.low)
            part = self._read_slice(group.name, (begin, end), wanted, read)
            is_shortest = end - begin < _SHORTEST_SLICE
            if not part.is_whole and not is_shortest:
                width = max((end - begin + 1) // _SHRINK, _SHORTEST_SLICE)
                continue
            read.lines += part.lines
            if not part.is_whole:
                read.cut_short = True
                return
            read.covered_from = _from_ms(begin)
            end, width = begin - 1, width * _GROWTH

    @staticmethod
    def _may_read(read: GroupRead, wanted: _Search) -> bool:
        return read.requests < wanted.requests and time.monotonic() < wanted.deadline

    def _read_slice(self, group: str, window: tuple[int, int], wanted: _Search, read: GroupRead) -> _Slice:
        params: dict[str, Any] = {"logGroupName": group, "startTime": window[0], "endTime": window[1]}
        pattern = wanted.query.pattern(errors_only=wanted.errors_only)
        if pattern:
            params["filterPattern"] = pattern
        lines: list[LogLine] = []
        for _ in range(_SLICE_PAGES):
            answer = self.client.filter_log_events(**params)  # read-only: FilterLogEvents only reads log events
            read.requests += 1
            lines += [_line_from(group, event) for event in answer.get("events", [])
                      if wanted.wants(event.get("message", ""))]
            if not answer.get("nextToken"):
                return _Slice(lines, True)
            if not self._may_read(read, wanted):
                break
            params["nextToken"] = answer["nextToken"]
        return _Slice(lines, False)

    def lines_around(self, group: str, stream: str, moment: datetime, *, each: int = AROUND_LINES) -> list[LogLine]:
        """
        Up to `each` lines written to the same stream before a moment and as many from it on, oldest first.
        """
        at = _to_ms(moment)
        named = {"logGroupName": group, "logStreamName": stream, "limit": each}
        before = self.client.get_log_events(**named, endTime=at, startFromHead=False).get("events", [])
        after = self.client.get_log_events(**named, startTime=at, startFromHead=True).get("events", [])
        earlier = [event for event in before if event["timestamp"] < at]
        return [_line_from(group, {**event, "logStreamName": stream}) for event in (*earlier, *after)]


def _line_from(group: str, event: dict[str, Any]) -> LogLine:
    return LogLine(_from_ms(event["timestamp"]), group, event.get("logStreamName", ""), event.get("message", ""),
                   event.get("eventId", ""))


def _first_width(group: LogGroup, wanted: _Search) -> int:
    """
    How long the first slice read back is, in ms: at the group's pace, what holds the lines wanted (all of the window
    for a quiet group), else a quarter of an hour.
    """
    pace = lines_per_second(group)
    whole = wanted.high - wanted.low + 1
    if pace is None:
        return min(_FIRST_SLICE, whole)
    if not pace:
        return whole
    return min(max(int(wanted.limit / pace * 1000), _SHORTEST_SLICE), whole)
