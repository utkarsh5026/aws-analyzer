"""
One run told as a story, from its log lines and the function's code and settings: what happened in a sentence, where
its time went (the silences between its log lines), what most likely called it, the calls its code makes with how far
it got, and what happens to its event next. Lambda doesn't record which caller made a run, or which AWS calls it made,
so each of those says how it was worked out. Pure: run_reads.py reads what it needs.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from ..._kit.fmt import _duration, _plural
from ..helpers import human_ms
from ..models import CodeFrame, ErrorGroup, FileChange, Function, FunctionDetail, Trigger
from .causes import CauseAdvice, Verdict, cause_advice
from .codemap.model import AwsCall, CodeMap, EventField
from .errors import code_frames, failing_frame, group_errors
from .fates import queue_name
from .logs import LogRun, line_level, split_line
from .run_path import MAYBE, RAN, STOPPED, RunPath, WriteCall
from .runs import logged_event

FAILED_STATES = ("failed", "timeout")

NEAR_TIMEOUT = 0.5

MOST_TIME_PARTS = 6

MOST_STOPS = 7

_LEAST_PART = 0.03

_CLIP = 90

_MS = 1000

_HUNK_RE = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")

_KEY_ERROR_RE = re.compile(r"KeyError: (.+)$")

_OPERATION_RE = re.compile(r"\((?P<code>\w+)\) when calling the (?P<operation>\w+) operation")

_DENIED = ("AccessDenied", "Unauthorized", "Forbidden")

_CHANGES_THINGS = ("writes", "sends", "runs")

_WAITS_FOR_ANSWER = frozenset({"API Gateway", "Function URL", "Load balancer"})

_EVENT_SOURCES = {"aws:sqs": "SQS queue", "aws:s3": "S3 bucket", "aws:sns": "SNS topic",
                  "aws:kinesis": "Kinesis stream", "aws:dynamodb": "DynamoDB stream"}

_RECORD_FIELDS = {"body": "SQS queue", "messageId": "SQS queue", "s3": "S3 bucket", "Sns": "SNS topic",
                  "kinesis": "Kinesis stream", "dynamodb": "DynamoDB stream"}

_WEB_FIELDS = frozenset({"requestContext", "httpMethod", "rawPath", "queryStringParameters", "pathParameters"})

_BUS_FIELDS = frozenset({"detail", "detail-type"})


@dataclass
class TimePart:
    """
    A stretch of a run between two of its log lines: from and to when (seconds from its start), the line it follows,
    and whether the function wrote nothing in it (what it was doing has to be read from the code).
    """

    start: float
    end: float
    after: str

    @property
    def seconds(self) -> float:
        return self.end - self.start


@dataclass
class Caller:
    """
    What most likely called the run: the trigger, and how that was worked out ('its event says so', 'its code reads
    Records[].body, which SQS sends', 'it's the only trigger'). Without a trigger, `basis` says why it isn't known.
    """

    trigger: Trigger | None
    basis: str


@dataclass
class Stop:
    """
    A place the run's code goes: what it is ('S3 GetObject', 'warehouse.insert'), the call as written, its file and
    line, how far the run got there ('ran', 'maybe', 'stopped', 'not reached') and whether it changes something.
    """

    name: str
    code: str
    file: str
    line: int
    state: str
    changes: bool = False


@dataclass
class RunStory:
    """
    One run: its verdict, what the error means and the steps to take, where its time went, what called it, the places
    its code goes with how far it got, what happens to its event next, and what it may have left behind.
    """

    verdict: Verdict
    advice: CauseAdvice | None
    time_parts: list[TimePart]
    caller: Caller
    stops: list[Stop]
    next_step: str
    left_behind: str


def run_error_text(run: LogRun) -> str:
    """
    The failing line of a run with everything it logged after it, so a traceback logged a line at a time reads whole;
    '' for a run with no error line.
    """
    if not run.failures:
        return ""
    serious = [event for event, kind, _ in run.failures if kind != "Logged error"]
    first = (serious or [run.failures[0][0]])[0]
    place = next(index for index, event in enumerate(run.events) if event is first)
    rest = [event.message.strip() for event in run.events[place:] if line_level(event.message) not in
            ("platform", "report")]
    return "\n".join(rest)


def run_frames(run: LogRun) -> list[CodeFrame]:
    """
    The lines of the function's own code the run's error names, where it failed first.
    """
    return [frame for frame in code_frames(run_error_text(run)) if not frame.library]


def failing_spot(run: LogRun, cmap: CodeMap | None) -> CodeFrame | None:
    """
    Where a failed run stopped in its own code: the line its error names, else the one AWS call its code makes of the
    operation the error is about ('when calling the PutItem operation'); None when neither says.
    """
    if run.status not in FAILED_STATES:
        return None
    frames = run_frames(run)
    if frames:
        return frames[0]
    named = _OPERATION_RE.search(run_error_text(run))
    if named is None or cmap is None:
        return None
    calls = {(call.file, call.line): call for call in cmap.aws if call.operation == named.group("operation")}
    if len(calls) != 1:
        return None
    call = next(iter(calls.values()))
    return CodeFrame(call.file, call.line, call.function.rpartition(".")[2])


def _seconds_in(run: LogRun, moment: datetime) -> float:
    return max(0.0, (moment - run_start(run)).total_seconds())


def run_start(run: LogRun) -> datetime:
    """
    When the run itself began: its START line, past a cold start's start-up lines.
    """
    started = next((event for event in run.events if event.message.lstrip().startswith("START ")
                    or '"platform.start"' in event.message), None)
    return started.time if started is not None else run.start


def _clipped(text: str) -> str:
    first = text.strip().splitlines()[0] if text.strip() else ""
    return first if len(first) <= _CLIP else f"{first[:_CLIP - 1]}…"


def time_parts(run: LogRun) -> list[TimePart]:
    """
    A run's time split at the lines its function logged, in order: short stretches join the one before, and past
    MOST_TIME_PARTS the shortest do too. Empty for a run that hasn't ended or took no time.
    """
    total = (run.duration or 0) / _MS
    if not total:
        return []
    marks = [(0.0, "")]
    for event in run.events:
        if line_level(event.message) not in ("platform", "report"):
            marks.append((min(_seconds_in(run, event.time), total), _clipped(split_line(event.message).text)))
    ends = [at for at, _ in marks[1:]] + [total]
    parts = [TimePart(at, end, text) for (at, text), end in zip(marks, ends)]
    return _joined(parts, total)


def _joined(parts: list[TimePart], total: float) -> list[TimePart]:
    kept = list(parts)
    while len(kept) > 1:
        shortest = min(range(len(kept)), key=lambda index: kept[index].seconds)
        if kept[shortest].seconds >= _LEAST_PART * total and len(kept) <= MOST_TIME_PARTS:
            break
        part = kept.pop(shortest)
        if shortest == 0:
            kept[0] = replace(kept[0], start=part.start)
        else:
            kept[shortest - 1] = replace(kept[shortest - 1], end=part.end)
    return kept


def _kinds_in_event(event: dict[str, Any]) -> str:
    records = event.get("Records")
    first = records[0] if isinstance(records, list) and records and isinstance(records[0], dict) else {}
    source = str(first.get("eventSource") or first.get("EventSource") or "")
    if source in _EVENT_SOURCES:
        return _EVENT_SOURCES[source]
    if "requestContext" in event:
        return "web"
    return "EventBridge rule" if "detail-type" in event else ""


def _kind_read(fields: Iterable[EventField]) -> tuple[str, str]:
    """
    (the kind of caller whose events have the fields the code reads, the field that says so); ('', '') when none does.
    """
    for each in fields:
        path = each.path
        if len(path) > 2 and path[0] == "Records" and path[2] in _RECORD_FIELDS:
            return _RECORD_FIELDS[path[2]], f"Records[].{path[2]}"
        if path and path[0] in _WEB_FIELDS:
            return "web", path[0]
        if path and path[0] in _BUS_FIELDS:
            return "EventBridge rule", path[0]
    return "", ""


def _of_kind(triggers: list[Trigger], kind: str) -> list[Trigger]:
    if kind == "web":
        return [trigger for trigger in triggers if trigger.kind in _WAITS_FOR_ANSWER]
    return [trigger for trigger in triggers if trigger.kind == kind]


def likely_caller(triggers: list[Trigger], fields: Iterable[EventField], run: LogRun) -> Caller:
    """
    What most likely called a run: by the event when it logged it, else by the fields its code reads (each caller's
    events have their own), else its only trigger. Lambda doesn't record it, and anyone can also invoke it directly.
    """
    if not triggers:
        return Caller(None, "Nothing calls it on its own: it was called directly.")
    logged = logged_event(run)
    kind = _kinds_in_event(logged.event) if logged is not None else ""
    named = _of_kind(triggers, kind) if kind else []
    if len(named) == 1:
        return Caller(named[0], "The event it logged says so.")
    kind, field_read = _kind_read(fields)
    named = _of_kind(triggers, kind) if kind else []
    if len(named) == 1:
        return Caller(named[0], f"Most likely: its code reads {field_read}, which only this caller sends.")
    if len(triggers) == 1:
        return Caller(triggers[0], "Most likely: it's its only trigger.")
    names = " or ".join(f"{trigger.kind} {trigger.source}".strip() for trigger in triggers[:3])
    return Caller(None, f"Lambda doesn't record which caller made a run: {names}, or a direct call.")


def _state_at(paths: dict[str, list[RunPath]], file: str, line: int) -> str | None:
    """
    How far the run got on a line of the functions it's known to have been in; None for a line in none of them.
    """
    for path in paths.get(file, []):
        if path.start <= line <= path.end:
            return path.states.get(line, MAYBE)
    return None


def _aws_stop(call: AwsCall, paths: dict[str, list[RunPath]]) -> Stop:
    return Stop(call.label, call.code, call.file, call.line, _state_at(paths, call.file, call.line) or MAYBE,
                call.access in _CHANGES_THINGS)


def _write_stop(write: WriteCall, file: str, paths: dict[str, list[RunPath]]) -> Stop:
    return Stop(write.code.split("(")[0], write.code, file, write.line,
                _state_at(paths, file, write.line) or MAYBE, True)


def code_stops(cmap: CodeMap | None, paths: dict[str, list[RunPath]], stopped_at: CodeFrame | None) -> list[Stop]:
    """
    The places a run's code goes, in the code's order: the AWS calls its map found on the way from the handler, the
    other calls that look like writes in the functions the run was in, and the line it stopped on when that's none of
    them; past MOST_STOPS, the ones furthest before the stop are left out.
    """
    stops = [_aws_stop(call, paths) for call in (cmap.aws if cmap is not None else []) if not call.startup]
    taken = {(stop.file, stop.line) for stop in stops}
    writes = [_write_stop(write, file, paths) for file, every in paths.items() for path in every
              for write in path.writes if (file, write.line) not in taken]
    if stopped_at is not None and (stopped_at.path, stopped_at.line) not in taken | {(s.file, s.line) for s in writes}:
        name = f"{stopped_at.function}()" if stopped_at.function else "Its own code"
        writes.append(Stop(name, "", stopped_at.path, stopped_at.line, STOPPED))
    for write in sorted(writes, key=lambda stop: stop.line):
        after = next((index for index, stop in enumerate(stops)
                      if stop.file == write.file and stop.line > write.line), len(stops))
        stops.insert(after, write)
    if len(stops) <= MOST_STOPS:
        return stops
    last = next((index for index, stop in enumerate(stops) if stop.state == STOPPED), MOST_STOPS - 1)
    first = max(0, min(last - MOST_STOPS + 2, len(stops) - MOST_STOPS))
    return stops[first:first + MOST_STOPS]


def _tries(count: int) -> str:
    return "1 try" if count == 1 else f"{count:,} tries"


def _queue_next(trigger: Trigger, detail: FunctionDetail) -> str:
    queue = detail.queues.get(trigger.arn or "")
    back = f"The message went back to {trigger.source}, to be tried again"
    if queue is None or queue.error:
        return f"{back}."
    kept = f"until it's {_duration(queue.retention)} old, and is then deleted: the queue has no dead-letter queue"
    if not queue.dead_letter_arn:
        return f"{back} {kept}."
    return (f"{back}. After {_tries(queue.max_receives or 1)} in all it moves to "
            f"{queue_name(queue.dead_letter_arn)}.")


def _async_next(detail: FunctionDetail) -> str:
    config = detail.async_config
    if config is None:
        return "Lambda tries the event again itself, then gives up on it."
    tries = "It isn't tried again" if not config.retries else (
        f"Lambda tries it up to {_plural(config.retries, 'more time')}")
    place = config.on_failure or detail.function.dead_letter
    if place:
        return f"{tries}; an event that still fails goes to {queue_name(place)}."
    return f"{tries}; an event that still fails is dropped: nothing keeps it."


def what_happens_next(run: LogRun, caller: Caller, detail: FunctionDetail | None) -> str:
    """
    What becomes of a failed run's event, by how its caller treats a failure; '' for a run that didn't fail, or when
    the caller isn't known.
    """
    trigger = caller.trigger
    if run.status not in FAILED_STATES or trigger is None or detail is None:
        return ""
    if trigger.kind == "SQS queue":
        return _queue_next(trigger, detail)
    if trigger.asynchronous:
        return _async_next(detail)
    if trigger.kind in _WAITS_FOR_ANSWER:
        return "The caller got the error. Lambda doesn't try it again or keep the event."
    if trigger.kind.endswith("stream"):
        return "The batch is tried again and holds up its shard until it works, expires or reaches the retry limit."
    return ""


def _left_behind(run: LogRun, stops: list[Stop]) -> str:
    """
    A warning about what a failed run may have done before it stopped, which a retry would do again.
    """
    if run.status not in FAILED_STATES:
        return ""
    done = [stop for stop in stops if stop.changes and stop.state == RAN]
    if not done:
        return ""
    names = " and ".join(f"{stop.name} (line {stop.line})" for stop in done[:3])
    return (f"{names} came before the line that failed, so what it wrote may still be there, and a retry may write it "
            "again. Make the write safe to repeat, or check the input before it.")


def added_lines(change: FileChange | None) -> set[int]:
    """
    The line numbers a new version of a file has that the old one hadn't, from its unified diff.
    """
    added: set[int] = set()
    number = 0
    for line in change.lines if change is not None else []:
        hunk = _HUNK_RE.match(line)
        if hunk is not None:
            number = int(hunk.group(1))
            continue
        if line.startswith("+"):
            added.add(number)
        if not line.startswith(("-", "\\")):
            number += 1
    return added


def _failed_headline(run: LogRun, fn: Function) -> str:
    kind, summary = run.error or ("", "")
    if run.status == "timeout":
        return f"Lambda cut it off at its {fn.timeout} s limit"
    if kind == "Out of memory":
        return f"It ran out of memory, all {fn.memory:,} MB of it"
    missing = _KEY_ERROR_RE.match(summary.splitlines()[0]) if summary else None
    if missing is not None:
        return f"It needed {missing.group(1)}, and the data it was given didn't have it"
    call = _OPERATION_RE.search(run_error_text(run))
    if call is not None and call.group("code").startswith(_DENIED):
        return f"Its role isn't allowed to call {call.group('operation')}"
    return f"It stopped on {_clipped(summary)}" if summary else "It failed without saying why"


def _failed_detail(run: LogRun, new_since: str, spot: CodeFrame | None) -> str:
    said = []
    event = run.failures[0][0] if run.failures else None
    frame = failing_frame(run_error_text(run)) or spot
    if frame is not None and event is not None:
        when = human_ms(_seconds_in(run, event.time) * _MS)
        said.append(f"Line {frame.line} of {frame.path} failed {when} in.")
    if new_since:
        said.append(f"That line is new: version {new_since} doesn't have it.")
    if run.status == "timeout":
        last = [_clipped(split_line(each.message).text) for each in run.events
                if line_level(each.message) not in ("platform", "report", "error")]
        said.append(f"The last thing it logged was: {last[-1]}" if last else "It logged nothing before that.")
    return " ".join(said)


def run_verdict(run: LogRun, fn: Function, parts: list[TimePart], *, new_since: str = "",
                spot: CodeFrame | None = None) -> Verdict:
    """
    What happened to a run in a sentence, the facts behind it, and its tone. `new_since` is the published version that
    didn't have the failing line yet, and `spot` where it stopped in the code, when they're known.
    """
    if run.status in FAILED_STATES:
        return Verdict(_failed_headline(run, fn), _failed_detail(run, new_since, spot), "bad")
    if run.status == "logged":
        return Verdict("It finished, but logged an error on the way", _clipped((run.error or ("", ""))[1]), "warn")
    if run.status == "running" or not run.duration:
        return Verdict("It hasn't finished, as far as its log says",
                       "Its REPORT line isn't there yet: read it again in a moment.", "")
    ran = human_ms(run.duration)
    longest = max(parts, key=lambda part: part.seconds, default=None)
    silence = ""
    if longest is not None and len(parts) > 1:
        after = f"after it logged “{longest.after}”" if longest.after else "before its first line"
        silence = f"Its longest stretch without a log line was {human_ms(longest.seconds * _MS)}, {after}."
    share = run.duration / (fn.timeout * _MS) if fn.timeout else 0
    if share >= NEAR_TIMEOUT:
        return Verdict(f"It worked, but took {ran} of the {fn.timeout} s it's allowed", silence, "warn")
    return Verdict(f"It worked, in {ran}", silence, "ok")


def _advice(run: LogRun, fn: Function) -> CauseAdvice | None:
    failing: list[ErrorGroup] = group_errors([event for event, _, _ in run.failures])
    if not failing or run.error is None:
        return None
    group = next((each for each in failing if each.kind == run.error[0]), failing[0])
    group.example = run_error_text(run)
    return cause_advice(group, fn)


@dataclass
class StoryFacts:
    """
    What a run's story is told from besides its lines: the function, how it's wired, its code map, the functions the run
    was in by file, and the version that didn't have the failing line yet.
    """

    function: Function
    detail: FunctionDetail | None = None
    cmap: CodeMap | None = None
    paths: dict[str, list[RunPath]] = field(default_factory=dict)
    new_since: str = ""


def run_story(run: LogRun, facts: StoryFacts) -> RunStory:
    """
    One run as a story: see RunStory.
    """
    parts = time_parts(run)
    fields = facts.cmap.event if facts.cmap is not None else []
    caller = likely_caller(facts.detail.triggers if facts.detail is not None else [], fields, run)
    if facts.detail is None or "policy" in facts.detail.errors or "triggers" in facts.detail.errors:
        caller = caller if caller.trigger is not None else Caller(None, "What calls it couldn't be read.")
    spot = failing_spot(run, facts.cmap)
    stops = code_stops(facts.cmap, facts.paths, spot)
    verdict = run_verdict(run, facts.function, parts, new_since=facts.new_since, spot=spot)
    return RunStory(verdict, _advice(run, facts.function), parts, caller, stops,
                    what_happens_next(run, caller, facts.detail), _left_behind(run, stops))
