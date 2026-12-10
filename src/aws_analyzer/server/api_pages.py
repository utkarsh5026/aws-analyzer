"""
An API Gateway API's page as data (GET /api/apigateway/apis/<api>?stage=&days=), read once with
APIGatewayAnalyzer.report() and, when its stage keeps an access log, errors() over the last day, and turned into what
the page draws with the pure analysis in apigateway/analysis/overview.py:

    verdict   one sentence on whether it's failing its callers, the facts behind it and its tone (api_verdict)
    numbers   the strip: calls, the share that got a 5xx and a 4xx, how long the slowest 5% took against the limit,
              the cost a month
    daily     calls and 5xx a UTC day, for the chart
    routes    each route: who may call it, what it calls, its numbers and tone
    backends  what the routes call (Lambda functions, HTTP hosts, AWS services), a Lambda function that outlasts the
              wait marked
    causes    how calls failed in the access log's last day, server errors first
    findings  api_findings and error_findings, worst first; `passing`, the checks it passed
    cost      what it costs a month by part, and how each part was worked out

What it read is kept for PAGE_KEPT seconds per API, stage and window, so moving between the page's tabs reads nothing.
Nothing here sends a request to the API or changes it: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from .._kit.fmt import _utcnow
from ..apigateway.analysis import ApiVerdict, Backend, Cause, CostPart, RouteLine, api_overview, cost_parts
from ..apigateway.models import Api, ApiNumbers, ApiReport, ErrorReport
from .page_parts import PageFinding, page_findings
from .runner import ReportRunner

SERVICE = "apigateway"
PAGE_KEPT = 120
MOST_DAYS = 30
ERRORS_SINCE = "24h"


@dataclass
class PageApi:
    """
    Which API the page is about, and the stage it reads.
    """

    id: str
    name: str
    kind: str
    kind_label: str
    region: str
    endpoint_type: str
    description: str
    url: str
    stage: str
    stages: list[str]
    routes: int
    created: datetime | None


@dataclass
class PageNumbers:
    """
    The strip: what CloudWatch counted on the stage over the page's days (`unit`, calls or messages), the share that
    got a 5xx and a 4xx, the average and 95th percentile time against the limit API Gateway waits, and how much of
    the average its integration took.
    """

    unit: str
    requests: int
    errors_5xx: int
    errors_4xx: int
    rate_5xx: float
    rate_4xx: float
    latency_ms: float | None
    p95_ms: float | None
    integration_ms: float | None
    limit_ms: int


@dataclass
class ApiDay:
    """
    One UTC day ('2026-12-04'): calls and the 5xx among them.
    """

    day: str
    requests: int
    errors_5xx: int


@dataclass
class ApiPage:
    """
    The page (see the module's docstring).
    """

    api: PageApi
    days: int
    read_at: datetime
    verdict: ApiVerdict
    numbers: PageNumbers | None
    daily: list[ApiDay]
    routes: list[RouteLine]
    routes_from: str
    backends: list[Backend]
    causes: list[Cause]
    causes_from: str
    findings: list[PageFinding]
    passing: list[str]
    cost: list[CostPart]
    monthly: float
    notes: list[str] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


def _page_api(api: Api, report: ApiReport) -> PageApi:
    stage = report.stage
    return PageApi(api.id, api.name, api.kind, api.kind_label, api.region, api.endpoint_type, api.description,
                   api.url(stage.name) if stage else "", stage.name if stage else "",
                   [each.name for each in api.stages], len(api.routes), api.created)


def _page_numbers(api: Api, numbers: ApiNumbers | None) -> PageNumbers | None:
    if numbers is None:
        return None
    unit = "messages" if api.kind == "WEBSOCKET" else "calls"
    return PageNumbers(unit, numbers.requests, numbers.errors_5xx, numbers.errors_4xx, numbers.rate_5xx,
                       numbers.rate_4xx, numbers.latency_ms, numbers.p95_ms, numbers.integration_ms,
                       api.max_timeout_ms)


def _days(numbers: ApiNumbers | None, read_at: datetime) -> list[ApiDay]:
    """
    Each UTC day the numbers cover, the oldest first and today last, as CloudWatch's daily numbers are counted.
    """
    if numbers is None:
        return []
    today = read_at.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    first = today - timedelta(days=numbers.days - 1)
    return [ApiDay((first + timedelta(days=index)).date().isoformat(), requests, errors)
            for index, (requests, errors) in enumerate(zip(numbers.daily_requests, numbers.daily_5xx))]


def _notes(report: ApiReport, errors: ErrorReport | None) -> list[str]:
    notes = []
    if report.metrics_read:
        notes.append(f"Read {report.metrics_read:,} CloudWatch metrics for its numbers.")
    page = errors.page if errors is not None else None
    if page is not None and page.truncated:
        notes.append(f"Its access log held more than the newest {len(page.calls):,} lines of the last day: the causes "
                     "are from those.")
    return notes


def api_page(report: ApiReport, errors: ErrorReport | None, prices: dict[str, float], read_at: datetime,
             read_errors: dict[str, str]) -> ApiPage:
    """
    The page, from what was read (pure): the report, what its access log says failed (None when it keeps none or it
    couldn't be read), the prices, when it was read and the parts that couldn't be read.
    """
    overview = api_overview(report, errors, prices)
    api = report.api
    cost = cost_parts(api, report.numbers, prices)
    return ApiPage(
        api=_page_api(api, report), days=report.days, read_at=read_at, verdict=overview.verdict,
        numbers=_page_numbers(api, report.numbers), daily=_days(report.numbers, read_at), routes=overview.routes,
        routes_from=overview.routes_from, backends=overview.backends, causes=overview.causes,
        causes_from=overview.causes_from, findings=page_findings(overview.findings), passing=overview.passing,
        cost=cost, monthly=sum(part.monthly for part in cost), notes=_notes(report, errors),
        errors={**api.errors, **report.errors, **read_errors},
    )


@dataclass
class _Kept:
    page: ApiPage
    read_at: float


class ApiPages:
    """
    The page's reads, on the service's analyzer (ReportRunner.core): each API's page kept for PAGE_KEPT seconds, one
    read at a time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[str, str, int], _Kept] = {}
        self._lock = threading.Lock()

    def page(self, name: str, *, stage: str = "", days: int = 7, refresh: bool = False) -> ApiPage:
        """
        One API's page over the last `days` days (1 to MOST_DAYS) on a stage (its main one when ''), from what's
        kept unless it's older than PAGE_KEPT or `refresh`.
        """
        if not 1 <= days <= MOST_DAYS:
            raise ValueError(f"days must be from 1 to {MOST_DAYS}, not {days}.")
        key = (name, stage, days)
        with self._lock:
            kept = self._kept.get(key)
            if kept is not None and not refresh and time.monotonic() - kept.read_at < PAGE_KEPT:
                return kept.page
            page = self._read(name, stage, days)
            self._kept[key] = _Kept(page, time.monotonic())
            return page

    def _read(self, name: str, stage: str, days: int) -> ApiPage:
        core = self.runner.core(SERVICE)
        report = core.report(name, stage=stage or None, days=days)
        errors, read_errors = self._errors(core, report)
        return api_page(report, errors, core.prices, _utcnow(), read_errors)

    def _errors(self, core: Any, report: ApiReport) -> tuple[ErrorReport | None, dict[str, str]]:
        """
        What the stage's access log says failed in the last day, or None, with the error code when it couldn't be
        read ('access log' -> code).
        """
        stage = report.stage
        if stage is None or not stage.has_access_log:
            return None, {}
        try:
            return core.errors(report.api.id, stage=stage.name, since=ERRORS_SINCE), {}
        except ClientError as exc:
            return None, {"access log": _error_code(exc)}
        except BotoCoreError as exc:
            return None, {"access log": type(exc).__name__}
