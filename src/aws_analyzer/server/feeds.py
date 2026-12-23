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
from dataclasses import asdict, dataclass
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
LINES_SENT = 200
RUNS_SENT = 100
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


def _touched_runs(runs: list[Any], new: list[Any]) -> list[dict[str, Any]]:
    """
    The runs (newest first) holding a line read this time, at most RUNS_SENT, as the Logs tab's run_json: a run that
    began in an earlier read comes again whole, with its new lines, so the page replaces it by its key.
    """
    from .runs import run_json

    fresh = {_line_key(event) for event in new}
    touched = [run for run in runs if any(_line_key(event) in fresh for event in run.events)]
    return [run_json(run) for run in touched[:RUNS_SENT]]


def _moment_of(params: dict[str, str], name: str) -> datetime | None:
    """
    A moment a stream was asked for (the lines feed's `since`, an ISO time; None when it isn't given), checked when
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
    minutes), at most LINES_SENT of them sent, the runs they belong to, and its runs going now. Each read starts
    LINES_OVERLAP before the last one ended, since CloudWatch makes a line readable seconds after its time: the lines
    already held are left out, so a line that arrived late is sent once, not lost.
    """
    from ..lambda_functions.analysis.live import LIVE_WINDOW_MINUTES, LiveFunction, running_for

    since = _moment_of(params, "since")
    function = core.function(params["name"])
    followed = LiveFunction(function)
    read_until: dict[str, datetime] = {}

    def read() -> dict[str, Any]:
        end = _utcnow()
        until = read_until.get("end")
        first = since or end - timedelta(minutes=LIVE_WINDOW_MINUTES)
        start = first if until is None else until - LINES_OVERLAP
        limit = FIRST_LINES if until is None else NEW_LINES
        events = core._filter(function.log_group, function.region, start, end, None, limit)[0]
        held = {_line_key(event) for event in followed.events}
        new = [event for event in events if _line_key(event) not in held]
        followed.add(events, now=end)
        read_until["end"] = end
        running = [{"request_id": run.request_id, "started": json_value(run.start),
                    "seconds": round(running_for(run, end), 1)} for run in followed.running(end)]
        lines = [json_value(asdict(event)) for event in new[-LINES_SENT:]]
        return {"read_at": _stamp(), "function": function.name, "timeout": function.timeout, "lines": lines,
                "cut": max(0, len(new) - LINES_SENT), "running": running, "runs": _touched_runs(followed.runs, new)}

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
    The new lines of many log groups since the last read (the first time the last FIRST_FOLLOWED), newest first, at
    most LINES_SENT of them sent. The groups are picked once, when the stream starts; each read starts LINES_OVERLAP
    before the last one ended, and a line already sent isn't sent again.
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
    sent: dict[str, datetime] = {}
    ended: dict[str, datetime] = {}

    def read() -> dict[str, Any]:
        end = _utcnow()
        start = ended["at"] - LINES_OVERLAP if ended else end - FIRST_FOLLOWED
        reads = core.read_lines(groups, start, end, search=params.get("q", ""), errors_only=errors_only)
        lines = sorted((line for each in reads for line in each.lines), key=lambda line: line.time, reverse=True)
        pages = [page_line(line) for line in lines]
        new = [page for page in pages if page.id not in sent]
        for old in [key for key, moment in sent.items() if moment < start - LINES_OVERLAP]:
            del sent[old]
        sent.update((page.id, page.time) for page in new)
        ended["at"] = end
        return {"read_at": _stamp(), "groups": [group.label for group in groups],
                "lines": [json_value(asdict(page)) for page in new[:LINES_SENT]], "cut": max(0, len(new) - LINES_SENT),
                "failed": [each.group for each in reads if each.error]}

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
             _region_lines, ("groups", "kind", "q", "errors")),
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
