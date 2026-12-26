"""
An API Gateway API's page's other tabs as data, each from ApiReads (api_reads.py: the report and the access log,
read once and shared with the Overview) and the pure analysis in apigateway/analysis/:

    GET /api/apigateway/api-tabs/errors/<api>?stage=&since=24h       ErrorsTab: why calls failed (failures.py)
    GET /api/apigateway/api-tabs/performance/<api>?stage=&since=24h  PerformanceTab: how long they take (timing.py)
    GET /api/apigateway/api-tabs/calls/<api>?stage=&since=24h        CallsTab: every call the access log recorded
    GET /api/apigateway/api-tabs/routes/<api>?stage=                 RoutesTab: who may call what (routing.py)
    GET /api/apigateway/api-tabs/stages/<api>                        StagesTab: the stages side by side (stages.py)

Nothing here sends a request to the API or changes it: every fix is a command to copy.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .._kit.fmt import _utcnow
from ..apigateway.analysis import (
    CallSlice, ErrorsVerdict, FailureCase, Guard, RouteCard, RoutesVerdict, RouteTiming, StageFix, StageLog, StageRow,
    StagesVerdict, TimePart, TimingVerdict, api_overview, call_slices, curl_lines, errors_passing, errors_verdict,
    failure_cases, guards, log_fields, route_cards, route_numbers_from_calls, route_timings, routes_findings, routes_passing, routes_verdict, stage_fixes,
    stage_rows, stages_passing, stages_verdict, status_words, time_split, timing_findings, timing_passing,
    timing_verdict, window_words,
)
from ..apigateway.analysis.access_log import _percentile, missing_fields, read_format
from ..apigateway.analysis.failure_answers import failing_answers
from ..apigateway.analysis.findings import _waits_ms, error_findings
from ..apigateway.analysis.timing import is_at_limit
from ..apigateway.models import Api, ApiReport, Call, ErrorReport
from .api_reads import ApiReads, LogRead
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings

WINDOW_DAYS = 7


@dataclass(frozen=True)
class Window:
    """
    The stage a tab reads ('' for the API's main one) and the time its log is read over: since ('24h', or a moment)
    and until ('' for now).
    """

    stage: str = ""
    since: str = "24h"
    until: str = ""


@dataclass
class TabApi:
    """
    Which API and stage a tab is about, and the window its log was read over.
    """

    id: str
    name: str
    kind: str
    region: str
    stage: str
    stages: list[str]
    limit_ms: int
    log_group: str
    since: datetime | None
    until: datetime | None
    window: str


@dataclass
class LogState:
    """
    Whether the access log could be read: 'read', 'none' (the stage keeps none), 'refused' (with the code), and
    whether it held more lines than were read.
    """

    state: str
    code: str = ""
    truncated: bool = False
    calls: int = 0
    missing: list[str] = field(default_factory=list)


@dataclass
class ErrorsTab:
    """
    The Errors tab: its verdict, the numbers of its strip (failed, server errors, refused, by status), the calls a
    slice at a time, each way calls failed, CloudWatch's counts over the window, the findings, the checks passed and
    what Nim answers when calls failed (apigateway/analysis/failure_answers.py).
    """

    api: TabApi
    log: LogState
    verdict: ErrorsVerdict
    calls: int
    failed: int
    server_errors: int
    refused: int
    server_words: str
    refused_words: str
    slice_minutes: int
    slices: list[CallSlice]
    cases: list[FailureCase]
    cloudwatch_5xx: int | None
    cloudwatch_4xx: int | None
    findings: list[PageFinding]
    passing: list[str]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)
    answers: list[PageAnswer] = field(default_factory=list)


@dataclass
class TimedCall:
    """
    One call as the Performance chart draws it: when, how long it took, its status and route, and whether it ran into
    the limit.
    """

    time: datetime
    latency_ms: float
    status: int | None
    route: str
    at_limit: bool


@dataclass
class PerformanceTab:
    """
    The Performance tab: its verdict, the strip (median and 95th percentile from the log, CloudWatch's 95th
    percentile over WINDOW_DAYS, calls at the limit, the backend's share of the time, the authorizer's median), every
    call timed, each route's spread, where the time goes, the findings and the checks passed.
    """

    api: TabApi
    log: LogState
    verdict: TimingVerdict
    median_ms: float | None
    p95_ms: float | None
    cloudwatch_p95_ms: float | None
    at_limit: int
    backend_share: float | None
    authorizer_ms: float | None
    calls: list[TimedCall]
    routes: list[RouteTiming]
    split: list[TimePart]
    findings: list[PageFinding]
    passing: list[str]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class ListedCall:
    """
    One call as the Calls tab lists it: what the access log recorded, how long API Gateway waits for its route, the
    Lambda function behind it, and why it failed in a few words.
    """

    time: datetime
    request_id: str
    method: str
    path: str
    route: str
    status: int | None
    latency_ms: float | None
    integration_ms: float | None
    authorizer_ms: float | None
    why: str
    lambda_request: str
    ip: str
    user: str
    waits_ms: int
    function: str
    at_limit: bool


@dataclass
class CallsTab:
    """
    The Calls tab: every call the access log recorded in the window, newest first, and the command that calls each
    route.
    """

    api: TabApi
    log: LogState
    calls: list[ListedCall]
    commands: dict[str, str]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class RoutesTab:
    """
    The Routes tab: its verdict, each route as a card, who may call what, the findings and the checks passed, and
    where the routes' numbers come from.
    """

    api: TabApi
    verdict: RoutesVerdict
    routes: list[RouteCard]
    routes_from: str
    guards: list[Guard]
    open_routes: int
    findings: list[PageFinding]
    passing: list[str]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class StagesTab:
    """
    The Stages tab: its verdict, the stages side by side, what to change on each with its command, what each
    access log records, and the checks passed.
    """

    api: TabApi
    verdict: StagesVerdict
    stages: list[str]
    rows: list[StageRow]
    fixes: list[StageFix]
    logs: list[StageLog]
    passing: list[str]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


def _tab_api(report: ApiReport, log: ErrorReport | None) -> TabApi:
    api, stage = report.api, report.stage
    page = log.page if log is not None else None
    since = page.since if page is not None else None
    until = page.until if page is not None else None
    window = window_words(since, until) if since is not None and until is not None else ""
    return TabApi(api.id, api.name, api.kind, api.region, stage.name if stage else "",
                  [each.name for each in api.stages], api.max_timeout_ms, stage.access_log_group if stage else "",
                  since, until, window)


def _log_state(report: ApiReport, read: LogRead) -> LogState:
    stage = report.stage
    if stage is None or not stage.has_access_log:
        return LogState("none")
    if read.report is None or read.report.page is None:
        return LogState("refused", code=read.errors.get("access log", ""))
    page = read.report.page
    return LogState("read", truncated=page.truncated, calls=len(page.calls),
                    missing=missing_fields(read_format(stage.access_log_format)))


def _calls(read: LogRead) -> list[Call]:
    page = read.report.page if read.report is not None else None
    return page.calls if page is not None else []


def errors_tab(report: ApiReport, read: LogRead, read_at: datetime) -> ErrorsTab:
    """
    The Errors tab from the report and what the access log said (pure).
    """
    api = report.api
    log = read.report or ErrorReport(api, report.stage, since=read_at, numbers=report.numbers)
    calls = _calls(read)
    cases = failure_cases(api, calls, log.groups)
    tab_api = _tab_api(report, read.report)
    window = tab_api.window or f"the last {WINDOW_DAYS} days"
    failed = [call for call in calls if call.failed]
    server = sum((call.status or 0) >= 500 for call in failed)
    server_words, refused_words = status_words(failed)
    since, until = tab_api.since, tab_api.until
    slices = call_slices(calls, since, until) if since is not None and until is not None else []
    numbers = log.numbers
    return ErrorsTab(
        api=tab_api, log=_log_state(report, read), verdict=errors_verdict(log, cases, window), calls=len(calls),
        failed=len(failed), server_errors=server, refused=len(failed) - server, server_words=server_words,
        refused_words=refused_words, slice_minutes=_slice_minutes(slices), slices=slices, cases=cases,
        cloudwatch_5xx=numbers.errors_5xx if numbers else None, cloudwatch_4xx=numbers.errors_4xx if numbers else None,
        findings=page_findings(error_findings(log)), passing=errors_passing(log, cases), read_at=read_at,
        errors={**report.errors, **log.errors, **read.errors}, answers=page_answers(failing_answers(log, numbers)),
    )


def _slice_minutes(slices: list[CallSlice]) -> int:
    if len(slices) < 2:
        return 60
    return round((slices[1].start - slices[0].start).total_seconds() / 60)


def _median(values: list[float]) -> float | None:
    return _percentile(values, 0.5)


def performance_tab(report: ApiReport, read: LogRead, read_at: datetime) -> PerformanceTab:
    """
    The Performance tab from the report and what the access log said (pure).
    """
    api = report.api
    calls = _calls(read)
    timed = [call for call in calls if call.latency_ms is not None]
    times = [call.latency_ms or 0.0 for call in timed]
    tab_api = _tab_api(report, read.report)
    split = time_split(calls)
    routes = route_timings(api, calls, report.function_timeouts)
    backend = next((part.share for part in split if part.part == "backend"), None)
    authorizer = next((part.median_ms for part in split if part.part == "authorizer"), None)
    return PerformanceTab(
        api=tab_api, log=_log_state(report, read), verdict=timing_verdict(api, calls, tab_api.window or "the window"),
        median_ms=_median(times), p95_ms=_percentile(times, 0.95),
        cloudwatch_p95_ms=report.numbers.p95_ms if report.numbers else None,
        at_limit=sum(is_at_limit(api, call) for call in calls), backend_share=backend, authorizer_ms=authorizer,
        calls=[TimedCall(call.time, call.latency_ms or 0.0, call.status, call.route_key, is_at_limit(api, call))
               for call in timed],
        routes=routes, split=split, findings=page_findings(timing_findings(report, calls)),
        passing=timing_passing(report, routes, split), read_at=read_at, errors={**report.errors, **read.errors},
    )


def _listed(api: Api, call: Call) -> ListedCall:
    route = api.route(call.route_key)
    function = route.integration.function if route is not None and route.integration is not None else ""
    waits = _waits_ms(api, route) if route is not None else api.max_timeout_ms
    return ListedCall(call.time, call.request_id, call.method, call.path, call.route_key, call.status,
                      call.latency_ms, call.integration_ms, call.authorizer_ms, call.why, call.lambda_request, call.ip,
                      call.user, waits, function, is_at_limit(api, call))


def calls_tab(report: ApiReport, read: LogRead, read_at: datetime) -> CallsTab:
    """
    The Calls tab from the report and what the access log said (pure).
    """
    api = report.api
    stage = report.stage.name if report.stage else None
    commands = {route.key: route_card_command(api, route.key, stage) for route in api.routes}
    return CallsTab(_tab_api(report, read.report), _log_state(report, read),
                    [_listed(api, call) for call in _calls(read)], commands, read_at,
                    {**report.errors, **read.errors})


def route_card_command(api: Api, key: str, stage: str | None) -> str:
    """
    The command that calls one route on a stage, each option on its line.
    """
    route = api.route(key)
    return curl_lines(api, route, stage) if route is not None else ""


def routes_tab(report: ApiReport, read: LogRead, prices: dict[str, float], read_at: datetime) -> RoutesTab:
    """
    The Routes tab from the report and what the access log said (pure): the routes' numbers are the Overview's.
    """
    api = report.api
    overview = api_overview(report, read.report, prices)
    stage = report.stage.name if report.stage else None
    numbers = report.route_numbers
    if not numbers and read.report is not None and read.report.page is not None:
        numbers = route_numbers_from_calls(read.report.page.calls)
    return RoutesTab(
        api=_tab_api(report, read.report), verdict=routes_verdict(api, overview.routes),
        routes=route_cards(api, overview.routes, stage), routes_from=overview.routes_from, guards=guards(api),
        open_routes=len(api.open_routes), findings=page_findings(routes_findings(report, numbers)),
        passing=routes_passing(api, overview.routes), read_at=read_at, errors={**api.errors, **read.errors},
    )


def stages_tab(report: ApiReport, read_at: datetime) -> StagesTab:
    """
    The Stages tab from the report (pure): every stage of its API, whichever the report is about.
    """
    api = report.api
    fixes = stage_fixes(api)
    logs = [found for found in (log_fields(stage) for stage in api.stages) if found is not None]
    return StagesTab(_tab_api(report, None), stages_verdict(api, fixes), [stage.name for stage in api.stages],
                     stage_rows(api), fixes, logs, stages_passing(api), read_at, dict(api.errors))


class ApiTabs:
    """
    The tabs' reads, through ApiReads (shared with the Overview).
    """

    def __init__(self, reads: ApiReads) -> None:
        self.reads = reads

    def _both(self, name: str, window: Window, refresh: bool) -> tuple[ApiReport, LogRead]:
        report = self.reads.report(name, stage=window.stage, days=WINDOW_DAYS, refresh=refresh)
        log = self.reads.log(report, since=window.since or "24h", until=window.until, refresh=refresh)
        return report, log

    def errors(self, name: str, window: Window, *, refresh: bool = False) -> ErrorsTab:
        report, read = self._both(name, window, refresh)
        return errors_tab(report, read, _utcnow())

    def performance(self, name: str, window: Window, *, refresh: bool = False) -> PerformanceTab:
        report, read = self._both(name, window, refresh)
        return performance_tab(report, read, _utcnow())

    def calls(self, name: str, window: Window, *, refresh: bool = False) -> CallsTab:
        report, read = self._both(name, window, refresh)
        return calls_tab(report, read, _utcnow())

    def routes(self, name: str, *, stage: str = "", refresh: bool = False) -> RoutesTab:
        report, read = self._both(name, Window(stage), refresh)
        return routes_tab(report, read, self.reads.core().prices, _utcnow())

    def stages(self, name: str, *, refresh: bool = False) -> StagesTab:
        report = self.reads.report(name, days=WINDOW_DAYS, refresh=refresh)
        return stages_tab(report, _utcnow())
