"""
What a call that invoke() made comes down to, worked out without AWS: its verdict in one sentence, the checks it
passed, the AWS CLI command that makes the same call, and the events a test can start from (the ones its own runs
logged, ones shaped like what calls it, and the usual samples).
"""

from __future__ import annotations

import copy
import json
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from ..helpers import human_ms
from ..models import Function, Trigger
from .causes import Verdict
from .invoke import EVENT_SAMPLES, Invoked, memory_tight, time_tight
from .logs import LogRun
from .runs import logged_event

_FRAME_RE = re.compile(r'File "([^"]+)", line (\d+), in (\S+)')
_OWN_CODE = "/var/task/"
_MESSAGE_MOST = 90
_INLINE_PAYLOAD_MOST = 300
_PERCENT = 100
_SHORT_ID = 8
_FINISHED = ("ok", "failed", "timeout")

_SAMPLE_OF_TRIGGER = {
    "SQS queue": "SQS message",
    "S3 bucket": "S3 upload",
    "SNS topic": "SNS notification",
    "EventBridge rule": "EventBridge event",
    "API Gateway": "API Gateway (HTTP API)",
    "Function URL": "API Gateway (HTTP API)",
}


def _short_id(request_id: str) -> str:
    return request_id.split("-")[0][:_SHORT_ID] if request_id else ""


def failing_place(failure: dict[str, Any]) -> str:
    """
    Where a failed call's answer says it failed: the last frame in its own code ('line 22 of etl.py, in handler'),
    else the last frame; '' when its stack trace names none.
    """
    frames: list[tuple[str, str, str]] = []
    for entry in failure.get("stackTrace") or []:
        frames += _FRAME_RE.findall(str(entry))
    if not frames:
        return ""
    own = [frame for frame in frames if frame[0].startswith(_OWN_CODE)]
    path, line, where = (own or frames)[-1]
    return f"line {line} of {path.rsplit('/', 1)[-1]}, in {where}"


def _one_line(text: str) -> str:
    flat = " ".join(text.split())
    return flat if len(flat) <= _MESSAGE_MOST else f"{flat[:_MESSAGE_MOST - 1]}…"


def _how_it_ran(invoked: Invoked) -> list[str]:
    """
    The run's numbers in words, for the verdict's second line: its run time, a cold start, its request ID.
    """
    report = invoked.report
    said: list[str] = []
    if report is not None:
        start = f" after a {human_ms(report.init)} cold start" if report.init is not None else ", warm"
        said.append(f"ran {human_ms(report.duration)}{start}")
    elif invoked.seconds is not None:
        said.append(f"{invoked.seconds:.2f} s round trip")
    if invoked.request_id:
        said.append(f"request {_short_id(invoked.request_id)}")
    return said


def _answer_words(answer: Any) -> str:
    """
    What a call that worked returned, in a few words: an HTTP-style status, a JSON object's keys, a list's length.
    """
    if answer is None:
        return "returned nothing"
    if isinstance(answer, dict):
        status = answer.get("statusCode")
        if isinstance(status, int):
            return f"returned {status}"
        return f"returned an object of {len(answer):,} {'key' if len(answer) == 1 else 'keys'}"
    if isinstance(answer, list):
        return f"returned a list of {len(answer):,}"
    return "returned a value"


def _failed_verdict(invoked: Invoked) -> Verdict:
    fn = invoked.function
    failure = invoked.failure or {}
    kind = str(failure.get("errorType") or invoked.function_error or "an error")
    message = str(failure.get("errorMessage") or "").strip()
    report = invoked.report
    timed_out = (report is not None and report.status == "timeout") or "timed out" in message.lower()
    if timed_out:
        headline = f"Timed out: it was still running when its {fn.timeout} s timeout ran out"
    else:
        headline = f"Failed with {kind}: {_one_line(message)}" if message else f"Failed with {kind}"
    place = failing_place(failure)
    detail = " · ".join(filter(None, [place[:1].upper() + place[1:] if place else "", *_how_it_ran(invoked)]))
    return Verdict(headline, detail, "bad")


def _worked_verdict(invoked: Invoked) -> Verdict:
    fn, report = invoked.function, invoked.report
    took = f" in {human_ms(report.duration)}" if report is not None else ""
    headline = f"Worked: {_answer_words(invoked.answer)}{took}"
    tone = "ok"
    if report is not None and memory_tight(report):
        headline = f"Worked, but used {report.max_memory:,} of its {report.memory:,} MB of memory"
        tone = "warn"
    elif report is not None and time_tight(fn, report):
        headline = f"Worked, but took {human_ms(report.duration)} of its {fn.timeout} s timeout"
        tone = "warn"
    return Verdict(headline, " · ".join(_how_it_ran(invoked)), tone)


def invoke_verdict(invoked: Invoked) -> Verdict:
    """
    How the call went, in one sentence and its numbers: a dry run's permission check, a failure (its error and the
    line of its code it failed on), a timeout, or what it returned, warned about when it came close to its memory or
    timeout.
    """
    if invoked.dry_run:
        return Verdict(f"You may invoke {invoked.function.name}",
                       "A dry run: Lambda checked your permission and ran nothing.", "ok")
    if not invoked.ok:
        return _failed_verdict(invoked)
    return _worked_verdict(invoked)


def invoke_passing(invoked: Invoked) -> list[str]:
    """
    The checks the call passed, only for what was read: no error, memory and time well within their limits, a warm
    start, the whole log read.
    """
    if invoked.dry_run:
        return []
    fn, report = invoked.function, invoked.report
    passed = ["No error"] if invoked.ok else []
    if report is not None and report.memory and not memory_tight(report):
        passed.append(f"Memory: {round(report.max_memory / report.memory * _PERCENT)}% used")
    finished = report is not None and report.status != "timeout" and invoked.ok
    if finished and fn.timeout and not time_tight(fn, report):
        share = report.duration / (fn.timeout * 1000) * _PERCENT
        passed.append(f"Time: {share:.1f}% of the timeout" if share < 1 else f"Time: {round(share)}% of the timeout")
    if report is not None and report.init is None:
        passed.append("Warm start")
    if invoked.whole_log and invoked.events:
        passed.append("Whole log read")
    return passed


def invoke_command(fn: Function, payload: bytes, *, qualifier: str | None = None) -> str:
    """
    The AWS CLI command that makes the same call, its answer saved to answer.json: the event inline when it's short
    and has no single quote, else read from event.json.
    """
    text = payload.decode("utf-8", errors="replace")
    try:
        compact = json.dumps(json.loads(text), separators=(",", ":"), ensure_ascii=False)
    except ValueError:
        compact = text
    is_inline = len(compact) <= _INLINE_PAYLOAD_MOST and "'" not in compact
    sent = f"'{compact}'" if is_inline else "file://event.json"
    parts = [f"aws lambda invoke --function-name {fn.name}"]
    if qualifier:
        parts.append(f"--qualifier {qualifier}")
    if fn.region:
        parts.append(f"--region {fn.region}")
    parts.append(f"--cli-binary-format raw-in-base64-out --payload {sent} --log-type Tail answer.json")
    return " ".join(parts)


@dataclass
class StartingEvent:
    """
    An event a test can start from: its label and a few words on where it came from, the event as indented JSON, its
    kind ('failed' or 'worked': logged by one of its runs, 'trigger': shaped like what calls it, 'sample') and, for a
    logged one, when its run started and its request ID.
    """

    label: str
    note: str
    event: str
    kind: str
    at: datetime | None = None
    request_id: str = ""


def _indented(event: Any) -> str:
    return json.dumps(event, indent=2, default=str, ensure_ascii=False)


def _logged_events(runs: list[LogRun]) -> list[StartingEvent]:
    """
    The event of the newest run that failed and of the newest that worked, when they logged it (Lambda itself never
    logs the event, so a function that doesn't log it gives none).
    """
    found: dict[str, StartingEvent] = {}
    for run in sorted(runs, key=lambda each: each.start, reverse=True):
        kind = "worked" if run.status == "ok" else "failed"
        is_finished = run.status in _FINISHED
        logged = logged_event(run) if kind not in found and is_finished else None
        if logged is None:
            continue
        error = run.error[0] if run.error else run.status
        label, note = ("Last good run", "its event") if kind == "worked" else ("Last failed run", error)
        found[kind] = StartingEvent(label, note, _indented(logged.event), kind, run.start, run.request_id)
    return [found[kind] for kind in ("failed", "worked") if kind in found]


def _filled_sample(trigger: Trigger, sample: dict[str, Any]) -> dict[str, Any]:
    """
    A sample event with the trigger's own names and ARNs in place of the sample's.
    """
    event = copy.deepcopy(sample)
    record = (event.get("Records") or [{}])[0]
    if trigger.kind == "SQS queue" and trigger.arn:
        record["eventSourceARN"] = trigger.arn
        record["awsRegion"] = trigger.arn.split(":")[3]
    elif trigger.kind == "S3 bucket" and trigger.source:
        record["s3"]["bucket"] = {"name": trigger.source, "arn": f"arn:aws:s3:::{trigger.source}"}
    elif trigger.kind == "SNS topic" and trigger.arn:
        record["Sns"]["TopicArn"] = trigger.arn
    elif trigger.kind == "EventBridge rule" and trigger.arn:
        event["resources"] = [trigger.arn]
    return event


def _trigger_events(triggers: list[Trigger]) -> list[StartingEvent]:
    """
    A sample event per kind of thing that calls the function, with its names filled in.
    """
    samples = {sample.name: sample for sample in EVENT_SAMPLES}
    made: dict[str, StartingEvent] = {}
    for trigger in triggers:
        name = _SAMPLE_OF_TRIGGER.get(trigger.kind)
        if name is None or name in made:
            continue
        event = _filled_sample(trigger, samples[name].event)
        made[name] = StartingEvent(name, trigger.source or trigger.kind, _indented(event), "trigger")
    return list(made.values())


def starting_events(triggers: list[Trigger], runs: list[LogRun]) -> list[StartingEvent]:
    """
    The events a test can start from, the most telling first: what its newest failed and good runs were called with
    (when they logged it), one shaped like each kind of thing that calls it, with its names filled in, then the
    remaining samples, Empty ({}) first.
    """
    events = _logged_events(runs) + _trigger_events(triggers)
    taken = {event.label for event in events}
    for sample in EVENT_SAMPLES:
        if sample.name not in taken:
            events.append(StartingEvent(sample.name, sample.sender, _indented(sample.event), "sample"))
    return events
