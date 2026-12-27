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
    gates     how many of the log's calls stopped at each of the six gates
    answers   what Nim says when asked: why its calls fail and whether that's serious, when enough do
              (apigateway/analysis/failure_answers.py), and where they stop (answers.py)
    cost      what it costs a month by part, and how each part was worked out

What it read is kept by ApiReads (api_reads.py) for READ_KEPT seconds, so moving between the page's tabs reads nothing.
Nothing here sends a request to the API (api_checks.py's Test tab does, when asked) or changes it: every fix is a
command to copy.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from .._kit.days import day_end, is_past
from .._kit.fmt import _utcnow
from ..apigateway.analysis import ApiVerdict, Backend, Cause, CostPart, RouteLine, api_overview, cost_parts
from ..apigateway.analysis.answers import gate_answers
from ..apigateway.analysis.failure_answers import failing_answers
from ..apigateway.analysis.gates import GateStep, gate_counts, gates_sentence
from ..apigateway.analysis.listing import is_failing, refuses_callers
from ..apigateway.models import Api, ApiNumbers, ApiReport, ErrorReport
from .api_reads import ApiReads
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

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
    until: date | None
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
    gates: list[GateStep] = field(default_factory=list)
    gates_say: str = ""
    answers: list[PageAnswer] = field(default_factory=list)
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
    Each UTC day the numbers cover, the oldest first, as CloudWatch's daily numbers are counted.
    """
    if numbers is None:
        return []
    first = day_end(numbers.until, read_at) - timedelta(days=numbers.days)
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


def _answers(report: ApiReport, errors: ErrorReport | None, read_at: datetime) -> list[PageAnswer]:
    if not is_failing(report.numbers) and not refuses_callers(report.numbers):
        return []
    log = errors or ErrorReport(report.api, report.stage, since=read_at, numbers=report.numbers)
    return page_answers(failing_answers(log, report.numbers))


def api_page(report: ApiReport, errors: ErrorReport | None, prices: dict[str, float], read_at: datetime,
             read_errors: dict[str, str]) -> ApiPage:
    """
    The page, from what was read (pure): the report, what its access log says failed (None when it keeps none or it
    couldn't be read), the prices, when it was read and the parts that couldn't be read.
    """
    overview = api_overview(report, errors, prices)
    api = report.api
    cost = cost_parts(api, report.numbers, prices)
    calls = errors.page.calls if errors is not None and errors.page is not None else []
    steps = gate_counts(calls, report.stage)
    return ApiPage(
        api=_page_api(api, report), days=report.days, until=report.until, read_at=read_at, verdict=overview.verdict,
        numbers=_page_numbers(api, report.numbers), daily=_days(report.numbers, read_at), routes=overview.routes,
        routes_from=overview.routes_from, backends=overview.backends, causes=overview.causes,
        causes_from=overview.causes_from, findings=page_findings(overview.findings), passing=overview.passing,
        cost=cost, monthly=sum(part.monthly for part in cost), notes=_notes(report, errors),
        gates=steps if calls else [], gates_say=gates_sentence(steps, len(calls)) if calls else "",
        answers=_answers(report, errors, read_at) + page_answers(gate_answers(steps, calls)),
        errors={**api.errors, **report.errors, **read_errors},
    )


def log_window(until: date | None) -> dict[str, str]:
    """
    Which of the access log goes beside the numbers: the last ERRORS_SINCE, or the last day of a window that's over.
    """
    if not is_past(until):
        return {"since": ERRORS_SINCE}
    end = day_end(until)
    return {"since": (end - timedelta(days=1)).isoformat(), "until": end.isoformat()}


class ApiPages:
    """
    The page's reads, through ApiReads (kept READ_KEPT seconds there, so its tabs share them).
    """

    def __init__(self, runner: ReportRunner, reads: ApiReads | None = None) -> None:
        self.runner = runner
        self.reads = reads or ApiReads(runner)

    def page(self, name: str, *, stage: str = "", days: int = 7, until: date | None = None,
             refresh: bool = False) -> ApiPage:
        """
        One API's page over the last `days` days (1 to MOST_DAYS), or those up to the day `until`, on a stage (its
        main one when ''), from what's kept unless it's older than READ_KEPT or `refresh`.
        """
        report = self.reads.report(name, stage=stage, days=days, until=until, refresh=refresh)
        log = self.reads.log(report, **log_window(until), refresh=refresh)
        return api_page(report, log.report, self.reads.core().prices, _utcnow(), log.errors)
