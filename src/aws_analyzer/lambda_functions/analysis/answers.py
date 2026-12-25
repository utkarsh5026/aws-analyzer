"""
Answers to what someone asks next once a function's page says it's failing, pure: why it fails (from its causes) and
whether that's serious (what becomes of the event a failed call was given). Each is a sentence that answers the
question, then the facts it rests on, all from what describe() or errors() read. A question the facts can't answer
gets no answer (None), so the page doesn't offer it.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _plural
from ..models import AsyncConfig, ErrorReport, EventFate, Function, FunctionDetail, Trigger
from .causes import STOPPED, CauseCase
from .errors import failing_frame
from .fates import (
    _DEFAULT_RETRIES, _STREAMS, _sources, AT_RISK, KEPT, LOST, SAFE, WAITING, fate_findings,
    keep_failed_command, queue_name,
)
from .text import _window

WHY = "Why is it failing?"
SERIOUS = "Is it serious?"

_TONE_ORDER = ("bad", "warn", "ok", "")
_CALLERS_UNREAD = ("policy", "triggers")

_FATE_ANSWERS = {
    LOST: ("Yes: some events are lost for good.", "bad"),
    AT_RISK: ("It can be: what keeps failing is deleted in the end.", "warn"),
    KEPT: ("Nothing is lost: what failed is kept, waiting for a fix.", "warn"),
    WAITING: ("Not yet: what failed is waiting to be tried again.", "warn"),
    SAFE: ("No: no event was given up on.", "ok"),
}


@dataclass
class Answer:
    """
    One answer: the question, the sentence that answers it (`headline`), the facts behind it (`points`, a sentence or
    two each, with the calls and commands worth running) and the tone of the news.
    """

    question: str
    headline: str
    points: list[str] = field(default_factory=list)
    tone: str = ""


def _keep_next(fn: Function) -> str:
    return f"Keep the next ones in a queue (create it first): {keep_failed_command(fn)}."


def _async_answer(fn: Function, callers: list[Trigger], config: AsyncConfig | None) -> Answer:
    """
    What becomes of the events asynchronous callers hand over: tried again, then dropped unless a destination or a
    dead-letter queue keeps them.
    """
    source = _sources(callers)
    verb = "hands" if len(callers) == 1 else "hand"
    waits = "doesn't wait" if len(callers) == 1 else "don't wait"
    tries = (config.retries if config else _DEFAULT_RETRIES) + 1
    handed = f"{source} {verb} Lambda an event and {waits} for the result. Lambda tries it {_plural(tries, 'time')}"
    keeper = (config.on_failure if config else None) or fn.dead_letter
    if keeper:
        return Answer(SERIOUS, "Nothing is lost: an event that keeps failing is set aside.",
                      [f"{handed}, then sends it to {queue_name(keeper)}, where it can be sent again after a fix."],
                      "warn")
    if config is None:
        return Answer(SERIOUS, "It can be: an event that keeps failing may be lost.",
                      [f"{handed}, then gives up on it. Whether anything keeps it then couldn't be read."], "warn")
    files = " The file stays in the bucket, never processed." if any(t.kind == "S3 bucket" for t in callers) else ""
    return Answer(SERIOUS, "Yes: an event that keeps failing is lost for good.",
                  [f"{handed}, then drops it: nothing keeps it.{files}",
                   _keep_next(fn)], "bad")


def _queue_answer(detail: FunctionDetail, trigger: Trigger) -> Answer | None:
    """
    What becomes of a queue's messages when their call fails: back in the queue, then its dead-letter queue, or
    deleted when the queue's retention runs out. None when the queue couldn't be read.
    """
    queue = detail.queues.get(trigger.arn or "")
    if queue is None or queue.error:
        return None
    back = f"A message from {queue.name} that fails goes back and is read again"
    if queue.dead_letter_arn:
        reads = _plural(queue.max_receives, "read") if queue.max_receives else "several reads"
        return Answer(SERIOUS, "Nothing is lost: a message that keeps failing is set aside.",
                      [f"{back}. After {reads} it moves to {queue_name(queue.dead_letter_arn)}, which keeps it."],
                      "warn")
    return Answer(SERIOUS, "It can be: a message that keeps failing is deleted in the end.",
                  [f"{back}, until the queue deletes it after {_window(queue.retention)}. It has no dead-letter "
                   "queue to keep it."], "bad")


def _stream_answer(triggers: list[Trigger]) -> Answer:
    source = _sources(triggers)
    return Answer(SERIOUS, "It can be: a record that keeps failing holds up the ones behind it.",
                  [f"Lambda reads {source} in order, so a failing record is tried again before the rest of its shard "
                   "moves on, until it works, expires or runs out of tries."], "warn")


def _waiting_answer(triggers: list[Trigger]) -> Answer:
    verb = "waits" if len(triggers) == 1 else "wait"
    return Answer(SERIOUS, "Whoever calls it sees the error.",
                  [f"{_sources(triggers)} {verb} for the answer, so each failed call is an error on the other side. "
                   "Lambda doesn't try it again."], "warn")


def _caller_answers(detail: FunctionDetail) -> list[Answer]:
    callers = [trigger for trigger in detail.triggers if trigger.state != "Disabled"]
    handing_over = [t for t in callers if t.asynchronous]
    streams = [t for t in callers if t.kind in _STREAMS]
    waiting = [t for t in callers if not t.asynchronous and t.via != "event source mapping"]

    answers = [_async_answer(detail.function, handing_over, detail.async_config)] if handing_over else []
    queues = [_queue_answer(detail, t) for t in callers if t.kind == "SQS queue"]
    answers += [answer for answer in queues if answer is not None]
    if streams:
        answers.append(_stream_answer(streams))
    if waiting:
        answers.append(_waiting_answer(waiting))
    return answers


def callers_answer(detail: FunctionDetail) -> Answer | None:
    """
    Whether a failure of this function is serious, from how each thing that calls it treats one: the worst of them
    answers, then what happens for the others. None when nothing that calls it is known.
    """
    answers = sorted(_caller_answers(detail), key=lambda answer: _TONE_ORDER.index(answer.tone))
    if not answers:
        return None
    points = [point for answer in answers for point in answer.points]
    if any(section in detail.errors for section in _CALLERS_UNREAD):
        points.append("Not everything that calls it could be read, so there may be more to it.")
    return Answer(SERIOUS, answers[0].headline, points, answers[0].tone)


def _what_to_do(fn: Function, fate: EventFate) -> str:
    """
    What to do about a fate: keep the next events when these are gone, else the step its finding ends with, after the
    sentence that says what happened, which the answer has said already. '' when there's nothing to do.
    """
    if fate.outcome == LOST and not fate.place:
        return _keep_next(fn)
    found = fate_findings(fn, [fate])
    return found[0][1].partition(". ")[2] if found else ""


def fates_answer(fn: Function, fates: list[EventFate]) -> Answer | None:
    """
    Whether the failures were serious, from what happened to the events (event_fates, the worst first). None when
    that isn't known.
    """
    if not fates or fates[0].outcome not in _FATE_ANSWERS:
        return None
    worst = fates[0]
    headline, tone = _FATE_ANSWERS[worst.outcome]
    points = [f"{worst.headline}. {worst.says}", _what_to_do(fn, worst)]
    return Answer(SERIOUS, headline, [point for point in points if point], tone)


def _nothing_logged(report: ErrorReport) -> Answer:
    window = _window((report.until - report.since).total_seconds())
    failed = round(report.metrics.errors) if report.metrics is not None else 0
    if failed:
        return Answer(WHY, "Its logs don't say why.",
                      [f"CloudWatch counted {_plural(failed, 'failed call')} in the last {window}, but none of them "
                       "wrote an error line Lambda or its code would log."], "warn")
    return Answer(WHY, f"Nothing failed in the last {window}.",
                  ["Its logs hold no error from that time, so whatever failed before has stopped."], "ok")


def _share_of_errors(case: CauseCase, report: ErrorReport) -> str:
    count, found = case.group.count, report.errors_found
    if count >= found:
        said = "Every error in its logs says so" if found > 1 else "The one error in its logs says so"
    else:
        said = f"{count:,} of the {found:,} errors in its logs say so"
    return f"{said} ({case.state.says})."


def why_answer(report: ErrorReport, cases: list[CauseCase]) -> Answer:
    """
    Why a function fails, from its first cause (cause_cases: still failing first, then the most frequent): what it
    means, how many of the errors it is, the line it fails at and what to do; or that nothing failed, or that its
    logs don't say.
    """
    if not cases:
        return _nothing_logged(report)
    case = cases[0]
    has_stopped = case.state.state == STOPPED
    points = [_share_of_errors(case, report)]
    frame = failing_frame(case.group.example)
    if frame is not None:
        inside = f", in {frame.function}" if frame.function else ""
        points.append(f"It fails at line {frame.line} of {frame.path}{inside}.")
    points += case.advice.steps[:1]
    if len(cases) > 1:
        points.append(f"It also has {_plural(len(cases) - 1, 'other cause')}: errors('{report.function.name}') "
                      "has each of them.")
    if report.truncated:
        points.append("There were more log lines than one read takes, so this is from the newest of them.")
    headline = f"It has stopped. {case.advice.means}" if has_stopped else case.advice.means
    return Answer(WHY, headline, points, "ok" if has_stopped else "bad")
