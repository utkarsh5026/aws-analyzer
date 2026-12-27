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
    why_page       errors() without the fates: why it fails, in one answer (Nim's, read when someone asks)
    source_page    code(file=): a few lines of the package around one line, the one a cause fails at
    network_page   network(): for a function in a VPC, each subnet's way out to the internet and AWS (ok, broken,
                   costly through the NAT gateway, private, unknown) with the command that fixes it, and whether its
                   security groups let HTTPS out (the Settings tab's network check, read only when it's shown)
    suggestion_page  memory_suggestions(): what AWS Compute Optimizer suggests for its memory, in words, or why it
                   suggests nothing (the Cost tab's card, whose size the what-if can start on)

A run's lines are the Logs tab's (runs.py, over log_runs()), so a cause names its runs by request ID for that tab.

A finding, a cause's step or a note comes as its parts (`_prose_parts`: text, money, and calls with their action), so
the page shows a call as code to run or copy and never reads Python. Environment variable values never reach a page:
`Function.raw` (the configuration with them hidden) and the package's download link are left out.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.answers import QuickAnswer
from .._kit.blockjson import _prose_parts
from .._kit.days import last_days
from .._kit.errors import _error_code
from .._kit.fmt import _utcnow
from .._kit.text import _clip
from .._kit.view import _which_prices

from ..lambda_functions.analysis.answers import callers_answer, fates_answer, why_answer
from ..lambda_functions.analysis.causes import (
    CauseCase, ChartColumns, Verdict, cause_cases, chart_columns, errors_verdict, failure_pattern,
)
from ..lambda_functions.analysis.cost import CostWorking, cost_workings, function_monthly_cost
from ..lambda_functions.analysis.errors import cause_search, error_findings, failing_frame, window_findings
from ..lambda_functions.analysis.fates import fate_findings
from ..lambda_functions.analysis.findings import change_effect, failing_since_change, function_findings
from ..lambda_functions.analysis.functions import runtime_status
from ..lambda_functions.analysis.health import HealthMarks, health_marks
from ..lambda_functions.analysis.limits import connection_limits, limit_findings
from ..lambda_functions.analysis.network import NetworkCheck, network_check
from ..lambda_functions.analysis.suggestions import (
    FEWEST_CALLS,
    SuggestionWords,
    optimizer_note,
    suggestion_words,
    unqualified,
)
from ..lambda_functions.analysis.headline import cost_verdict, overview_verdict, passing_checks
from ..lambda_functions.analysis.settings import FunctionSettings, function_settings
from ..lambda_functions.analysis.wiring import Wiring, function_wiring
from ..lambda_functions.analysis.logs import readable_line, shown_level
from ..lambda_functions.analyzer import LambdaAnalyzer
from ..lambda_functions.prices import LAMBDA_PRICES
from ..lambda_functions.models import (
    ChangeEffect,
    ErrorReport,
    Function,
    FunctionDetail,
    LogEvent,
    MemorySuggestion,
)
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .page_parts import page_json as page_json

EXAMPLE_CHARS = 4_000
LINE_CHARS = 2_000
SOURCE_AROUND = 8
MOST_SOURCE_AROUND = 40
HIDDEN_FIELDS = ("raw", "code_location")


@dataclass(frozen=True)
class FunctionRef:
    """
    The function a page is about: a name, 'name:alias', an ARN or a console link, and the region to look in (None:
    the analyzer's, or where the name was seen).
    """

    name: str
    region: str | None = None


@dataclass
class FunctionPage:
    """
    A function's page: its configuration (environment values and the package link left out), where its runtime
    stands, what calls it and where its results go (`wiring`, a box each, a caller that clashes with its settings
    marked 'bad' with why and the fix), what its numbers say (`marks`: errors worth acting on, near the timeout, a
    caller that gives up, public), how what's connected limits it, CloudWatch's numbers, what it costs a month by
    part (USD, an estimate) and how each part was worked out (`cost_workings`, at `prices`: whose they are), its
    findings worst first, and the sections that couldn't be read. The Overview leads with `verdict` (its sentence),
    marks its last change on the chart with `change` (the share of calls failing in the days before and since, None
    when there's nothing to compare) and ends with the checks it passed (`passing`). The Settings tab draws
    `settings`: each setting in plain words, in groups, with its verdict (`_settings_json`: what each means as parts),
    and the Cost tab `cost_verdict`: what it costs a month and the part that's most of it. `answers` are what Nim can
    say beside a verdict of failing calls (whether it's serious); none while its calls work.
    """

    function: dict[str, Any]
    runtime: dict[str, Any]
    detail: dict[str, Any]
    wiring: dict[str, Any]
    marks: HealthMarks
    limits: list[dict[str, Any]]
    metrics: dict[str, Any] | None
    monthly_cost: dict[str, float]
    cost_workings: list[CostWorking]
    prices: str
    findings: list[PageFinding]
    days: int
    until: date | None
    read_at: datetime
    verdict: Verdict
    change: dict[str, Any] | None
    passing: list[str]
    settings: dict[str, Any]
    cost_verdict: Verdict | None
    answers: list[PageAnswer] = field(default_factory=list)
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
    the read stopped at its limit, back to `covered_from`. `answers` are what Nim can say beside the verdict: why it
    fails, and whether it's serious.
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
    answers: list[PageAnswer] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)
    fate_errors: dict[str, str] = field(default_factory=dict)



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
    Lambda loads the handler from. A file with no text to show (a container image, a binary or a secrets file) has no
    lines and a `note` saying why.
    """

    function: str
    file: str
    line: int
    start: int
    end: int
    lines: list[SourceLine]
    handler_file: str | None
    total_lines: int
    note: str = ""


def _function_json(fn: Function) -> dict[str, Any]:
    shown = asdict(fn)
    for name in HIDDEN_FIELDS:
        shown.pop(name, None)
    return shown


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


def _wiring_json(wiring: Wiring) -> dict[str, Any]:
    """
    The wiring as the page draws it: each box with its why and fix also as parts (text, money, and calls and AWS CLI
    commands with their action), so a fix's command shows as code to copy inside its sentence.
    """
    shown = asdict(wiring)
    for side in ("inputs", "outputs"):
        for node in shown[side]:
            node["why_parts"] = _prose_parts(node["why"]) if node["why"] else []
            node["fix_parts"] = _prose_parts(node["fix"]) if node["fix"] else []
    return shown


def _settings_json(settings: FunctionSettings) -> dict[str, Any]:
    """
    The Settings tab's groups, each setting's meaning also as parts (text, money, and calls with their action).
    """
    shown = asdict(settings)
    for group in shown["groups"]:
        for row in group["rows"]:
            row["means_parts"] = _prose_parts(row["means"]) if row["means"] else []
    return shown


def function_page(core: LambdaAnalyzer, ref: FunctionRef, *, days: int = 30,
                  until: date | None = None) -> FunctionPage:
    """
    A function's page, over the last `days` days (or those up to the day `until`), from describe() and the pure
    analysis function_info() draws.
    """
    detail = core.describe(ref.name, region=ref.region, days=days, until=until)
    fn, metrics = detail.function, detail.metrics
    now = _utcnow()
    limits = connection_limits(detail, detail.queues)
    found = function_findings(fn, metrics, detail, prices=core.prices, now=now) + limit_findings(limits)
    status = runtime_status(fn.runtime, package_type=fn.package_type, today=now.date())
    cost = function_monthly_cost(fn, metrics, detail.provisioned, detail.log_group, prices=core.prices)
    workings = cost_workings(fn, metrics, detail.provisioned, detail.log_group, prices=core.prices)
    runtime = {**asdict(status), "label": status.label}
    marks = health_marks(detail, limits, now)
    warnings = sum(1 for level, _message in found if level == "warn")
    change = change_effect(metrics, fn.last_modified, now)
    is_failing = marks.errors_level == "warn" or (change is not None and failing_since_change(change))
    return FunctionPage(
        function=_function_json(fn), runtime=runtime, detail=_detail_json(detail),
        wiring=_wiring_json(function_wiring(detail, limits)), marks=marks,
        limits=[asdict(limit) for limit in limits], metrics=None if metrics is None else asdict(metrics),
        monthly_cost=cost,
        cost_workings=workings,
        prices=_which_prices(core.prices, LAMBDA_PRICES), findings=page_findings(found), days=days, until=until,
        read_at=now, verdict=overview_verdict(detail, marks, warnings, now, window=last_days(days, until)),
        change=_change_json(change),
        passing=passing_checks(detail, marks, status, limits),
        settings=_settings_json(function_settings(detail, status, marks)), cost_verdict=cost_verdict(workings),
        answers=page_answers([callers_answer(detail)] if is_failing else []), errors=dict(detail.errors),
    )


def _change_json(effect: ChangeEffect | None) -> dict[str, Any] | None:
    """
    The last change as the chart marks it: when, the share of calls that failed in the days before and since, and
    whether calls began to fail with it (`worse`).
    """
    if effect is None:
        return None
    return {"changed": effect.changed, "rate_before": effect.rate_before, "rate_after": effect.rate_after,
            "days_before": effect.days_before, "worse": failing_since_change(effect)}


def _page_line(event: LogEvent) -> PageLine:
    return PageLine(event.time, event.request_id, event.stream, _clip(event.message, LINE_CHARS),
                    _clip(readable_line(event.message), LINE_CHARS), shown_level(event.message), event.matched)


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


def _errors_answers(report: ErrorReport, cases: list[CauseCase]) -> list[QuickAnswer | None]:
    if not cases:
        return []
    return [why_answer(report, cases), fates_answer(report.function, report.fates)]


def why_page(core: LambdaAnalyzer, ref: FunctionRef, *, since: Any = "7d") -> PageAnswer:
    """
    Why a function is failing, in one answer: its error logs since `since`, read when someone asks.
    """
    report = core.errors(ref.name, since=since, region=ref.region, fates=False)
    return page_answers([why_answer(report, cause_cases(report))])[0]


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
        fates=[asdict(fate) for fate in report.fates], findings=page_findings(_window_findings(report)), metrics=metrics,
        versions=versions, errors_found=report.errors_found, truncated=report.truncated,
        covered_from=report.covered_from, answers=page_answers(_errors_answers(report, cases)), errors=errors,
        fate_errors=dict(report.fate_errors),
    )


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
    A file with no text to show (a container image, a binary or a secrets file) is a page with no lines and a note
    saying why: the function is there, so it isn't a missing page.
    """
    if not 0 <= around <= MOST_SOURCE_AROUND:
        raise ValueError(f"around= takes 0 to {MOST_SOURCE_AROUND} lines; got {around}.")
    package = core.code(ref.name, file=file, region=ref.region)
    if package.source is None:
        note = package.note or f"{file} has no text to show."
        return SourcePage(package.function.name, package.shown_file or file, line, 0, 0, [], package.handler_file, 0,
                          note=note)
    start, end, shown = _window(package.source, line, around)
    total = len(package.source.splitlines())
    return SourcePage(package.function.name, package.shown_file or file, line, start, end, shown,
                      package.handler_file, total)


@dataclass
class NetworkPage:
    """
    The Settings tab's network check: whether the function is in a VPC (`in_vpc`; nothing else is read when it
    isn't), the check, and when it was read.
    """

    name: str
    in_vpc: bool
    check: NetworkCheck | None
    read_at: datetime


def network_page(core: LambdaAnalyzer, ref: FunctionRef) -> NetworkPage:
    """
    A function's network checked, from network() (GetFunction, then the VPC's subnets, route tables, NAT gateways,
    endpoints and the function's security groups) and the pure network_check.
    """
    facts = core.network(ref.name, region=ref.region)
    fn = facts.function
    check = network_check(facts, nat_price=core.prices["nat_gb"]) if fn.vpc_id else None
    return NetworkPage(name=fn.name, in_vpc=bool(fn.vpc_id), check=check, read_at=_utcnow())


@dataclass
class SuggestionPage:
    """
    The Cost tab's card: what AWS Compute Optimizer suggests for the function's memory (`suggestion`, with `words`),
    or why there's none (`note`, with its parts), and the memory it has now.
    """

    name: str
    current_mb: int
    suggestion: MemorySuggestion | None
    words: SuggestionWords | None
    note: str
    note_parts: list[dict[str, Any]]
    read_at: datetime


def _no_suggestion_note(error: str) -> str:
    if error:
        return optimizer_note(error)
    return (f"AWS Compute Optimizer has no suggestion for it yet: it suggests a size once a function has had at least "
            f"{FEWEST_CALLS} calls in 14 days, and refreshes once a day.")


def suggestion_page(core: LambdaAnalyzer, ref: FunctionRef) -> SuggestionPage:
    """
    What AWS Compute Optimizer suggests for a function's memory (GetFunction, then GetLambdaFunctionRecommendations
    for it), in words, or why it suggests nothing.
    """
    fn = core.function(ref.name, region=ref.region)
    reads = core.memory_suggestions(region=fn.region or None, arns=[unqualified(fn.arn)])
    found = reads.by_arn.get(unqualified(fn.arn))
    note = "" if found else _no_suggestion_note(reads.error)
    return SuggestionPage(
        name=fn.name, current_mb=fn.memory, suggestion=found, words=suggestion_words(found) if found else None,
        note=note, note_parts=_prose_parts(note) if note else [], read_at=_utcnow(),
    )
