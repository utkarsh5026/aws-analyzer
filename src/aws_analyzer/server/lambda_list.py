"""
Lambda's function list for the web page (GET /api/lambda_functions/functions), read in three steps as the explorer
window reads it, so the list shows at once and fills in:

    list     every function in the region (or every region): ListFunctions, the event source mappings, the region's
             limits and the log groups (overview(metrics=False, details=False))
    numbers  CloudWatch's calls, errors and run times for the last 30 days (overview_numbers())
    extras   who each function's resource policy lets call it, and its provisioned concurrency (overview_extras()),
             and what AWS Compute Optimizer suggests for each one's memory (memory_suggestions(), a read per region)

Each step answers the whole list as far as it's read, each function's facts worked out again by the pure analysis the
explorer's list uses (function_findings, function_tone, leading_warning, trend_days, function_monthly_cost), so the
page only draws, sorts and filters. What a region's steps read is kept for LIST_KEPT seconds, so the second step reads
only what's new and another tab reads nothing; asking a later step first makes the earlier ones.
"""

from __future__ import annotations

import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.datasets import json_value
from .._kit.days import day_end
from .._kit.errors import _why
from .._kit.fmt import _plural, _total, _utcnow
from .._kit.render import _split_lead

from ..lambda_functions.analysis.cost import function_monthly_cost
from ..lambda_functions.analysis.findings import _errors_level, account_findings, function_findings
from ..lambda_functions.analysis.functions import runtime_status
from ..lambda_functions.analysis.listing import (
    RuntimeLine,
    RuntimeNotice,
    function_tone,
    leading_warning,
    problem_rank,
    runtime_notice,
    trend_days,
)
from ..lambda_functions.analysis.overview import Overview
from ..lambda_functions.analysis.suggestions import optimizer_note, suggestion_words, unqualified
from ..lambda_functions.analyzer import LambdaAnalyzer
from ..lambda_functions.models import Function, MemorySuggestion, MemorySuggestions
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "numbers", "extras")
EVERY_REGION = "all"
LIST_KEPT = 300.0
DAYS = 30
LONGEST_DAYS = 90
SECTION_PERMISSIONS = {
    "list": "lambda:ListFunctions",
    "triggers": "lambda:ListEventSourceMappings",
    "account": "lambda:GetAccountSettings",
    "logs": "logs:DescribeLogGroups",
    "metrics": "cloudwatch:GetMetricData",
}
SECTION_WORDS = {
    "triggers": "what triggers each function",
    "account": "the account's limits",
    "logs": "the log groups",
    "metrics": "CloudWatch's numbers",
}


@dataclass
class ListedSuggestion:
    """
    What AWS Compute Optimizer suggests for a function's memory, as its line shows it: the size, the saving a month
    (USD, None when it names none), the risk to speed ('VeryLow' to 'High') and the suggestion in words.
    """

    suggested_mb: int | None
    monthly_saving: float | None
    risk: str
    headline: str
    tone: str


def listed_suggestion(suggestion: MemorySuggestion | None) -> ListedSuggestion | None:
    """
    A function's suggestion for its line, or None when Compute Optimizer has none for it.
    """
    if suggestion is None:
        return None
    words = suggestion_words(suggestion)
    return ListedSuggestion(words.size, suggestion.monthly_saving if words.size else None, suggestion.risk,
                            words.headline, words.tone)


@dataclass
class ListedFunction:
    """
    One function's line in the list: who it is and how it's set up, then what's read so far. `tone` is its dot
    ('bad', 'warn', 'ok', 'idle', '' before CloudWatch is read) and `headline` the lead of the warning its line says;
    the numbers are the last `days` days' (None until read), `trend` (calls, failed calls) a day for the window's last 14, and
    `rank` its place in a "problems first" order (higher first); `suggestion` what AWS Compute Optimizer suggests for
    its memory, once the extras are read.
    """

    name: str
    arn: str
    region: str
    description: str
    runtime: str
    runtime_label: str
    runtime_state: str
    runtime_tone: str
    memory_mb: int
    timeout_s: int
    architecture: str
    package_type: str
    last_modified: datetime | None
    triggers: list[str]
    is_public: bool
    tone: str
    headline: str
    warnings: int
    findings: list[PageFinding]
    calls: float | None
    errors: float | None
    error_rate: float | None
    error_level: str
    throttles: float | None
    avg_ms: float | None
    max_ms: float | None
    last_called: datetime | None
    monthly_cost: float | None
    trend: list[tuple[float, float]]
    rank: list[float]
    suggestion: ListedSuggestion | None = None


@dataclass
class ListNote:
    """
    A note above the list (a region that couldn't be listed, a section that couldn't be read, a limit running out), its
    level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class FunctionList:
    """
    The functions in `region` ('' the analyzer's own, 'all' every region turned on) as far as `steps` have read them,
    the regions read and the ones that could be picked, notes, what their runtimes come to (`runtimes`, None when every
    one is supported), how many CloudWatch metrics the numbers took and what that cost (USD, at the analyzer's
    prices), and when it was read.
    """

    region: str
    regions: list[str]
    region_choices: list[str]
    steps: list[str]
    days: int
    until: date | None
    functions: list[ListedFunction]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime
    from_memory: bool = False
    skipped: list[str] = field(default_factory=list)
    runtimes: RuntimeNotice | None = None


def _note(level: str, message: str) -> ListNote:
    return ListNote(level, message, _prose_parts(message))


def _headline(warning: str) -> str:
    lead, _, _ = _split_lead(warning)
    return lead or warning


def listed_function(fn: Function, ov: Overview, prices: dict[str, float], now: datetime, *,
                    suggestion: MemorySuggestion | None = None) -> ListedFunction:
    """
    What the list says about one function from what `ov` has read so far.
    """
    detail = ov.detail(fn)
    m = detail.metrics
    found = function_findings(fn, m, detail, prices=prices, now=now)
    status = runtime_status(fn.runtime, package_type=fn.package_type, today=now.date())
    is_read = m is not None
    cost = _total(function_monthly_cost(fn, m, detail.provisioned, detail.log_group, prices=prices)) if is_read else None
    tone = function_tone(fn, m, found, now)
    warnings = sum(1 for level, _ in found if level == "warn")
    calls = m.invocations if is_read else None
    has_calls = bool(calls)
    return ListedFunction(
        name=fn.name, arn=fn.arn, region=fn.region, description=fn.description, runtime=fn.runtime,
        runtime_label=status.label, runtime_state=status.state, runtime_tone=status.tone, memory_mb=fn.memory,
        timeout_s=fn.timeout, architecture=fn.architecture, package_type=fn.package_type,
        last_modified=fn.last_modified, triggers=list(dict.fromkeys(t.short for t in detail.triggers)),
        is_public=any(t.public for t in detail.triggers), tone=tone,
        headline=_headline(leading_warning(fn, m, status, found, now)), warnings=warnings, findings=page_findings(found),
        calls=calls, errors=m.errors if is_read else None, error_rate=m.error_rate if has_calls else None,
        error_level=_errors_level(m, now), throttles=m.throttles if is_read else None,
        avg_ms=m.avg_duration if has_calls else None, max_ms=m.duration_max if has_calls else None,
        last_called=m.last_invoked if has_calls else None, monthly_cost=cost, trend=trend_days(m, now),
        rank=list(problem_rank(tone, warnings, m)), suggestion=listed_suggestion(suggestion),
    )


def list_runtimes(ov: Overview, now: datetime, until: date | None = None) -> RuntimeNotice | None:
    """
    What the functions `ov` has read come to by runtime: how many are past or near end of support and which to move
    first, from the calls read so far.
    """
    lines = []
    for fn in ov.functions:
        status = runtime_status(fn.runtime, package_type=fn.package_type, today=now.date())
        metrics = ov.detail(fn).metrics
        lines.append(RuntimeLine(fn.name, status, metrics.invocations if metrics is not None else None))
    return runtime_notice(lines, today=now.date(), days=ov.days, until=until)


def list_notes(ov: Overview, *, every_region: bool, until: date | None = None) -> list[ListNote]:
    """
    The notes above the list: regions whose functions couldn't be listed, sections that couldn't be read, regions
    left out (only when every region was asked for), and limits close to running out.
    """
    notes = []
    for key, code in sorted(ov.errors.items()):
        region, _, section = key.partition(":")
        permission = SECTION_PERMISSIONS.get(section, "")
        if section == "list":
            notes.append(_note("warn", f"Couldn't list the functions in {region} ({_why(code, permission)})."))
        else:
            words = SECTION_WORDS.get(section, section)
            notes.append(_note("info", f"Couldn't read {words} in {region} ({_why(code, permission)}), so the list "
                                       "says less about it."))
    if ov.skipped and every_region:
        left_out = ", ".join(sorted(ov.skipped))
        notes.append(_note("info", f"Left out {_plural(len(ov.skipped), 'region')} not turned on for this account: "
                                   f"{left_out}."))
    for limits in ov.accounts.values():
        notes += [_note(level, message) for level, message in account_findings(limits, ov.days, until) if level == "warn"]
    return notes


def suggestion_notes(reads: list[MemorySuggestions]) -> list[ListNote]:
    """
    A note for why Compute Optimizer's suggestions are missing (not turned on, no permission), once per reason.
    """
    reasons = dict.fromkeys(read.error for read in reads if read.error)
    return [_note("info", optimizer_note(code)) for code in reasons]


def _suggested(reads: list[MemorySuggestions]) -> dict[str, MemorySuggestion]:
    """
    Every region's suggestions in one dict, by unqualified function ARN.
    """
    found: dict[str, MemorySuggestion] = {}
    for read in reads:
        found.update(read.by_arn)
    return found


def _region_choices(core: LambdaAnalyzer) -> list[str]:
    """
    The regions the page's region menu offers: the analyzer's first, then every other one Lambda is in.
    """
    try:
        others = sorted(set(core.session.get_available_regions("lambda")) - {core.region})
    except (AttributeError, ValueError):
        others = []
    return [core.region, *others]


def _regions_asked(core: LambdaAnalyzer, region: str) -> str | list[str] | None:
    if not region or region == core.region:
        return None
    return EVERY_REGION if region == EVERY_REGION else [region]


@dataclass
class _Kept:
    """
    One region's list as far as it's read, the steps done and when the first was.
    """

    overview: Overview
    steps: list[str]
    seconds_at: float
    suggestions: list[MemorySuggestions] = field(default_factory=list)


class FunctionLister:
    """
    The function list's three steps, each region's kept for LIST_KEPT seconds; one read at a time per region, so two
    tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def _lock(self, region: str) -> threading.Lock:
        with self._guard:
            return self._locks.setdefault(region, threading.Lock())

    def read(self, core: LambdaAnalyzer, *, region: str = "", step: str = "list", refresh: bool = False,
             window: ListWindow = ListWindow(DAYS)) -> FunctionList:
        """
        The functions in `region` read up to `step` ('list', 'numbers' or 'extras'), the steps before it made first
        when they weren't; refresh=True reads them all again. The numbers cover `window`'s days. Raises ValueError for a step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        wanted = list(STEPS[: STEPS.index(step) + 1])
        days, until = window = list_window(*window, most=LONGEST_DAYS)
        where = region or core.region
        with self._lock(where):
            kept = None if refresh else self._reads.fresh((where, window))
            is_stale = kept is None
            if kept is None:
                found = core.overview(regions=_regions_asked(core, region), days=days, metrics=False, details=False)
                kept = self._reads.keep((where, window), _Kept(found, ["list"], time.monotonic()))
            missing = [name for name in wanted if name not in kept.steps]
            for name in missing:
                self._add(core, kept, name, until)
            from_memory = not is_stale and not missing
        return self._answer(core, region, kept, until, from_memory=from_memory)

    def _add(self, core: LambdaAnalyzer, kept: _Kept, step: str, until: date | None) -> None:
        ov = kept.overview
        if step == "numbers" and ov.functions:
            now = _utcnow()
            ends = day_end(until, now)
            ov.add_numbers(*core.overview_numbers(ov.functions, since=ends - timedelta(days=ov.days),
                                                  until=min(now, ends), limits=set(ov.accounts)))
            for numbers in ov.metrics.values():
                numbers.until = until
        if step == "extras" and ov.functions:
            ov.add_extras(core.overview_extras(ov.functions))
            kept.suggestions = core._map(lambda region: core.memory_suggestions(region=region), list(ov.regions))
        kept.steps.append(step)

    def _answer(self, core: LambdaAnalyzer, region: str, kept: _Kept, until: date | None, *,
                from_memory: bool) -> FunctionList:
        ov = kept.overview
        now = _utcnow()
        suggested = _suggested(kept.suggestions)
        functions = [listed_function(fn, ov, core.prices, now, suggestion=suggested.get(unqualified(fn.arn)))
                     for fn in ov.functions]
        notes = list_notes(ov, every_region=region == EVERY_REGION, until=until) + suggestion_notes(kept.suggestions)
        return FunctionList(
            region=region, regions=list(ov.regions), region_choices=_region_choices(core), steps=list(kept.steps),
            days=ov.days, until=until, functions=functions, notes=notes,
            metrics_read=ov.metrics_read, read_cost=ov.metrics_read / 1000 * core.prices["metric_request"],
            read_at=now, from_memory=from_memory, skipped=sorted(ov.skipped), runtimes=list_runtimes(ov, now, until),
        )


def list_json(listing: FunctionList) -> dict[str, Any]:
    """
    The list as the API answers it: its dataclass as JSON, times ISO UTC.
    """
    return json_value(asdict(listing))
