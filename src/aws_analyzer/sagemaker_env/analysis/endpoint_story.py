"""
Endpoints told for the web page: each as a line with its requests a day, how it stands and what it costs, the totals,
and the verdict.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from ..._kit.days import day_end, is_past, last_days
from ..._kit.fmt import _plural, _utcnow, human_money

from ..models import EndpointReport, EndpointUse
from ..prices import SAGEMAKER_PRICES
from .common import TabVerdict
from .endpoints import SERVER_ERROR_SHARE, endpoint_monthly, is_idle, is_stale
from .notebooks import stop_command


@dataclass
class DayCount:
    """
    A UTC day and how many requests it had.
    """

    day: str
    count: float


@dataclass
class EndpointLine:
    """
    An endpoint on a line: how it stands ('Idle', 'Quiet lately', 'Failing', 'In use', 'Serverless', 'Traffic unknown')
    with its tone, its instances, price, traffic and failures, its requests on each day of the window, and the commands
    that delete it and bring it back.
    """

    name: str
    status: str
    state: str
    tone: str
    instances: str
    created: datetime | None
    monthly: float | None
    is_serverless: bool
    requests: float | None
    failed: float | None
    failed_share: float
    last_called: datetime | None
    daily: list[DayCount]
    can_go: bool
    delete: str
    bring_back: str


@dataclass
class EndpointTotals:
    """
    The endpoints in numbers: how many, what they cost a month, the ones nobody calls, and the requests and failures.
    """

    endpoints: int
    monthly: float
    idle: int
    idle_monthly: float
    requests: float
    failed: float
    unpriced: int


@dataclass
class EndpointStory:
    """
    The Endpoints tab: its verdict, each endpoint (problems first) and the totals.
    """

    verdict: TabVerdict
    endpoints: list[EndpointLine] = field(default_factory=list)
    totals: EndpointTotals | None = None


def _state(use: EndpointUse, now: datetime, until: date | None) -> tuple[str, str]:
    """
    How an endpoint stands and its tone. A window that's over says what happened then: whether it can go now is only
    known from one that reaches today.
    """
    if use.endpoint.serverless:
        return "Serverless", ""
    if use.requests is None:
        return "Traffic unknown", ""
    is_over = is_past(until, now)
    if not is_over and is_idle(use, now):
        return "Idle", "warn"
    if not is_over and is_stale(use, now):
        return "Quiet lately", "warn"
    if use.requests and (use.server_errors or 0) / use.requests >= SERVER_ERROR_SHARE:
        return "Failing", "bad"
    if use.requests:
        return ("Was in use" if is_over else "In use"), "ok"
    return ("Not called then" if is_over else "New"), ""


def _daily(use: EndpointUse, days: int, until: date | None, now: datetime) -> list[DayCount]:
    if use.requests is None or use.endpoint.serverless:
        return []
    counts: dict[str, float] = {}
    for moment, count in use.daily.items():
        day = moment.strftime("%Y-%m-%d")
        counts[day] = counts.get(day, 0.0) + count
    end = day_end(until, now)
    window = [(end - timedelta(days=back)).strftime("%Y-%m-%d") for back in range(days, 0, -1)]
    return [DayCount(day, counts.get(day, 0.0)) for day in window]


def endpoint_line(use: EndpointUse, days: int, prices: dict[str, float], now: datetime,
                  until: date | None = None) -> EndpointLine:
    """
    One endpoint on a line, over `days` days up to `until` (today when None).
    """
    b = use.endpoint
    state, tone = _state(use, now, until)
    bring_back = (f"aws sagemaker create-endpoint --endpoint-name {b.name} --endpoint-config-name {b.config}"
                  if b.config else "")
    return EndpointLine(
        name=b.name, status=b.status, state=state, tone=tone, instances=b.instance_label, created=b.since,
        monthly=endpoint_monthly(use, prices), is_serverless=b.serverless,
        requests=None if b.serverless else use.requests, failed=None if b.serverless else use.server_errors,
        failed_share=(use.server_errors or 0) / use.requests if use.requests else 0.0, last_called=use.last_called,
        daily=_daily(use, days, until, now), can_go=tone == "warn", delete=stop_command(b), bring_back=bring_back)


def _endpoint_totals(lines: list[EndpointLine]) -> EndpointTotals:
    idle = [line for line in lines if line.can_go]
    return EndpointTotals(
        endpoints=len(lines), monthly=sum(line.monthly or 0 for line in lines), idle=len(idle),
        idle_monthly=sum(line.monthly or 0 for line in idle), requests=sum(line.requests or 0 for line in lines),
        failed=sum(line.failed or 0 for line in lines), unpriced=sum(line.monthly is None for line in lines))


def _idle_verdict(idle: list[EndpointLine], totals: EndpointTotals, days: int, others: str) -> TabVerdict:
    cost = f"{human_money(totals.idle_monthly)} a month"
    if len(idle) > 1:
        names = ", ".join(line.name for line in idle)
        return TabVerdict(f"{len(idle)} endpoints nobody calls cost {cost}.", f"{names} · {others}", "warn")
    line = idle[0]
    since = f"nobody has called it in {days} days" if line.state == "Idle" else "nobody has called it lately"
    return TabVerdict(f"{line.name} costs {cost}, and {since}.", others, "warn")


def _endpoint_verdict(report: EndpointReport, lines: list[EndpointLine], totals: EndpointTotals) -> TabVerdict:
    if "endpoints" in report.errors:
        return TabVerdict("The endpoints couldn't be read.")
    if not lines:
        return TabVerdict("There are no endpoints here, so nothing to pay for.")
    if "metrics" in report.errors:
        return TabVerdict(f"{_plural(len(lines), 'endpoint')} in service, but the traffic couldn't be read.",
                          f"{human_money(totals.monthly)} a month if left on")
    idle = [line for line in lines if line.can_go]
    failing = [line for line in lines if line.tone == "bad"]
    kept = "deleting an endpoint keeps its model and its configuration"
    if failing and not idle:
        first = failing[0]
        return TabVerdict(f"{first.failed_share:.1%} of {first.name}'s requests fail.",
                          f"{first.failed:,.0f} answered with a 5xx error · its container log says why", "bad")
    if is_past(report.until):
        called = sum(bool(line.requests) for line in lines)
        return TabVerdict(f"{_plural(called, 'endpoint')} got {totals.requests:,.0f} requests in "
                          f"{last_days(report.days, report.until)}.", "Pick a window up to today to see what can go",
                          "ok" if called else "")
    if not idle:
        used = "is in use" if len(lines) == 1 else "are all in use"
        return TabVerdict(f"{_plural(len(lines), 'endpoint')} {used}.", f"{human_money(totals.monthly)} a month", "ok")
    others = f"{', '.join(line.name for line in failing)} fails some requests · {kept}" if failing else kept
    return _idle_verdict(idle, totals, report.days, others)


def endpoint_story(report: EndpointReport, prices: dict[str, float] | None = None,
                   now: datetime | None = None) -> EndpointStory:
    """
    endpoints()'s report as the page tells it, the endpoints that need a look first, then the dearest.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    now = now or _utcnow()
    lines = [endpoint_line(use, report.days, prices, now, report.until) for use in report.endpoints]
    place = {"bad": 0, "warn": 1}
    lines.sort(key=lambda line: (place.get(line.tone, 2), -(line.monthly or 0), line.name))
    totals = _endpoint_totals(lines)
    return EndpointStory(_endpoint_verdict(report, lines, totals), lines, totals)
