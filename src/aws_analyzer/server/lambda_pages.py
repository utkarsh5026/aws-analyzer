"""
What a Lambda function's page shows, as the analyzer's own data rather than a drawn report: the page draws it with its
components, so it can filter, group, zoom and link what it holds without asking again. Each answer is a dataclass the
routes turn into JSON (`page_json`: times ISO UTC, as `ReportData.to_json()` writes them), and reads nothing the
notebook's reports don't:

    function_page  describe(): its settings, what calls it and where its results go, CloudWatch's last `days` days,
                   what it costs a month (an estimate, at the analyzer's prices) and its findings
    errors_page    errors(): each cause with when each of its lines was logged, whether it's new, still failing or
                   stopped, what it means and what to do, and where it fails in the code; the chart's columns, the
                   verdict, what happened to the failed events, and the versions published (for the deploys a chart
                   marks)
    run_page       log_events(request_id=): one run's lines, START to REPORT
    source_page    code(file=): a few lines of the package around one line, the one a cause fails at

A finding, a cause's step or a note comes as its parts (`_prose_parts`: text, money, and calls with their action), so
the page shows a call as code to run or copy and never reads Python. Environment variable values never reach a page:
`Function.raw` (the configuration with them hidden) and the package's download link are left out.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.blockjson import _finding_json, _prose_parts
from .._kit.datasets import json_value
from .._kit.errors import _error_code
from .._kit.fmt import _utcnow
from .._kit.text import _clip

from ..lambda_functions.analysis.causes import (
    CauseCase, ChartColumns, Verdict, cause_cases, chart_columns, errors_verdict, failure_pattern,
)
from ..lambda_functions.analysis.cost import function_monthly_cost
from ..lambda_functions.analysis.errors import cause_search, error_findings, failing_frame, window_findings
from ..lambda_functions.analysis.fates import fate_findings
from ..lambda_functions.analysis.findings import function_findings
from ..lambda_functions.analysis.functions import runtime_status
from ..lambda_functions.analysis.limits import connection_limits, limit_findings
from ..lambda_functions.analysis.logs import LogRun, line_level, readable_line, split_runs
from ..lambda_functions.analyzer import LambdaAnalyzer
from ..lambda_functions.models import ErrorReport, Function, FunctionDetail, LogEvent

EXAMPLE_CHARS = 4_000
LINE_CHARS = 2_000
SOURCE_AROUND = 8
MOST_SOURCE_AROUND = 40
RUN_LOOKS_BACK = "24h"
HIDDEN_FIELDS = ("raw", "code_location")


@dataclass(frozen=True)
class FunctionRef:
    """
    The function a page is about: a name, 'name:alias', an ARN or a console link, and the region to look in (None:
    the analyzer's, or where the name was seen).
    """

    name: str
    region: str | None = None


class PageProblem(LookupError):
    """
    A page that can't be drawn from what was asked: a run that isn't in the logs read, a file with no text to show.
    The message says which, in words for the page.
    """


@dataclass
class PageFinding:
    """
    A finding as the page draws it: its level, its headline and points as parts, and the calls it names.
    """

    level: str
    message: str
    headline: list[dict[str, Any]]
    points: list[list[dict[str, Any]]]
    actions: list[dict[str, Any]]


@dataclass
class FunctionPage:
    """
    A function's page: its configuration (environment values and the package link left out), where its runtime
    stands, what calls it and where its results go, how what's connected limits it, CloudWatch's numbers, what it
    costs a month by part (USD, an estimate), its findings worst first, and the sections that couldn't be read.
    """

    function: dict[str, Any]
    runtime: dict[str, Any]
    detail: dict[str, Any]
    limits: list[dict[str, Any]]
    metrics: dict[str, Any] | None
    monthly_cost: dict[str, float]
    findings: list[PageFinding]
    days: int
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class PageCause:
    """
    One cause of errors: its kind, message (numbers and IDs blanked out) and a full example, how many lines and when
    (every line's time, for the page's lanes), the versions and runs that logged it, whether it's new, still failing
    or stopped, what it means and the steps as parts, where it fails in the code, and what to search the logs for to
    find its runs.
    """

    kind: str
    message: str
    example: str
    count: int
    first: datetime
    last: datetime
    times: list[datetime]
    versions: list[str]
    request_ids: list[str]
    state: str
    state_says: str
    means: list[dict[str, Any]]
    steps: list[list[dict[str, Any]]]
    frame: dict[str, Any] | None
    search: str


@dataclass
class PageLine:
    """
    A log line as the page lists it: when, which run and stream, the line as written, the line made readable (a
    REPORT line summed up, JSON as its message) and its level ('error', 'report', 'platform', ...).
    """

    time: datetime
    request_id: str | None
    stream: str
    message: str
    line: str
    level: str
    matched: bool = False


@dataclass
class ErrorsPage:
    """
    A function's errors from `since` to `until`: the verdict, each cause (still failing first), the chart's columns
    (CloudWatch's periods with calls and failed calls, and each cause's lines in them, in the order of `causes`) and
    the sentence that reads them, the newest error lines, what happened to the failed events, the findings that
    aren't a cause's own, the versions published (their times are deploys), and how much was read: `truncated` when
    the read stopped at its limit, back to `covered_from`.
    """

    function: dict[str, Any]
    since: datetime
    until: datetime
    verdict: Verdict
    causes: list[PageCause]
    chart: ChartColumns
    pattern: str
    newest: list[PageLine]
    fates: list[dict[str, Any]]
    findings: list[PageFinding]
    metrics: dict[str, Any] | None
    versions: list[dict[str, Any]]
    errors_found: int
    truncated: bool
    covered_from: datetime | None
    errors: dict[str, str] = field(default_factory=dict)
    fate_errors: dict[str, str] = field(default_factory=dict)


@dataclass
class RunPage:
    """
    One run: its request ID and stream, every line it logged (START to REPORT, the start-up lines before START on a
    cold start), what its REPORT line says (run time, memory, cold start; None when it hasn't ended), and the lines
    that report an error.
    """

    function: str
    request_id: str
    stream: str
    lines: list[PageLine]
    report: dict[str, Any] | None
    failed_lines: int


@dataclass
class SourceLine:
    """
    One line of a source file and its number.
    """

    number: int
    text: str


@dataclass
class SourcePage:
    """
    The lines of a package's file from `start` to `end` around `line`, how many lines the file has, and the file
    Lambda loads the handler from.
    """

    function: str
    file: str
    line: int
    start: int
    end: int
    lines: list[SourceLine]
    handler_file: str | None
    total_lines: int


def page_json(page: Any) -> dict[str, Any]:
    """
    A page as the API answers it: its dataclass as JSON, times ISO UTC.
    """
    return json_value(asdict(page))


def _function_json(fn: Function) -> dict[str, Any]:
    shown = asdict(fn)
    for name in HIDDEN_FIELDS:
        shown.pop(name, None)
    return shown


def _findings(pairs: list[tuple[str, str]]) -> list[PageFinding]:
    """
    Findings worst first, each as the page draws it.
    """
    ordered = sorted(pairs, key=lambda pair: pair[0] != "warn")
    return [PageFinding(**_finding_json(level, message)) for level, message in ordered]


def _detail_json(detail: FunctionDetail) -> dict[str, Any]:
    """
    What describe() read beside the function's own settings: its triggers, URL, asynchronous settings, versions,
    aliases, provisioned concurrency, log group and runtime updates, its SQS triggers' queues, and what waits for it.
    The resource policy comes as what it allows (the triggers), not as its document.
    """
    shown = asdict(detail)
    for name in ("function", "metrics", "errors", "policy"):
        shown.pop(name, None)
    return shown


def function_page(core: LambdaAnalyzer, ref: FunctionRef, *, days: int = 30) -> FunctionPage:
    """
    A function's page, from describe() and the pure analysis function_info() draws.
    """
    detail = core.describe(ref.name, region=ref.region, days=days)
    fn, metrics = detail.function, detail.metrics
    now = _utcnow()
    limits = connection_limits(detail, detail.queues)
    found = function_findings(fn, metrics, detail, prices=core.prices, now=now) + limit_findings(limits)
    status = runtime_status(fn.runtime, package_type=fn.package_type, today=now.date())
    cost = function_monthly_cost(fn, metrics, detail.provisioned, detail.log_group, prices=core.prices)
    runtime = {**asdict(status), "label": status.label}
    return FunctionPage(
        function=_function_json(fn), runtime=runtime, detail=_detail_json(detail),
        limits=[asdict(limit) for limit in limits], metrics=None if metrics is None else asdict(metrics),
        monthly_cost=cost, findings=_findings(found), days=days,
        read_at=now, errors=dict(detail.errors),
    )


def _page_line(event: LogEvent) -> PageLine:
    return PageLine(event.time, event.request_id, event.stream, _clip(event.message, LINE_CHARS),
                    _clip(readable_line(event.message), LINE_CHARS), line_level(event.message), event.matched)


def _page_cause(case: CauseCase) -> PageCause:
    group = case.group
    frame = failing_frame(group.example)
    return PageCause(
        kind=group.kind, message=group.message, example=_clip(group.example, EXAMPLE_CHARS), count=group.count,
        first=group.first, last=group.last, times=list(group.times), versions=list(group.versions),
        request_ids=list(group.request_ids), state=case.state.state, state_says=case.state.says,
        means=_prose_parts(case.advice.means), steps=[_prose_parts(step) for step in case.advice.steps],
        frame=None if frame is None else asdict(frame), search=cause_search(group),
    )


def _ordered_chart(report: ErrorReport, cases: list[CauseCase]) -> ChartColumns:
    """
    The chart's columns with each cause's lane in the order the causes are listed (still failing first).
    """
    columns = chart_columns(report)
    lane_of = {id(group): lane for group, lane in zip(report.groups, columns.lanes)}
    columns.lanes = [lane_of[id(case.group)] for case in cases]
    return columns


def _published(core: LambdaAnalyzer, fn: Function, errors: dict[str, str]) -> list[dict[str, Any]]:
    """
    The function's published versions, oldest first; a read that's refused is named in `errors` as 'versions'.
    """
    try:
        return [asdict(version) for version in core.versions(fn.name, fn.region)]
    except ClientError as exc:
        errors["versions"] = _error_code(exc)
    except BotoCoreError as exc:
        errors["versions"] = type(exc).__name__
    return []


def _window_findings(report: ErrorReport) -> list[tuple[str, str]]:
    """
    The findings that aren't a cause's own: what happened to the failed events, and with causes to show, what the
    window says beside them (failed calls without an error line, throttles); without any, every error finding.
    """
    beside = window_findings(report) if report.groups else error_findings(report)
    return fate_findings(report.function, report.fates) + beside


def errors_page(core: LambdaAnalyzer, ref: FunctionRef, *, since: Any = "24h", until: Any = None) -> ErrorsPage:
    """
    A function's errors page, from errors() and the pure analysis its report draws.
    """
    report = core.errors(ref.name, since=since, until=until, region=ref.region)
    cases = cause_cases(report)
    chart = _ordered_chart(report, cases)
    errors = dict(report.errors)
    versions = _published(core, report.function, errors)
    metrics = None if report.metrics is None else asdict(report.metrics)
    return ErrorsPage(
        function=_function_json(report.function), since=report.since, until=report.until,
        verdict=errors_verdict(report, [case.state for case in cases]), causes=[_page_cause(case) for case in cases],
        chart=chart, pattern=failure_pattern(chart), newest=[_page_line(event) for event in report.newest],
        fates=[asdict(fate) for fate in report.fates], findings=_findings(_window_findings(report)), metrics=metrics,
        versions=versions, errors_found=report.errors_found, truncated=report.truncated,
        covered_from=report.covered_from, errors=errors, fate_errors=dict(report.fate_errors),
    )


def _run_named(runs: list[LogRun], request_id: str) -> LogRun | None:
    return next((run for run in runs if run.request_id == request_id), None)


def run_page(core: LambdaAnalyzer, ref: FunctionRef, request_id: str, *, since: Any = RUN_LOOKS_BACK,
             until: Any = None) -> RunPage:
    """
    One run's page, from log_events(request_id=): every line its stream logged from its first line to its last.
    """
    wanted = request_id.strip()
    page = core.log_events(ref.name, request_id=wanted, since=since, until=until, region=ref.region)
    if "logs" in page.errors:
        raise PageProblem(f"{page.function.name}'s logs can't be read ({page.errors['logs']}).")
    run = _run_named(split_runs(page.events), wanted)
    if run is None:
        raise PageProblem(f"No run {wanted} in {page.function.name}'s logs since {since}: it may be older, so pass a "
                          "longer since=.")
    report = None if run.report is None else asdict(run.report)
    return RunPage(page.function.name, wanted, run.stream, [_page_line(event) for event in run.events], report,
                   len(run.failures))


def _window(text: str, line: int, around: int) -> tuple[int, int, list[SourceLine]]:
    """
    The lines from `around` before `line` to `around` after it, kept inside the file, and their numbers.
    """
    lines = text.splitlines()
    start = max(1, line - around)
    end = min(len(lines), line + around)
    shown = [SourceLine(number, lines[number - 1]) for number in range(start, end + 1)]
    return start, end, shown


def source_page(core: LambdaAnalyzer, ref: FunctionRef, file: str, *, line: int = 1,
                around: int = SOURCE_AROUND) -> SourcePage:
    """
    A few lines of a function's package around one of them, from code(file=): the package is read once and kept.
    A file with no text to show (a container image, a binary or a secrets file) is a PageProblem saying why.
    """
    if not 0 <= around <= MOST_SOURCE_AROUND:
        raise PageProblem(f"around= takes 0 to {MOST_SOURCE_AROUND} lines; got {around}.")
    package = core.code(ref.name, file=file, region=ref.region)
    if package.source is None:
        raise PageProblem(package.note or f"{file} has no text to show.")
    start, end, shown = _window(package.source, line, around)
    total = len(package.source.splitlines())
    return SourcePage(package.function.name, package.shown_file or file, line, start, end, shown,
                      package.handler_file, total)
