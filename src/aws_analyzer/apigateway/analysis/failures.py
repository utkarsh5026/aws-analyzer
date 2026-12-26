"""
Why an API's calls failed, for its page's Errors tab, pure: the access log's failed calls grouped by cause
(`failure_cases`), each with what it means, what to do, whether it's still happening, when each of its calls failed
and its newest calls; the calls a time slice at a time (`call_slices`); the tab's verdict (`errors_verdict`) and the
checks it passed (`errors_passing`), all from an ErrorReport.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..._kit.fmt import _duration, _plural
from ..models import Api, Call, ErrorGroup, ErrorReport
from .findings import _waits_ms

STILL_FAILING_CALLS = 3
NEWEST_SHOWN = 5
SLICES_MOST = 48
SLICE_MINUTES = (5, 10, 15, 30, 60, 120, 180, 360, 720, 1440)
MISSING_ROUTE = "Missing Authentication Token"

STATUS_TITLES = {
    504: "runs out of time",
    502: "gets a bad answer from {backend}",
    500: "fails inside API Gateway",
    503: "finds {backend} unavailable",
    429: "is throttled",
    403: "refuses callers",
    401: "refuses callers",
    404: "is asked for something that isn't there",
    400: "gets requests it can't read",
}

STATUS_DOING = {
    504: "running out of time",
    502: "getting a bad answer from {backend}",
    500: "failing inside API Gateway",
    503: "finding {backend} unavailable",
    429: "throttled",
    403: "refused",
    401: "refused",
    404: "asking for something that isn't there",
}


@dataclass
class CallSlice:
    """
    The calls in one slice of the window: when it starts, how many calls and how many failed.
    """

    start: datetime
    calls: int
    failed: int


@dataclass
class FailedCall:
    """
    One failed call as the Errors tab lists it: when, how long it took, its request ID and the Lambda run behind it.
    """

    time: datetime
    latency_ms: float | None
    request_id: str
    lambda_request: str


@dataclass
class FailureCase:
    """
    One way calls failed: the status, the route and the error API Gateway logged, how many and their share of the
    failed calls; a title and what it means in a sentence, the steps to take, whether it's still happening ('still
    failing' or 'stopped') and since when, the Lambda function behind the route, when each failed and the newest few.
    """

    key: str
    status: int | None
    route: str
    error: str
    count: int
    share: float
    title: str
    doing: str
    means: str
    steps: list[str]
    state: str
    newest: datetime
    function: str
    times: list[datetime] = field(default_factory=list)
    newest_calls: list[FailedCall] = field(default_factory=list)
    lambda_request: str = ""


@dataclass
class ErrorsVerdict:
    """
    The tab's answer in one sentence, the facts behind it and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


def window_words(since: datetime, until: datetime) -> str:
    """
    The window as a reader says it: 'the last 24 hours', 'the last 3 days', 'the last 30 minutes'.
    """
    minutes = max(1, round((until - since).total_seconds() / 60))
    if minutes < 120:
        return f"the last {_plural(minutes, 'minute')}"
    hours = round(minutes / 60)
    if hours <= 48:
        return f"the last {_plural(hours, 'hour')}"
    return f"the last {_plural(round(hours / 24), 'day')}"


def slice_minutes(since: datetime, until: datetime) -> int:
    """
    How long each slice of the window is: the shortest of SLICE_MINUTES that cuts it into at most SLICES_MOST.
    """
    span = (until - since).total_seconds() / 60
    return next((minutes for minutes in SLICE_MINUTES if span / minutes <= SLICES_MOST), SLICE_MINUTES[-1])


def call_slices(calls: list[Call], since: datetime, until: datetime) -> list[CallSlice]:
    """
    The window cut into slices (slice_minutes), the oldest first, each with its calls and failed calls.
    """
    minutes = slice_minutes(since, until)
    step = timedelta(minutes=minutes)
    first = since.replace(second=0, microsecond=0)
    first -= timedelta(minutes=first.minute % minutes if minutes < 60 else first.minute)
    count = max(1, int((until - first) / step) + 1)
    slices = [CallSlice(first + index * step, 0, 0) for index in range(count)]
    for call in calls:
        index = int((call.time - first) / step)
        if 0 <= index < count:
            slices[index].calls += 1
            slices[index].failed += call.failed
    return slices


def _backend_words(api: Api, route_key: str) -> str:
    route = api.route(route_key)
    if route is None or route.integration is None:
        return "its backend"
    return route.integration.function or route.integration.target or "its backend"


def _function(api: Api, route_key: str) -> str:
    route = api.route(route_key)
    return route.integration.function if route is not None and route.integration is not None else ""


def _title(api: Api, group: ErrorGroup) -> str:
    if group.status == 403 and MISSING_ROUTE in group.error:
        return "Calls to a route that doesn't exist"
    words = STATUS_TITLES.get(group.status or 0, f"fails with {group.status or 'an error'}")
    return f"{group.route} {words.format(backend=_backend_words(api, group.route))}"


def _doing(api: Api, group: ErrorGroup) -> str:
    if group.status == 403 and MISSING_ROUTE in group.error:
        return "calls to a route that doesn't exist"
    words = STATUS_DOING.get(group.status or 0, f"failing with {group.status or 'an error'}")
    return f"{group.route} {words.format(backend=_backend_words(api, group.route))}"


def _timeout_advice(api: Api, group: ErrorGroup) -> tuple[str, list[str]]:
    route = api.route(group.route)
    waits = _duration(_waits_ms(api, route) / 1000) if route is not None else _duration(api.max_timeout_ms / 1000)
    backend = _backend_words(api, group.route)
    means = (f"API Gateway waits {waits} for {backend}, then gives the caller a 504, while {backend} may still be "
             "working.")
    steps = ["Reply first and finish the work later: put the work on an SQS queue and answer 202.",
             f"Or make {backend} answer within {waits}."]
    if group.newest.lambda_request:
        steps.append("Read the run behind the newest one to see where its time goes.")
    return means, steps


def _bad_answer_advice(api: Api, group: ErrorGroup) -> tuple[str, list[str]]:
    said = group.error or "bad gateway"
    means = (f"API Gateway couldn't use what {_backend_words(api, group.route)} sent back ({said}). A Lambda function behind "
             "a proxy integration must return a statusCode and a body that's a string, and not raise.")
    steps = ["Return {'statusCode': 200, 'body': json.dumps(result)} on every path, errors included."]
    if group.newest.lambda_request:
        steps.insert(0, "Read the run behind the newest one: it shows what the function returned or raised.")
    return means, steps


def _throttle_advice(api: Api, group: ErrorGroup) -> tuple[str, list[str]]:
    means = ("More calls came at once than the stage's rate and burst allow, so API Gateway turned some away with a "
             "429 before they reached the backend.")
    steps = ["Have callers retry a 429 with back-off.", "Raise the stage's rate and burst (the Stages tab).",
             "Ask AWS for a higher account limit if the account's 10,000 a second is what's reached."]
    return means, steps


def _refused_advice(api: Api, group: ErrorGroup) -> tuple[str, list[str]]:
    if group.status == 403 and MISSING_ROUTE in group.error:
        means = ("API Gateway answers a path or method no route matches with 403 Missing Authentication Token, so "
                 "these callers asked for something the API hasn't got.")
        return means, ["Check the URLs callers use against the Routes tab."]
    backend = _backend_words(api, group.route)
    if group.status == 403:
        means = (f"API Gateway turned these calls away before they reached {backend}. A 403 has several causes: an API key "
                 "without a usage plan for the stage, a firewall (AWS WAF), the API's own policy, or a role or "
                 "authorizer that says no.")
        return means, ["Open Why did it fail? and pick the 403: it checks each cause against this API's settings."]
    means = (f"API Gateway refused these calls before they reached {backend}: the token was missing, had expired, or came "
             "from somewhere else.")
    steps = ["Check the caller sends a token that hasn't expired, in the header the authorizer reads.",
             "If only some callers fail, compare their tokens with one that works: Test a route reads a token for you."]
    return means, steps


def _other_advice(api: Api, group: ErrorGroup) -> tuple[str, list[str]]:
    said = f" ({group.error})" if group.error else ""
    means = f"Calls to {group.route} got a {group.status or 'failed'} answer{said}."
    steps = ["Open the newest calls in the Calls tab to see what they asked for."]
    if group.newest.lambda_request:
        steps.append("Read the run behind the newest one.")
    return means, steps


ADVICE = {504: _timeout_advice, 502: _bad_answer_advice, 429: _throttle_advice, 401: _refused_advice,
          403: _refused_advice}


def _members(calls: list[Call], group: ErrorGroup) -> list[Call]:
    return [call for call in calls if call.failed and (call.status, call.why, call.route_key) ==
            (group.status, group.error, group.route)]


def case_state(calls: list[Call], group: ErrorGroup) -> str:
    """
    'stopped' when at least STILL_FAILING_CALLS calls to the same route came after the newest of these failures
    without failing this way, 'still failing' otherwise.
    """
    later = [call for call in calls if call.route_key == group.route and call.time > group.newest.time]
    return "stopped" if len(later) >= STILL_FAILING_CALLS else "still failing"


def _failed_call(call: Call) -> FailedCall:
    return FailedCall(call.time, call.latency_ms, call.request_id, call.lambda_request)


def failure_cases(api: Api, calls: list[Call], groups: list[ErrorGroup]) -> list[FailureCase]:
    """
    Each way calls failed (see FailureCase), the still failing first, then the most calls.
    """
    total = sum(group.count for group in groups)
    cases = []
    for group in groups:
        members = sorted(_members(calls, group), key=lambda call: call.time)
        means, steps = ADVICE.get(group.status or 0, _other_advice)(api, group)
        newest = sorted(members, key=lambda call: call.time, reverse=True)[:NEWEST_SHOWN]
        cases.append(FailureCase(
            key=f"{group.status}|{group.route}|{group.error}", status=group.status, route=group.route,
            error=group.error, count=group.count, share=group.count / total if total else 0.0,
            title=_title(api, group), doing=_doing(api, group), means=means, steps=steps, state=case_state(calls, group),
            newest=group.newest.time, function=_function(api, group.route),
            times=[call.time for call in members], newest_calls=[_failed_call(call) for call in newest],
            lambda_request=group.newest.lambda_request,
        ))
    return sorted(cases, key=lambda case: (case.state != "still failing", -case.count))


def _status_counts(calls: list[Call], hundred: int) -> str:
    counts: dict[int, int] = {}
    for call in calls:
        if (call.status or 0) // 100 == hundred:
            counts[call.status or 0] = counts.get(call.status or 0, 0) + 1
    return " · ".join(f"{status} ×{count:,}" for status, count in sorted(counts.items(), key=lambda kv: -kv[1]))


def status_words(calls: list[Call]) -> tuple[str, str]:
    """
    The failed calls by status, server errors and refused calls apart: ('504 ×36 · 502 ×1', '401 ×14 · 429 ×6').
    """
    return _status_counts(calls, 5), _status_counts(calls, 4)


def _no_log_verdict(report: ErrorReport, window: str) -> ErrorsVerdict:
    stage = report.stage.name if report.stage else "its stage"
    counted = report.numbers
    counts = (f"CloudWatch counts {counted.errors_5xx:,} server errors and {counted.errors_4xx:,} refused calls in "
              f"{window}, " if counted else "")
    return ErrorsVerdict(f"{stage} keeps no access log, so which calls failed isn't known",
                         f"{counts}but not which route or why. Turn the access log on to see them.", "warn")


def _gone_verdict(case: FailureCase, failed: int, window: str) -> str:
    if case.count == failed:
        return f"{_plural(failed, 'call')} failed in {window}, all of them {case.doing}"
    return f"{_plural(failed, 'call')} failed in {window}, and {case.count:,} of them are {case.doing}"


def errors_verdict(report: ErrorReport, cases: list[FailureCase], window: str) -> ErrorsVerdict:
    """
    The Errors tab's answer: no stage, no access log (warn, with CloudWatch's counts), no failures (ok), else how many
    failed and the worst way they did: bad when a server error is still happening, warn otherwise.
    """
    if report.stage is None:
        return ErrorsVerdict(f"{report.api.name} has no stage, so nothing has called it", "", "")
    if not report.stage.has_access_log:
        return _no_log_verdict(report, window)
    calls = report.page.calls if report.page else []
    failed = [call for call in calls if call.failed]
    stage = report.stage.name
    if not failed:
        detail = f"{_plural(len(calls), 'call')} in {stage}'s access log, every one answered." if calls else (
            f"Nothing called {stage} in that time.")
        return ErrorsVerdict(f"No call failed in {window}", detail, "ok" if calls else "")
    server = [call for call in failed if (call.status or 0) >= 500]
    refused = len(failed) - len(server)
    detail = (f"{_plural(len(server), 'server error')} and {refused:,} refused out of {len(calls):,} calls in "
              f"{stage}'s access log.")
    if report.numbers is not None:
        detail += f" CloudWatch counts {report.numbers.errors_5xx:,} server errors in the same time."
    worst = cases[0]
    is_bad = any((case.status or 0) >= 500 and case.state == "still failing" for case in cases)
    return ErrorsVerdict(_gone_verdict(worst, len(failed), window), detail, "bad" if is_bad else "warn")


def errors_passing(report: ErrorReport, cases: list[FailureCase]) -> list[str]:
    """
    The checks the window passed, as short labels: routes that answered every call, no throttled calls, and every
    server error behind a Lambda function having its run recorded.
    """
    page = report.page
    if page is None or not page.calls:
        return []
    failing = {case.route for case in cases}
    called = dict.fromkeys(call.route_key for call in page.calls)
    passed = [f"No failures on {route}" for route in called if route not in failing]
    if not any(case.status == 429 for case in cases):
        passed.append("No throttled calls")
    server_errors = [call for call in page.calls if (call.status or 0) >= 500]
    behind_lambda = [call for call in server_errors if _function(report.api, call.route_key)]
    if behind_lambda and all(call.lambda_request for call in behind_lambda):
        passed.append("Every server error has its Lambda run recorded")
    return passed
