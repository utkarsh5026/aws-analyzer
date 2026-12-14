"""
How long an API's calls take, for its page's Performance tab, pure: each route's spread of times against how long API
Gateway waits for it (`route_timings`), where a call's time goes on the whole (`time_split`), the calls that ran into
the limit (`at_limit`), the tab's verdict (`timing_verdict`), its findings and the checks it passed, from the calls an
access log recorded and the API's report.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.fmt import _duration, _plural
from ..models import Api, ApiReport, Call
from .access_log import _percentile, route_numbers_from_calls
from .findings import SLOW_SHARE, _waits_ms, backend_timeout_findings, numbers_findings, route_findings
from .overview import CLOSE_TO_LIMIT, RUNS_OUT

LIMIT_SLACK_MS = 1_000
QUICK_AUTHORIZER_MS = 50
QUICK_GATEWAY_MS = 20


@dataclass
class RouteTiming:
    """
    One route's times in the window: how many calls, the fastest, the median, the 95th percentile and the slowest,
    how long API Gateway waits for it, the Lambda function behind it with its own timeout (seconds) when read, how
    many calls ran into the limit, and its tone ('bad' when calls ran into it, 'warn' near it).
    """

    route: str
    calls: int
    fastest_ms: float | None
    median_ms: float | None
    p95_ms: float | None
    slowest_ms: float | None
    waits_ms: int
    function: str
    function_timeout_s: int | None
    at_limit: int
    tone: str


@dataclass
class TimePart:
    """
    One part of where calls' time goes on the whole: the authorizer, the backend or API Gateway itself, its median
    milliseconds a call and its share of the time.
    """

    part: str
    median_ms: float
    share: float


@dataclass
class TimingVerdict:
    """
    The tab's answer in one sentence, the facts behind it and its tone.
    """

    headline: str
    detail: str
    tone: str


def _route_waits(api: Api, route_key: str) -> int:
    route = api.route(route_key)
    return _waits_ms(api, route) if route is not None else api.max_timeout_ms


def is_at_limit(api: Api, call: Call) -> bool:
    """
    Whether a call ran into the time API Gateway waits for its route: a 504, or as long as the wait less a second.
    """
    if call.status == 504:
        return True
    return call.latency_ms is not None and call.latency_ms >= _route_waits(api, call.route_key) - LIMIT_SLACK_MS


def at_limit(api: Api, calls: list[Call]) -> list[Call]:
    """
    The calls that ran into their route's limit (is_at_limit).
    """
    return [call for call in calls if is_at_limit(api, call)]


def _timing_tone(timing: RouteTiming) -> str:
    if timing.at_limit:
        return "bad"
    if timing.p95_ms is not None and timing.p95_ms >= SLOW_SHARE * timing.waits_ms:
        return "warn"
    return ""


def route_timings(api: Api, calls: list[Call], timeouts: dict[str, int]) -> list[RouteTiming]:
    """
    Each route that was called, the slowest 95th percentile first (see RouteTiming).
    """
    by_route: dict[str, list[Call]] = {}
    for call in calls:
        by_route.setdefault(call.route_key, []).append(call)
    timings = []
    for route_key, members in by_route.items():
        times = [call.latency_ms for call in members if call.latency_ms is not None]
        route = api.route(route_key)
        function = route.integration.function if route is not None and route.integration is not None else ""
        timing = RouteTiming(route_key, len(members), min(times, default=None), _percentile(times, 0.5),
                             _percentile(times, 0.95), max(times, default=None), _route_waits(api, route_key),
                             function, timeouts.get(function) if function else None,
                             len(at_limit(api, members)), "")
        timing.tone = _timing_tone(timing)
        timings.append(timing)
    return sorted(timings, key=lambda timing: -(timing.p95_ms or 0))


def time_split(calls: list[Call]) -> list[TimePart]:
    """
    Where a call's time goes on the whole: the median of each part over the calls that log it, and each part's
    share of the time added up. Empty when the log doesn't say how long the backend took.
    """
    backend = [call.integration_ms for call in calls if call.integration_ms is not None]
    if not backend:
        return []
    authorizer = [call.authorizer_ms for call in calls if call.authorizer_ms]
    gateway = [max(0.0, call.latency_ms - (call.integration_ms or 0) - (call.authorizer_ms or 0))
               for call in calls if call.latency_ms is not None and call.integration_ms is not None]
    parts = [("authorizer", authorizer), ("backend", backend), ("API Gateway", gateway)]
    total = sum(sum(values) for _, values in parts) or 1.0
    return [TimePart(name, _percentile(values, 0.5) or 0.0, sum(values) / total) for name, values in parts if values]


def _limit_verdict(api: Api, limited: list[Call], median_ms: float) -> TimingVerdict:
    routes = sorted({call.route_key for call in limited})
    where = f"all on {routes[0]}" if len(routes) == 1 else f"on {_plural(len(routes), 'route')}"
    waits = _duration(max(_route_waits(api, route) for route in routes) / 1000)
    return TimingVerdict(f"{_plural(len(limited), 'call')} ran into the {waits} limit, {where}",
                         f"API Gateway gave each caller a 504 after {waits} while the backend kept going. Half of all "
                         f"calls answer within {_duration(median_ms / 1000)}.", "bad")


def timing_verdict(api: Api, calls: list[Call], window: str) -> TimingVerdict:
    """
    The Performance tab's answer: nothing to read, calls that ran into the limit (bad), the slowest 5% close to it
    (warn), else how fast half and 95% of calls answer (ok).
    """
    times = [call.latency_ms for call in calls if call.latency_ms is not None]
    if not times:
        return TimingVerdict(f"No call to time in {window}", "The access log recorded no call with its latency.", "")
    median, p95 = _percentile(times, 0.5) or 0.0, _percentile(times, 0.95) or 0.0
    limited = at_limit(api, calls)
    if limited:
        return _limit_verdict(api, limited, median)
    detail = (f"Half answer within {_duration(median / 1000)}, and API Gateway waits "
              f"{_duration(api.max_timeout_ms / 1000)} at most.")
    if p95 >= SLOW_SHARE * api.max_timeout_ms:
        return TimingVerdict(f"5% of calls take {_duration(p95 / 1000)} or more, close to the "
                             f"{_duration(api.max_timeout_ms / 1000)} limit", detail, "warn")
    return TimingVerdict(f"95% of calls answer within {_duration(p95 / 1000)}", detail, "ok")


def timing_findings(report: ApiReport, calls: list[Call]) -> list[tuple[str, str]]:
    """
    What's slow: the API close to its limit by CloudWatch, the routes that run out of time by the access log (or
    CloudWatch's per-route numbers), and Lambda functions whose timeout outlasts the wait.
    """
    api = report.api
    numbers = report.route_numbers or route_numbers_from_calls(calls)
    slow = [pair for pair in route_findings(api, numbers) if RUNS_OUT in pair[1]]
    close = [pair for pair in numbers_findings(api, report.numbers) if CLOSE_TO_LIMIT in pair[1]]
    findings = slow + ([] if slow else close) + backend_timeout_findings(api, report.function_timeouts)
    return list(dict.fromkeys(findings))


def timing_passing(report: ApiReport, timings: list[RouteTiming], split: list[TimePart]) -> list[str]:
    """
    The checks the window passed, as short labels: routes nowhere near their limit, a quick authorizer and API
    Gateway, and no function outlasting the wait.
    """
    passed = [f"{timing.route} answers within {_duration((timing.p95_ms or 0) / 1000)}"
              for timing in timings if not timing.tone and timing.p95_ms is not None]
    medians = {part.part: part.median_ms for part in split}
    if "authorizer" in medians and medians["authorizer"] < QUICK_AUTHORIZER_MS:
        passed.append(f"The authorizer takes {medians['authorizer']:.0f} ms")
    if "API Gateway" in medians and medians["API Gateway"] < QUICK_GATEWAY_MS:
        passed.append(f"API Gateway itself adds {medians['API Gateway']:.0f} ms")
    functions = report.api.functions
    all_read = functions and len(report.function_timeouts) >= len(functions)
    if all_read and not backend_timeout_findings(report.api, report.function_timeouts):
        passed.append("No function outlasts the wait")
    return passed
