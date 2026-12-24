"""
What each live stream reads (live.py runs them): a Feed names the service, how often it reads, the parameters it
takes, and makes a reader, a function that reads once and returns what's new as JSON, keeping what it needs between
reads (where the last log read ended, the queue's looks so far). Readers run on worker threads and call the
service's analyzer, the same reads the explorer windows' live tabs make:

    lambda_functions/activity  CloudWatch's last minutes for every function in the region (GetMetricData), the
                               ones that ran first, every ACTIVITY_SECONDS
    lambda_functions/lines     one function's new log lines (FilterLogEvents) from where the last read ended (the
                               first read from `since` when it's given, an ISO time), the runs those lines belong to
                               (whole, as the Logs tab lists them, so the page merges them by key), and the runs going
                               now (a START line without a REPORT line), every LINES_SECONDS; the Invoke tab's job
                               reads it too, from the moment its call was sent
    messaging/queue            one SQS queue's counts (GetQueueAttributes; never ReceiveMessage) and which way its
                               backlog is going, every QUEUE_SECONDS
    cloudwatch_logs/lines      the new lines of many log groups (FilterLogEvents) that match a search: the ones named, else
                               the FOLLOWED_GROUPS busiest of a kind, every FOLLOW_SECONDS
    stepfunctions/execution    one execution as it runs: its steps so far (GetExecutionHistory, only the new events)
                               and the log lines of the Lambda run behind each try, every EXECUTION_SECONDS
                               (sfn_live.py)
    sagemaker_env/machine      this machine's CPU, memory, disks, GPUs and processes (local files only, and the Jupyter
                               server's sessions), from the machine watch the page shares, every MACHINE_SECONDS
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from .._kit.datasets import json_value
from .._kit.fmt import _utcnow

ACTIVITY_SECONDS = 60.0
LINES_SECONDS = 5.0
QUEUE_SECONDS = 5.0
EXECUTION_SECONDS = 2.0
MACHINE_SECONDS = 5.0
FOLLOW_SECONDS = 10.0
FOLLOWED_GROUPS = 10
FIRST_FOLLOWED = timedelta(minutes=5)
FUNCTIONS_KEPT = 300.0
FIRST_LINES = 1_000
NEW_LINES = 2_000
LINES_OVERLAP = timedelta(seconds=30)
LATE_OVERLAP = timedelta(minutes=5)
LATE_EVERY = timedelta(minutes=1)
LINES_SENT = 500
RUNS_SENT = 300
QUEUE_LOOKS_KEPT = 120

Reader = Callable[[], dict[str, Any] | None]
"""
Reads once: what's new as JSON, or None when there's nothing worth sending.
"""


class FeedProblem(LookupError):
    """
    A live stream that can't start: a parameter it needs is missing, or what it names isn't there. The message says
    which, in words for the page.
    """


@dataclass(frozen=True)
class Feed:
    """
    A live stream's kind: its service and name, how often it reads (seconds), the parameters it takes (the first ones
    up to `needed` must be given), what it shows, and make(core, params), which returns its reader.
    """

    service: str
    name: str
    every: float
    about: str
    make: Callable[[Any, dict[str, str]], Reader]
    params: tuple[str, ...] = ()
    needed: int = 0


@dataclass
class _LogReads:
    """
    Where each read of a followed log starts, and what was sent already. The first read starts at `first`; a later one
    LINES_OVERLAP before the last one ended, since CloudWatch makes a line readable seconds after its time, and once
    every LATE_EVERY it goes LATE_OVERLAP back, for a line that took minutes. `is_resumed` is whether the page asked
    for the lines from `first` on, so one missing from the first read counts as skipped.
    """

    first: datetime
    is_resumed: bool = False
    ended: datetime | None = None
    looked_back: datetime | None = None
    sent: dict[Any, datetime] = field(default_factory=dict)

    def start(self, end: datetime) -> datetime:
        if self.ended is None:
            return self.first
        overlap = LATE_OVERLAP if self._is_late_due(end) else LINES_OVERLAP
        return max(self.first, self.ended - overlap)

    def _is_late_due(self, end: datetime) -> bool:
        return self.looked_back is None or end - self.looked_back >= LATE_EVERY

    def skipped(self, covered_from: datetime | None) -> bool:
        """
        Whether a read that only got back to `covered_from` (None when it got all of it) left out lines written since
        the last read.
        """
        wanted_from = self.ended or (self.first if self.is_resumed else None)
        return covered_from is not None and wanted_from is not None and covered_from > wanted_from

    def finish(self, end: datetime, lines: dict[Any, datetime]) -> set[Any]:
        """
        Notes a read that ended at `end` and the lines it got (key -> time): the keys of the ones not sent before.
        """
        if self.ended is None or self._is_late_due(end):
            self.looked_back = end
        new = set(lines) - set(self.sent)
        oldest = end - 2 * LATE_OVERLAP
        self.sent = {key: moment for key, moment in {**self.sent, **lines}.items() if moment >= oldest}
        self.ended = end
        return new


def _stamp() -> str:
    return json_value(_utcnow())


def _lambda_activity(core: Any, params: dict[str, str]) -> Reader:
    """
    Every function's last LIVE_WINDOW_MINUTES minutes, a value a minute, the ones that ran first: the function list is
    read again every FUNCTIONS_KEPT seconds.
    """
    from ..lambda_functions.analysis.live import LIVE_WINDOW_MINUTES

    listed: dict[str, Any] = {"functions": [], "at": None}

    def functions() -> list[Any]:
        is_stale = listed["at"] is None or time.monotonic() - listed["at"] > FUNCTIONS_KEPT
        if is_stale:
            listed["functions"], listed["at"] = core.list_functions(core.region), time.monotonic()
        return listed["functions"]

    def read() -> dict[str, Any]:
        listing = functions()
        found, metrics_read, errors = core.activity(listing)
        rows = [_activity_row(fn, found.get(fn.arn)) for fn in listing]
        ran = sorted((row for row in rows if row["total_calls"]), key=lambda row: (-row["total_calls"], row["name"]))
        return {"read_at": _stamp(), "minutes": LIVE_WINDOW_MINUTES, "functions": ran,
                "quiet": len(rows) - len(ran), "metrics_read": metrics_read, "errors": errors}

    return read


def _activity_row(fn: Any, activity: Any) -> dict[str, Any]:
    if activity is None:
        return {"name": fn.name, "arn": fn.arn, "region": fn.region, "total_calls": 0}
    return {"name": fn.name, "arn": fn.arn, "region": fn.region, "runtime": fn.runtime, "timeout": fn.timeout,
            "calls": activity.calls, "errors": activity.errors, "concurrency": activity.concurrency,
            "total_calls": activity.total_calls, "total_errors": activity.total_errors,
            "minutes_since_called": activity.minutes_since_called}


def _line_key(event: Any) -> tuple:
    return event.stream, event.time, event.message


def _touched_runs(runs: list[Any], fresh: set[tuple]) -> list[Any]:
    """
    The runs (newest first) holding a line not sent before: a run that began in an earlier read comes again whole, with
    its new lines, so the page replaces it by its key.
    """
    return [run for run in runs if any(_line_key(event) in fresh for event in run.events)]


def _moment_of(params: dict[str, str], name: str) -> datetime | None:
    """
    A moment a stream was asked for (a lines feed's `since`, an ISO time; None when it isn't given), checked when
    the stream starts: FeedProblem when it isn't a time.
    """
    given = params.get(name, "")
    if not given:
        return None
    try:
        moment = datetime.fromisoformat(given.replace("Z", "+00:00"))
    except ValueError as exc:
        raise FeedProblem(f"{name}={given!r} isn't a time: give it as 2026-12-05T14:02:11Z.") from exc
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _lambda_lines(core: Any, params: dict[str, str]) -> Reader:
    """
    One function's new log lines since the last read (from `since` the first time, else its last LIVE_WINDOW_MINUTES
    minutes), at most LINES_SENT of them sent, the runs they belong to, at most RUNS_SENT (`runs_cut` more weren't
    sent), and its runs going now. `skipped` is whether more lines came than a read takes. _LogReads says where each
    read starts, so a line that arrived late is sent once, not lost.
    """
    from ..lambda_functions.analysis.live import LIVE_WINDOW_MINUTES, LiveFunction, running_for
    from ..lambda_functions.analysis.logs import split_runs
    from .runs import run_json

    since = _moment_of(params, "since")
    function = core.function(params["name"])
    followed = LiveFunction(function)
    reads = _LogReads(since or _utcnow() - timedelta(minutes=LIVE_WINDOW_MINUTES), is_resumed=since is not None)

    def read() -> dict[str, Any]:
        end = _utcnow()
        is_first = reads.ended is None
        limit = FIRST_LINES if is_first and since is None else NEW_LINES
        events, _, covered_from = core._filter(function.log_group, function.region, reads.start(end), end, None, limit)
        skipped = reads.skipped(covered_from)
        fresh = reads.finish(end, {_line_key(event): event.time for event in events})
        followed.add(events, now=end)

        new = [event for event in events if _line_key(event) in fresh]
        runs = [run for run in split_runs(events) if run.request_id] if is_first else followed.runs
        touched = _touched_runs(runs, fresh)
        running = [{"request_id": run.request_id, "started": json_value(run.start),
                    "seconds": round(running_for(run, end), 1)} for run in followed.running(end)]
        lines = [json_value(asdict(event)) for event in new[-LINES_SENT:]]
        return {"read_at": json_value(end), "function": function.name, "timeout": function.timeout, "lines": lines,
                "cut": max(0, len(new) - LINES_SENT), "running": running,
                "runs": [run_json(run) for run in touched[:RUNS_SENT]], "runs_cut": max(0, len(touched) - RUNS_SENT),
                "skipped": skipped}

    return read


def _queue(core: Any, params: dict[str, str]) -> Reader:
    """
    One queue's counts now and which way its backlog is going over the last QUEUE_LOOKS_KEPT looks.
    """
    from ..messaging.analysis.trend import backlog_trend
    from ..messaging.models import QueueSample

    named = params["name"]
    url = named if named.startswith("https://") else core.client.get_queue_url(QueueName=named)["QueueUrl"]
    looks: list[QueueSample] = []

    def read() -> dict[str, Any]:
        queue = core.read_queue(url)
        looks.append(QueueSample(_utcnow(), queue.visible, queue.in_flight, queue.delayed))
        del looks[:-QUEUE_LOOKS_KEPT]
        return {"read_at": _stamp(), "queue": queue.name, "visible": queue.visible, "in_flight": queue.in_flight,
                "delayed": queue.delayed, "trend": asdict(backlog_trend(looks)), "looks": len(looks)}

    return read


def _region_lines(core: Any, params: dict[str, str]) -> Reader:
    """
    The new lines of many log groups since the last read (the first time from `since`, else the last FIRST_FOLLOWED),
    newest first, at most LINES_SENT of them sent. `skipped` is whether a group wrote more than a read takes. The
    groups are picked once, when the stream starts; _LogReads says where each read starts, and a line already sent
    isn't sent again.
    """
    from .logs_pages import LogsPages, page_line
    from .logs_routes import group_names

    names = group_names(params.get("groups", ""))
    if len(names) > FOLLOWED_GROUPS:
        raise FeedProblem(f"Live follows at most {FOLLOWED_GROUPS} log groups at a time; {len(names)} are picked.")
    try:
        groups = LogsPages(lambda: core).picked(core, params.get("kind", ""), names, most=FOLLOWED_GROUPS)
    except ValueError as exc:
        raise FeedProblem(str(exc)) from exc
    errors_only = params.get("errors") == "true"
    since = _moment_of(params, "since")
    reads = _LogReads(since or _utcnow() - FIRST_FOLLOWED, is_resumed=since is not None)

    def read() -> dict[str, Any]:
        end = _utcnow()
        found = core.read_lines(groups, reads.start(end), end, search=params.get("q", ""), errors_only=errors_only)
        skipped = any(reads.skipped(each.covered_from or end) for each in found if each.cut_short)
        lines = sorted((line for each in found for line in each.lines), key=lambda line: line.time, reverse=True)
        pages = [page_line(line) for line in lines]
        fresh = reads.finish(end, {page.id: page.time for page in pages})
        new = [page for page in pages if page.id in fresh]
        return {"read_at": json_value(end), "groups": [group.label for group in groups],
                "lines": [json_value(asdict(page)) for page in new[:LINES_SENT]], "cut": max(0, len(new) - LINES_SENT),
                "failed": [each.group for each in found if each.error], "skipped": skipped}

    return read


def _execution(core: Any, params: dict[str, str]) -> Reader:
    """
    One Step Functions execution, `ref` of the state machine `machine`; `started` (an ISO time) finds an Express one.
    """
    from .sfn_live import execution_reader

    return execution_reader(core, params["ref"], machine=params["machine"], started=_moment_of(params, "started"))


def _machine(core: Any, params: dict[str, str]) -> Reader:
    """
    This machine now, from the machine watch the page shares (machine_watch.py): the newest reading whole (CPU,
    memory, GPUs, disks, the biggest processes with their share of a vCPU and the notebook each kernel runs) and its
    point on the chart.
    """
    from .machine_watch import watch_for

    watch = watch_for(core)

    def read() -> dict[str, Any]:
        now = watch.now()
        history = watch.history()
        point = json_value(asdict(history[-1])) if history else None
        return {"read_at": _stamp(), "now": json_value(asdict(now)), "point": point}

    return read


FEEDS = {
    (feed.service, feed.name): feed
    for feed in (
        Feed("lambda_functions", "activity", ACTIVITY_SECONDS, "every function's calls, errors and runs at once, a "
             "value a minute", _lambda_activity),
        Feed("lambda_functions", "lines", LINES_SECONDS, "one function's new log lines, their runs and the runs "
             "going now",
             _lambda_lines, ("name", "since"), 1),
        Feed("messaging", "queue", QUEUE_SECONDS, "one SQS queue's messages and which way its backlog is going",
             _queue, ("name",), 1),
        Feed("cloudwatch_logs", "lines", FOLLOW_SECONDS, "the new lines of many log groups that match a search",
             _region_lines, ("groups", "kind", "q", "errors", "since")),
        Feed("stepfunctions", "execution", EXECUTION_SECONDS, "one execution's steps and the log lines of the Lambda "
             "functions it calls, as it runs", _execution, ("machine", "ref", "started"), 2),
        Feed("sagemaker_env", "machine", MACHINE_SECONDS, "this machine's CPU, memory, disks, GPUs and processes", _machine),
    )
}


def feed_params(feed: Feed, given: dict[str, str]) -> dict[str, str]:
    """
    The parameters a stream was asked for, checked against its feed's: FeedProblem names one it doesn't take or one it
    needs that's missing.
    """
    unknown = set(given) - set(feed.params)
    if unknown:
        raise FeedProblem(f"The {feed.name} stream takes no {', '.join(sorted(unknown))}.")
    missing = [name for name in feed.params[:feed.needed] if not given.get(name, "").strip()]
    if missing:
        raise FeedProblem(f"The {feed.name} stream needs {' and '.join(missing)}.")
    return {name: given[name].strip() for name in feed.params if given.get(name, "").strip()}
