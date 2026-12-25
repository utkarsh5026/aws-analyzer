"""
What Glue's answers mean, pure (no AWS calls): parsing, what a run costs, which versions are gone, why runs fail, what a
job's history says, what to fix, and the job's and run's answer in one sentence.
"""

from __future__ import annotations

from .cost import CostPart, capacity_dpus, cost_parts, dpu_price, monthly_cost, run_cost, run_dpu_hours, runs_cost, \
    worst_case_cost
from .failures import KNOWN_FAILURES, Failure, FailureCause, error_text, explain_failure, failure_causes
from .findings import Finding, job_findings
from .history import Slowdown, WorkerUse, failing_streak, last_good, seconds_so_far, slowdown, typical_seconds, \
    what_changed, worker_use, workers_to_try
from .listing import JobStatus, job_status, problem_rank, starts_words, trigger_words
from .overview import JobNumbers, JobOverview, Verdict, job_numbers, job_overview, job_verdict
from .parsing import parse_job, parse_run, parse_trigger, split_arguments
from .run_story import RunStory, TellingLines, attempts_of, run_story, run_verdict, telling_lines
from .versions import LATEST_VERSION, VersionStanding, version_standing, version_words

__all__ = [
    "KNOWN_FAILURES", "LATEST_VERSION", "CostPart", "Failure", "FailureCause", "Finding", "JobNumbers", "JobOverview",
    "JobStatus", "RunStory", "Slowdown", "TellingLines", "Verdict", "VersionStanding", "WorkerUse", "attempts_of",
    "capacity_dpus", "cost_parts", "dpu_price", "error_text", "explain_failure", "failing_streak", "failure_causes",
    "job_findings", "job_numbers", "job_overview", "job_status", "job_verdict", "last_good", "monthly_cost",
    "parse_job", "parse_run", "parse_trigger", "problem_rank", "run_cost", "run_dpu_hours", "run_story", "run_verdict",
    "runs_cost", "seconds_so_far", "slowdown", "split_arguments", "starts_words", "telling_lines", "trigger_words",
    "typical_seconds", "version_standing", "version_words", "what_changed", "worker_use", "workers_to_try",
    "worst_case_cost",
]
