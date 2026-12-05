"""
A Lambda function's runs for its page's Performance and Cost tabs (GET /api/lambda_functions/functions/<name>/
performance), as the analyzer's own data rather than a drawn report: what performance() reads (each run's REPORT
line, and the same length of time before, to compare), with the pure analysis its report draws (run_stats,
performance_verdict, run_time_bins, cold_vs_warm, memory_by_container, memory_to_try, performance_findings). The page
draws every run, narrows the numbers to a stretch dragged across the chart, and works out the memory what-if in the
browser, from the runs and the prices sent in `basis`: nothing about another memory size is read or guessed here.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .._kit.view import _which_prices
from ..lambda_functions.analysis.causes import Verdict
from ..lambda_functions.analysis.performance import (
    ColdWarm, RunStats, RunTimeBin, cold_vs_warm, memory_by_container, memory_to_try, performance_findings,
    performance_passing, performance_verdict, run_stats, run_time_bins, short_stream, timed_out,
)
from ..lambda_functions.analysis.text import _cli, _window
from ..lambda_functions.analyzer import LambdaAnalyzer
from ..lambda_functions.helpers import MEMORY_PER_VCPU, MEMORY_STEPS
from ..lambda_functions.models import Invocation, Performance
from ..lambda_functions.prices import DAYS_PER_MONTH, LAMBDA_PRICES
from .lambda_pages import FunctionRef, _function_json
from .page_parts import PageFinding, page_findings

RUNS_READ = 5_000
MOST_CONTAINERS = 8
LEAST_MEMORY_MB = 128
MOST_MEMORY_MB = 10_240


@dataclass
class PageRun:
    """
    One run as the page draws it: when it started, how long it took and was billed for (ms), the memory it had and
    used (MB), whether it was a cold start and how long starting up took, how it ended ('ok', 'timeout' or 'error'),
    the version that ran it, and its request ID (for its lines in the Logs tab).
    """

    request_id: str
    time: datetime | None
    duration_ms: float
    billed_ms: float
    memory_mb: int
    used_mb: int
    cold: bool
    init_ms: float | None
    status: str
    version: str


@dataclass
class PageContainer:
    """
    One container (a log stream) and the memory its runs used, oldest first: whether it climbs run after run (a
    leak), by how much a run, and from what to what.
    """

    stream: str
    runs: int
    first_mb: int
    last_mb: int
    climbing: bool
    mb_per_run: float


@dataclass
class CostBasis:
    """
    What the browser works the memory what-if out from: the price of a GB-second for this function's architecture
    and of a million requests, how many times the window read fits in a month (DAYS_PER_MONTH over its days), the
    memory sizes Lambda allows (the steps worth showing, and the least and most), the memory at which a function has
    one full vCPU (less memory, less CPU in proportion), the CLI options that name the function, and whose prices
    these are.
    """

    gb_second: float
    request_million: float
    month_factor: float
    memory_steps: list[int]
    least_mb: int
    most_mb: int
    memory_per_vcpu: int
    cli: str
    prices: str


@dataclass
class PerformancePage:
    """
    A function's runs from `since` to `until`: the verdict, the numbers they come down to (and the same length of
    time before, to compare), every run newest first, the run times in bins, cold starts against warm runs, each
    container's memory, the memory it has, the most a run used and the size worth trying, findings worst first, the
    checks they passed, what the what-if works from, and how much was read (`truncated` when the read stopped at RUNS_READ, back to
    `covered_from`).
    """

    function: dict
    since: datetime
    until: datetime
    window: str
    window_days: float
    timeout_s: int
    verdict: Verdict | None
    stats: RunStats
    before: RunStats | None
    runs: list[PageRun]
    bins: list[RunTimeBin]
    cold_warm: ColdWarm | None
    containers: list[PageContainer]
    memory_mb: int
    memory_peak_mb: int
    memory_to_try: int | None
    findings: list[PageFinding]
    passing: list[str]
    basis: CostBasis
    truncated: bool
    covered_from: datetime | None
    errors: dict[str, str] = field(default_factory=dict)


def _run_status(run: Invocation, timeout_s: int) -> str:
    if timed_out(run, timeout_s):
        return "timeout"
    return "error" if run.status == "error" or run.error_type else "ok"


def _page_run(run: Invocation, timeout_s: int) -> PageRun:
    return PageRun(run.request_id, run.time, run.duration, run.billed, run.memory, run.max_memory,
                   run.init is not None, run.init, _run_status(run, timeout_s), run.version)


def _page_containers(perf: Performance) -> list[PageContainer]:
    """
    The containers worth showing, the ones whose memory climbs first, then the busiest, at most MOST_CONTAINERS.
    """
    shown = []
    for box in memory_by_container(perf.invocations)[:MOST_CONTAINERS]:
        shown.append(PageContainer(short_stream(box.stream), box.runs, box.first, box.last, box.is_climbing,
                                   box.mb_per_run))
    return shown


def cost_basis(perf: Performance, prices: dict[str, float]) -> CostBasis:
    """
    What the browser's memory what-if works from, at the analyzer's prices.
    """
    fn = perf.function
    rate = prices["gb_second_arm" if fn.arm else "gb_second"]
    return CostBasis(rate, prices["request"], DAYS_PER_MONTH / perf.window_days, list(MEMORY_STEPS),
                     LEAST_MEMORY_MB, MOST_MEMORY_MB, MEMORY_PER_VCPU, _cli(fn), _which_prices(prices, LAMBDA_PRICES))


def _memory_in_use(perf: Performance) -> int:
    """
    The memory the runs had (what the REPORT lines say), else the function's setting.
    """
    return max((run.memory for run in perf.invocations if run.memory), default=perf.function.memory)


def performance_page(core: LambdaAnalyzer, ref: FunctionRef, *, since: str = "24h",
                     until: str | None = None) -> PerformancePage:
    """
    A function's Performance page from `since` to `until` (now when None), from performance() with the window before
    read too, and the pure analysis its report draws.
    """
    perf = core.performance(ref.name, since=since, until=until, region=ref.region, limit=RUNS_READ, compare=True)
    fn, runs = perf.function, perf.invocations
    window = _window((perf.until - perf.since).total_seconds())
    before = perf.before
    memory = _memory_in_use(perf)
    peak = max((run.max_memory for run in runs), default=0)
    return PerformancePage(
        function=_function_json(fn), since=perf.since, until=perf.until, window=window,
        window_days=perf.window_days, timeout_s=fn.timeout, verdict=performance_verdict(perf, window),
        stats=run_stats(runs, fn.timeout),
        before=run_stats(before.invocations, fn.timeout) if before and before.invocations else None,
        runs=[_page_run(run, fn.timeout) for run in runs], bins=run_time_bins(runs, fn.timeout),
        cold_warm=cold_vs_warm(runs, fn.timeout), containers=_page_containers(perf), memory_mb=memory,
        memory_peak_mb=peak, memory_to_try=memory_to_try(peak, memory) if peak else None,
        findings=page_findings(performance_findings(perf, core.prices, window=window)),
        passing=performance_passing(perf),
        basis=cost_basis(perf, core.prices), truncated=perf.truncated, covered_from=perf.covered_from,
        errors=dict(perf.errors),
    )
