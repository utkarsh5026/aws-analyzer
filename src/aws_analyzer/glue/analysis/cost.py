"""
What a run costs, pure: its DPU-hours at the price of its Glue version, workers and execution class.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..helpers import PYTHON_SHELL, RAY
from ..models import Capacity, GlueJob, GlueRun, JobFacts
from ..prices import GRAVITON, MINIMUM_SECONDS, OLD_MINIMUM_SECONDS, OLD_MINIMUM_VERSIONS, WORKER_DPUS

_SECONDS_PER_HOUR = 3600
DAYS_PER_MONTH = 365 / 12
_MEMORY_WORKER = "R."
_SHORTEST_DAYS = 1.0


@dataclass
class CostPart:
    """
    One part of what the job cost in the window, and what it's for.
    """

    label: str
    amount: float
    basis: str


def capacity_dpus(capacity: Capacity) -> float | None:
    """
    How many DPUs it holds while it runs; None when Glue doesn't say.
    """
    each = WORKER_DPUS.get(capacity.worker_type.removesuffix(GRAVITON))
    if each is not None and capacity.workers:
        return each * capacity.workers
    return capacity.max_capacity


def dpu_price(kind: str, capacity: Capacity, prices: dict[str, float]) -> float:
    """
    What a DPU-hour costs for a job of this kind on this capacity.
    """
    if kind == PYTHON_SHELL:
        return prices["python_shell_dpu_hour"]
    if kind == RAY:
        return prices["ray_dpu_hour"]
    version = "v6_" if capacity.is_v6 else ""
    if capacity.is_flex:
        return prices[f"{version}flex_dpu_hour"]
    chip = "graviton_" if capacity.is_v6 and capacity.worker_type.endswith(GRAVITON) else ""
    memory = "memory_" if capacity.worker_type.startswith(_MEMORY_WORKER) else ""
    return prices[f"{version}{chip}{memory}dpu_hour"]


def run_dpu_hours(run: GlueRun) -> float | None:
    """
    The DPU-hours a run is billed for: what Glue counted when it scaled or ran on Flex, else its workers for as long as it
    ran, at least a minute (ten on Glue 0.9 and 1.0). 0 for one that never started, None when its size isn't known.
    """
    if run.dpu_seconds:
        return run.dpu_seconds / _SECONDS_PER_HOUR
    if not run.seconds:
        return 0.0
    dpus = capacity_dpus(run.capacity)
    if dpus is None:
        return None
    least = OLD_MINIMUM_SECONDS if run.capacity.version in OLD_MINIMUM_VERSIONS else MINIMUM_SECONDS
    return dpus * max(run.seconds, least) / _SECONDS_PER_HOUR


def run_cost(run: GlueRun, kind: str, prices: dict[str, float]) -> float | None:
    """
    What one run cost (USD), an estimate; None when its size isn't known.
    """
    hours = run_dpu_hours(run)
    return None if hours is None else hours * dpu_price(kind, run.capacity, prices)


def _share_in_window(run: GlueRun, facts: JobFacts) -> float:
    """
    How much of a run fell in the window read: all of it, but for one that began before it (a streaming job's).
    """
    if not (facts.since and run.started and run.seconds) or run.started >= facts.since:
        return 1.0
    return max(1 - (facts.since - run.started).total_seconds() / run.seconds, 0.0)


def runs_cost(facts: JobFacts, runs: list[GlueRun], prices: dict[str, float]) -> float:
    """
    What these runs of a job cost together in its window.
    """
    return sum((run_cost(run, facts.job.kind, prices) or 0.0) * _share_in_window(run, facts) for run in runs)


def monthly_cost(facts: JobFacts, prices: dict[str, float]) -> float | None:
    """
    What the job comes to in a month at the pace of the window read; None when no runs were read.
    """
    if not facts.has_runs_read:
        return None
    days = facts.days
    if facts.is_cut and facts.runs and facts.runs[-1].started and facts.until:
        days = (facts.until - facts.runs[-1].started).total_seconds() / 86400
    return runs_cost(facts, facts.runs, prices) / max(days, _SHORTEST_DAYS) * DAYS_PER_MONTH


def worst_case_cost(job: GlueJob, prices: dict[str, float]) -> float | None:
    """
    What a run stuck until its timeout would cost.
    """
    dpus = capacity_dpus(job.capacity)
    if dpus is None:
        return None
    return dpus * job.timeout_in_use / 60 * dpu_price(job.kind, job.capacity, prices)


def cost_parts(facts: JobFacts, prices: dict[str, float]) -> list[CostPart]:
    """
    What the window's runs cost, those that failed told apart from those that worked.
    """
    groups = (("Runs that worked", [run for run in facts.runs if run.is_good]),
              ("Runs that failed", [run for run in facts.runs if run.is_failed]),
              ("Stopped or still running", [run for run in facts.runs if not run.is_good and not run.is_failed]))
    parts = []
    for label, runs in groups:
        hours = sum((run_dpu_hours(run) or 0.0) * _share_in_window(run, facts) for run in runs)
        if hours:
            count = f"{len(runs):,} run{'' if len(runs) == 1 else 's'}"
            parts.append(CostPart(label, runs_cost(facts, runs, prices), f"{count}, {hours:,.{0 if hours >= 100 else 1 if hours >= 1 else 2}f} DPU-hours"))
    return parts
