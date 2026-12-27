"""
Answers to what someone asks next once an API's page says its calls fail, pure: why (from its first failure case, or
that nothing records it) and whether that's serious (what the caller and the backend were left with). A sentence that
answers the question, then the facts it rests on. API Gateway never repeats a failed call: only the caller can.
"""

from __future__ import annotations

from ..._kit.answers import SERIOUS, WHY, QuickAnswer
from ..._kit.days import over_days
from ..._kit.fmt import _plural
from ..models import Api, ApiNumbers, ErrorReport
from .failures import FailureCase, failure_cases, window_words
from .findings import access_log_command

_SERVER_ERROR = 500
_TIMED_OUT = 504
_NO_RETRY = "API Gateway doesn't try a failed call again, so only the caller can."
_READS = ("GET", "HEAD", "OPTIONS")


def _is_server_error(case: FailureCase) -> bool:
    return (case.status or 0) >= _SERVER_ERROR


def _worst(cases: list[FailureCase]) -> FailureCase | None:
    """
    The case an answer is about: the first server error (still failing first), else the first refused call.
    """
    return next((case for case in cases if _is_server_error(case)), cases[0] if cases else None)


def _share_point(case: FailureCase, cases: list[FailureCase], window: str) -> str:
    total = sum(each.count for each in cases)
    if total == 1:
        return f"It's the only call that failed in {window}."
    if case.count == total:
        return f"All {total:,} failed calls in {window} are this."
    return f"{case.count:,} of the {total:,} failed calls in {window} are this."


def _unrecorded(report: ErrorReport, numbers: ApiNumbers | None) -> QuickAnswer | None:
    """
    Why nothing says which calls failed: no access log, one that couldn't be read, or one that holds none of them.
    """
    if report.stage is None or numbers is None or not numbers.errors_5xx:
        return None
    counted = f"CloudWatch counted {_plural(numbers.errors_5xx, 'server error')} in {over_days(numbers.days, numbers.until)}"
    if not report.stage.has_access_log:
        return QuickAnswer(WHY, "Nothing recorded why: its access log is off.",
                           [f"{counted}, but not which route failed or what went wrong.",
                            f"Turn the log on to see the next ones: {access_log_command(report.api, report.stage)}."],
                           "warn")
    if report.page is None:
        return QuickAnswer(WHY, "Its access log couldn't be read, so why isn't known.",
                           [f"{counted}. The log says which route each was on: reading it needs logs:FilterLogEvents."],
                           "warn")
    window = window_words(report.page.since, report.page.until)
    return QuickAnswer(WHY, f"Nothing failed in {window}.",
                       [f"{counted}, so whatever failed before that seems to have stopped."], "ok")


def why_calls_fail(report: ErrorReport, cases: list[FailureCase], numbers: ApiNumbers | None) -> QuickAnswer | None:
    """
    Why an API's calls fail: what its worst case means (failure_cases), how many of the failed calls it is and what to
    do first; without one, why nothing says. None when nothing failed.
    """
    case = _worst(cases)
    if case is None or report.page is None:
        return _unrecorded(report, numbers)
    has_stopped = case.state == "stopped"
    window = window_words(report.page.since, report.page.until)
    points = [case.means, _share_point(case, cases, window), *case.steps[:1]]
    if len(cases) > 1:
        points.append(f"Calls also fail in {_plural(len(cases) - 1, 'other way')}: errors('{report.api.name}') has "
                      "each of them.")
    headline = f"It has stopped. {case.title}." if has_stopped else f"{case.title}."
    tone = "bad" if _is_server_error(case) else "warn"
    return QuickAnswer(WHY, headline, points, "ok" if has_stopped else tone)


def _timed_out_answer(case: FailureCase) -> QuickAnswer:
    """
    What a 504 leaves behind: a caller told it failed, and a backend that may finish the work all the same.
    """
    backend = case.function or "the backend"
    points = [f"API Gateway stopped waiting, but {backend} wasn't told to stop: it may finish after the caller was "
              "told it failed."]
    if case.route.split(" ")[0] not in _READS:
        points.append("A caller that tries again can then do the same work twice. Give each request an ID, and skip "
                      "one that's been done.")
    return QuickAnswer(SERIOUS, "Yes: callers get an error for work that may have been done.", points, "bad")


def _refused_answer(cases: list[FailureCase], api: Api) -> QuickAnswer:
    if all(case.status == 429 for case in cases):
        return QuickAnswer(SERIOUS, "A little: some callers were told to slow down.",
                           ["A throttled call never reached the backend, so nothing was half done.",
                            f"{_NO_RETRY} One that doesn't try again loses its call."], "warn")
    return QuickAnswer(SERIOUS, f"Not for {api.name} itself: it refused these calls.",
                       ["They were turned away with a 4xx, which says the request was wrong, not the API.",
                        "It matters when the callers are yours: they get an error every time until their request is "
                        "right."], "warn")


def serious_answer(report: ErrorReport, cases: list[FailureCase], numbers: ApiNumbers | None) -> QuickAnswer | None:
    """
    Whether the failed calls are serious, from the worst way they failed; from CloudWatch's count alone when nothing
    recorded them. None when nothing failed.
    """
    case = _worst(cases)
    if case is None and (numbers is None or not numbers.errors_5xx):
        return None
    if case is not None and case.status == _TIMED_OUT:
        return _timed_out_answer(case)
    if case is not None and not _is_server_error(case):
        return _refused_answer(cases, report.api)
    points = [_NO_RETRY]
    if case is not None and case.function:
        points.append(f"{case.function} may have done part of its work before it failed: its run says how far it got.")
    return QuickAnswer(SERIOUS, "Yes: each one is a caller who got an error instead of an answer.", points, "bad")


def failing_answers(report: ErrorReport, numbers: ApiNumbers | None) -> list[QuickAnswer]:
    """
    Both answers for one stage, from what its access log recorded (report) and what CloudWatch counted (numbers);
    empty when nothing failed.
    """
    calls = report.page.calls if report.page is not None else []
    cases = failure_cases(report.api, calls, report.groups)
    answers = [why_calls_fail(report, cases, numbers), serious_answer(report, cases, numbers)]
    return [answer for answer in answers if answer is not None]
