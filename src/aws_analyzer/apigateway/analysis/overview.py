"""
An API's answer in one place, pure: whether it's failing its callers (the verdict, worst first), the checks it passed,
each route with where it goes and how it's doing, the backends its routes call, and why calls failed, worked out once
from an ApiReport and, when its stage keeps an access log, an ErrorReport, by `api_overview`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.days import is_past, last_days, over_days
from ..._kit.fmt import _duration, _plural
from ..models import Api, ApiNumbers, ApiReport, ErrorGroup, ErrorReport, Route, RouteNumbers
from .access_log import route_numbers_from_calls
from .findings import (
    CLIENT_ERROR_RATE, FEWEST_ERRORS, ROUTE_ERROR_RATE, SERVER_ERROR_RATE, SLOW_SHARE, _waits_ms, api_findings,
    error_findings,
)

TREND_RATIO = 2.0

FAST_SHARE = 0.5

MOST_CAUSES = 5
RUNS_OUT = " runs out of time:"
TIMES_OUT = " times out:"
CLOSE_TO_LIMIT = " is close to its time limit:"
ROUTE_FAILS = " fails "
API_FAILS = " returns 5xx on "

STATUS_WORDS = {
    504: "timed out",
    502: "got a bad answer from its backend",
    500: "failed inside API Gateway",
    503: "found its backend unavailable",
    429: "was throttled",
    403: "was refused",
    401: "had no valid token",
    404: "asked for something that isn't there",
    400: "sent a request it couldn't read",
}

VERDICT_WORDS = {
    504: "timing out",
    502: "getting bad answers from its backend",
    500: "failing inside API Gateway",
    503: "finding its backend unavailable",
}


@dataclass
class ApiVerdict:
    """
    The API's answer in one sentence, the facts behind it under it, and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


@dataclass
class RouteLine:
    """
    One route as the page lists it: who may call it, what it calls (`backend`, the key of its Backend), its numbers
    when they were read, its tone ('bad' failing, 'warn' slow or open to anyone) and why in a few words.
    """

    key: str
    method: str
    path: str
    auth: str
    is_open: bool
    backend: str
    target: str
    waits_ms: int
    calls: int | None = None
    errors_5xx: int | None = None
    rate_5xx: float | None = None
    p95_ms: float | None = None
    tone: str = ""
    why: str = ""


@dataclass
class Backend:
    """
    One thing the API's routes call: a Lambda function, an HTTP host, an AWS service, a mock or a VPC link, the routes
    that call it, its own timeout (a Lambda function's, in seconds, when read) and its tone with why.
    """

    key: str
    kind: str
    label: str
    routes: list[str] = field(default_factory=list)
    timeout_s: int | None = None
    tone: str = ""
    problem: str = ""


@dataclass
class Cause:
    """
    One way calls failed in the access log's window: the status, the route, the error as API Gateway logged it, how
    many, their share of the failed calls, and what it means in a few words.
    """

    status: int | None
    route: str
    error: str
    count: int
    share: float
    means: str


@dataclass
class ApiOverview:
    """
    Everything worked out about one API (see the module's docstring). `causes_from` says where the causes come from
    ('24h of its access log'), or why there are none ('no access log').
    """

    verdict: ApiVerdict
    findings: list[tuple[str, str]]
    passing: list[str]
    routes: list[RouteLine]
    backends: list[Backend]
    causes: list[Cause]
    causes_from: str
    routes_from: str


def _backend_key(route: Route) -> str:
    """
    What a route calls, as one key: 'lambda:orders-etl', 'http:hooks.acme.io', 'mock', 'none'.
    """
    integration = route.integration
    if integration is None:
        return "none"
    if integration.function:
        return f"lambda:{integration.function}"
    if integration.kind == "HTTP":
        host = integration.uri.split("://", 1)[-1].split("/", 1)[0]
        return f"http:{host or integration.uri}"
    return f"{integration.kind}:{integration.target}"


def _backend_label(route: Route) -> tuple[str, str]:
    integration = route.integration
    if integration is None:
        return "none", "nothing"
    if integration.function:
        return "Lambda", integration.function
    key = _backend_key(route)
    return integration.kind, key.split(":", 1)[-1]


def _slow(route: Route, api: Api, numbers: RouteNumbers) -> bool:
    return numbers.p95_ms is not None and numbers.p95_ms >= SLOW_SHARE * _waits_ms(api, route)


def _failing(numbers: RouteNumbers) -> bool:
    return numbers.errors_5xx >= FEWEST_ERRORS and numbers.rate_5xx >= ROUTE_ERROR_RATE


def _line_tone(route: Route, api: Api, numbers: RouteNumbers | None) -> tuple[str, str]:
    if numbers is not None and numbers.calls and _failing(numbers):
        return "bad", f"{numbers.rate_5xx:.1%} fail"
    if numbers is not None and numbers.calls and _slow(route, api, numbers):
        return "warn", f"near the {_duration(_waits_ms(api, route) / 1000)} limit"
    if route in api.open_routes:
        return "warn", "anyone can call it"
    return "", ""


def route_lines(api: Api, numbers: dict[str, RouteNumbers]) -> list[RouteLine]:
    """
    Each route as the page lists it (see RouteLine), the failing first, then the slow and open, then by path.
    """
    lines = []
    for route in api.routes:
        found = numbers.get(route.key)
        tone, why = _line_tone(route, api, found)
        line = RouteLine(route.key, route.method, route.path, route.auth, route in api.open_routes,
                         _backend_key(route), route.integration.target if route.integration else "nothing",
                         _waits_ms(api, route), tone=tone, why=why)
        if found is not None:
            line.calls, line.errors_5xx, line.rate_5xx, line.p95_ms = (found.calls, found.errors_5xx,
                                                                     found.rate_5xx, found.p95_ms)
        lines.append(line)
    order = {"bad": 0, "warn": 1, "": 2}
    return sorted(lines, key=lambda line: (order.get(line.tone, 2), line.path, line.method))


def _timeout_problem(api: Api, backend: Backend, waits_ms: int) -> str:
    if backend.timeout_s is None or backend.timeout_s * 1000 <= waits_ms:
        return ""
    return (f"runs up to {backend.timeout_s:,} s, but {api.name} gives up after "
            f"{_duration(waits_ms / 1000)}")


def backends(api: Api, lines: list[RouteLine], timeouts: dict[str, int]) -> list[Backend]:
    """
    The things the routes call, each once, with the routes that call it: a backend behind a failing route is 'bad',
    one whose Lambda timeout outlasts how long API Gateway waits for it 'warn'.
    """
    found: dict[str, Backend] = {}
    shortest_wait: dict[str, int] = {}
    for route in api.routes:
        key = _backend_key(route)
        kind, label = _backend_label(route)
        backend = found.setdefault(key, Backend(key, kind, label, timeout_s=timeouts.get(label) if kind == "Lambda"
                                                else None))
        backend.routes.append(route.key)
        shortest_wait[key] = min(shortest_wait.get(key, api.max_timeout_ms), _waits_ms(api, route))
    tones = {line.key: line.tone for line in lines}
    for backend in found.values():
        backend.problem = _timeout_problem(api, backend, shortest_wait[backend.key])
        is_failing = any(tones.get(key) == "bad" for key in backend.routes)
        backend.tone = "bad" if is_failing else ("warn" if backend.problem else "")
    return list(found.values())


def failure_causes(groups: list[ErrorGroup]) -> list[Cause]:
    """
    The most common ways calls failed, server errors first, each with its share of the failed calls and what it
    means.
    """
    total = sum(group.count for group in groups)
    ordered = sorted(groups, key=lambda g: (-(g.status or 0) // 100, -g.count))
    return [Cause(g.status, g.route, g.error, g.count, g.count / total if total else 0.0,
                  STATUS_WORDS.get(g.status or 0, "failed"))
            for g in ordered[:MOST_CAUSES]]


def _unit(api: Api) -> str:
    """
    What CloudWatch counts for this API: messages for a WebSocket API, calls for the others.
    """
    return "messages" if api.kind == "WEBSOCKET" else "calls"


def _day_rate(requests: int, errors: int) -> float | None:
    return errors / requests if requests else None


def trend_words(numbers: ApiNumbers) -> str:
    """
    How today's (or the last busy day's) share of server errors compares with the days before it, when it's twice
    as high or half as high: 'Today 6.1%, up from 2.4% the days before.'; '' otherwise.
    """
    busy = [i for i, requests in enumerate(numbers.daily_requests) if requests]
    if len(busy) < 2:
        return ""
    last = busy[-1]
    recent = _day_rate(numbers.daily_requests[last], numbers.daily_5xx[last]) or 0.0
    before_requests = sum(numbers.daily_requests[:last])
    before = _day_rate(before_requests, sum(numbers.daily_5xx[:last])) or 0.0
    when = "Today" if last == len(numbers.daily_requests) - 1 else "Its last busy day"
    if before and recent >= TREND_RATIO * before:
        return f"{when} {recent:.1%}, up from {before:.1%} the days before."
    if recent and recent * TREND_RATIO <= before:
        return f"{when} {recent:.1%}, down from {before:.1%} the days before."
    return ""


def _worst_route(lines: list[RouteLine]) -> RouteLine | None:
    failing = [line for line in lines if line.tone == "bad" and line.errors_5xx]
    return max(failing, key=lambda line: line.errors_5xx or 0, default=None)


def _where_it_fails(lines: list[RouteLine], causes: list[Cause]) -> str:
    server = [cause for cause in causes if (cause.status or 0) >= 500]
    if server:
        top = server[0]
        return f", mostly {top.route} {VERDICT_WORDS.get(top.status or 0, 'failing')}"
    worst = _worst_route(lines)
    return f", mostly on {worst.key}" if worst else ""


def _failing_verdict(api: Api, numbers: ApiNumbers, lines: list[RouteLine], causes: list[Cause]) -> ApiVerdict:
    headline = f"Fails {numbers.rate_5xx:.1%} of calls with a server error{_where_it_fails(lines, causes)}"
    detail = (f"{numbers.errors_5xx:,} of {numbers.requests:,} calls in {over_days(numbers.days, numbers.until)} "
              "got a 5xx instead of an answer.")
    trend = trend_words(numbers)
    return ApiVerdict(headline, f"{detail} {trend}".strip(), "bad")


def _slow_verdict(api: Api, numbers: ApiNumbers) -> ApiVerdict:
    limit = _duration(api.max_timeout_ms / 1000)
    return ApiVerdict(f"Answers, but 5% of calls take {_duration((numbers.p95_ms or 0) / 1000)} or more, close to "
                      f"the {limit} limit",
                      f"Past {limit} API Gateway gives up and the caller gets a 504, while the backend keeps going.",
                      "warn")


def _quiet_verdict(api: Api, report: ApiReport) -> ApiVerdict | None:
    if report.stage is None:
        return ApiVerdict(f"{api.name} has no stage, so nothing can call it",
                          "Deploy it to a stage to give it a URL.", "")
    if report.numbers is None:
        return ApiVerdict("Its numbers couldn't be read",
                          f"CloudWatch refused ({report.errors.get('metrics', 'unknown')}): README lists "
                          "cloudwatch:GetMetricData.", "warn")
    if not report.numbers.requests:
        return ApiVerdict(f"No calls in {over_days(report.numbers.days, report.numbers.until)}",
                          f"Stage {report.stage.name} is deployed, but nothing called it. It may be left over.", "")
    return None


def api_verdict(report: ApiReport, lines: list[RouteLine], causes: list[Cause],
                findings: list[tuple[str, str]]) -> ApiVerdict:
    """
    One sentence on whether the API is failing its callers, worst first: no stage, numbers not read, no calls; then a
    share of server errors past SERVER_ERROR_RATE (bad, naming the route and cause); then calls near the time limit
    (warn); then other warnings (warn); else how much it answers.
    """
    api, numbers = report.api, report.numbers
    quiet = _quiet_verdict(api, report)
    if quiet is not None or numbers is None:
        return quiet or ApiVerdict("", "", "")
    if numbers.errors_5xx >= FEWEST_ERRORS and numbers.rate_5xx >= SERVER_ERROR_RATE:
        return _failing_verdict(api, numbers, lines, causes)
    if numbers.p95_ms is not None and numbers.p95_ms >= SLOW_SHARE * api.max_timeout_ms:
        return _slow_verdict(api, numbers)
    a_day = f"{round(numbers.requests / numbers.covered_days):,} {_unit(api)} a day"
    warnings = sum(level == "warn" for level, _ in findings)
    if warnings:
        return ApiVerdict(f"Answering {a_day}, with {_plural(warnings, 'thing')} worth fixing",
                          f"{1 - numbers.rate_5xx:.2%} of calls got an answer, not a server error.", "warn")
    return ApiVerdict(f"Answering {a_day} without trouble",
                      f"{1 - numbers.rate_5xx:.2%} of calls got an answer, not a server error, in "
                      f"{over_days(numbers.days, numbers.until)}.", "ok")


def _number_checks(api: Api, numbers: ApiNumbers | None) -> list[str]:
    if numbers is None or not numbers.requests:
        return []
    passed = []
    if numbers.rate_5xx < SERVER_ERROR_RATE:
        passed.append("Fewer than 1% server errors")
    if numbers.rate_4xx < CLIENT_ERROR_RATE:
        passed.append("Few callers refused")
    if numbers.p95_ms is not None and numbers.p95_ms < FAST_SHARE * api.max_timeout_ms:
        passed.append(f"95% answer within {_duration(numbers.p95_ms / 1000)}")
    return passed


def _setting_checks(report: ApiReport) -> list[str]:
    api, stage = report.api, report.stage
    passed = []
    if api.routes and "routes" not in api.errors and not api.open_routes:
        passed.append("No route open to anyone")
    if stage is None:
        return passed
    if stage.has_access_log:
        passed.append("Keeps an access log")
    if stage.is_throttled:
        passed.append("Has a throttle of its own")
    if stage.detailed_metrics:
        passed.append("Counts each route")
    if stage.tracing:
        passed.append("Traced with X-Ray")
    return passed


def _backend_checks(report: ApiReport, found: list[Backend]) -> list[str]:
    functions = report.api.functions
    if not functions or "functions" in report.errors or len(report.function_timeouts) < len(functions):
        return []
    if any(backend.problem for backend in found):
        return []
    return [f"No function outlasts the {_duration(report.api.max_timeout_ms / 1000)} API Gateway waits"]



def passing_checks(report: ApiReport, found: list[Backend], causes: list[Cause], causes_read: bool) -> list[str]:
    """
    The checks the API passed, as short labels, only for what was read.
    """
    passed = _number_checks(report.api, report.numbers) + _setting_checks(report) + _backend_checks(report, found)
    if causes_read and not any(cause.status == 429 for cause in causes):
        passed.append("No throttled calls")
    return passed


def _timed_out_routes(findings: list[tuple[str, str]]) -> list[str]:
    return [message.split(RUNS_OUT)[0] for _, message in findings if RUNS_OUT in message]


def _repeats(message: str, timed_out: list[str]) -> bool:
    """
    Whether a finding says again what a route's 'runs out of time' finding says: the API failing calls or being close
    to its time limit, or that route's own failed calls, from CloudWatch or the access log.
    """
    if CLOSE_TO_LIMIT in message or API_FAILS in message:
        return True
    return any(message.startswith((f"{route}{TIMES_OUT}", f"{route}{ROUTE_FAILS}")) for route in timed_out)


def _unique(findings: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """
    The findings once each, without the ones that repeat a route running out of time, so one timeout reads as one
    fix rather than three.
    """
    kept = list(dict.fromkeys(findings))
    timed_out = _timed_out_routes(kept)
    if not timed_out:
        return kept
    return [(level, message) for level, message in kept if not _repeats(message, timed_out)]


def _log_words(report: ApiReport) -> str:
    """
    How much of the access log is read beside the numbers: the last 24h, or a past window's last day.
    """
    return last_days(1, report.until) if is_past(report.until) else "24h"


def _route_numbers(report: ApiReport, errors: ErrorReport | None) -> tuple[dict[str, RouteNumbers], str]:
    """
    Each route's numbers and where they come from: CloudWatch's detailed metrics over the report's days, else the
    access log's window.
    """
    if report.route_numbers:
        return report.route_numbers, f"CloudWatch, {over_days(report.days, report.until)}"
    if errors is not None and errors.page is not None and errors.page.calls:
        return route_numbers_from_calls(errors.page.calls), f"the access log, {_log_words(report)}"
    return {}, ""


def _causes_from(report: ApiReport, errors: ErrorReport | None) -> str:
    if report.stage is None or not report.stage.has_access_log:
        return "no access log"
    if errors is None or errors.page is None:
        return "not read"
    if is_past(report.until):
        return f"its access log, {_log_words(report)}"
    return f"{_log_words(report)} of its access log"


def api_overview(report: ApiReport, errors: ErrorReport | None, prices: dict[str, float]) -> ApiOverview:
    """
    Everything worked out about one API (see ApiOverview). `errors` is what its access log says failed, or None when
    the stage keeps none or it couldn't be read.
    """
    findings = api_findings(report, prices) + (error_findings(errors) if errors is not None else [])
    findings = sorted(_unique(findings), key=lambda pair: pair[0] != "warn")
    numbers, routes_from = _route_numbers(report, errors)
    lines = route_lines(report.api, numbers)
    found = backends(report.api, lines, report.function_timeouts)
    causes = failure_causes(errors.groups) if errors is not None else []
    verdict = api_verdict(report, lines, causes, findings)
    causes_read = errors is not None and errors.page is not None
    return ApiOverview(verdict, findings, passing_checks(report, found, causes, causes_read), lines, found, causes,
                       _causes_from(report, errors), routes_from)
