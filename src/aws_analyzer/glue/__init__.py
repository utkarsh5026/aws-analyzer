"""
glue - AWS Glue jobs: did last night's ETL work, and if it didn't, why not and what did that cost?

Part of aws-analyzer: ``pip install aws-analyzer``. It's what the Glue jobs pages of ``aws-analyzer serve`` read through,
and has no notebook View: the pages are how to look at it, and GlueAnalyzer hands back the same as Python data. The Glue
Data Catalog (tables, crawlers) is athena's.

Requirements: boto3 (required).

It only reads: nothing starts, stops or changes a job. Glue remembers a run for 90 days, so that's how far back it goes.
Glue's own settings are shown with their values; an argument of your own is shown by its name, and its value never kept.

Quick start
-----------
    core = GlueAnalyzer()                                  # or GlueAnalyzer(region="eu-west-1")
    region = core.jobs()                                   # every job and what starts it
    core.add_runs(region.jobs)                             # a week of their runs

    overview = job_overview(core.job("orders-daily-etl"), core.prices)
    print(overview.verdict.headline)
    for cause in overview.causes:                          # the runs that failed, by why
        print(len(cause.runs), cause.failure.title, cause.failure.fix)
    log = core.run_log("orders-daily-etl", overview.facts.runs[0].id)
"""

from __future__ import annotations

from .prices import GLUE_PRICES, WORKER_DPUS
from .helpers import looks_secret, schedule_words
from .models import (
    Capacity, GlueJob, GlueRun, GlueTrigger, JobFacts, LogLine, LogStream, MetricPoint, RegionJobs, RunFacts, RunLog,
)
from .analysis import (
    CostPart, Failure, FailureCause, JobNumbers, JobOverview, JobStatus, RunStory, Slowdown, TellingLines, Verdict,
    VersionStanding, WorkerUse, attempts_of, cost_parts, explain_failure, failing_streak, failure_causes, job_findings,
    job_overview, job_status, job_verdict, monthly_cost, problem_rank, run_cost, run_dpu_hours, run_story, slowdown,
    telling_lines, trigger_words, typical_seconds, version_standing, worker_use, worst_case_cost,
)
from .analyzer import GlueAnalyzer

__all__ = [
    "GLUE_PRICES", "WORKER_DPUS", "Capacity", "CostPart", "Failure", "FailureCause", "GlueAnalyzer", "GlueJob",
    "GlueRun", "GlueTrigger", "JobFacts", "JobNumbers", "JobOverview", "JobStatus", "LogLine", "LogStream",
    "MetricPoint", "RegionJobs", "RunFacts", "RunLog", "RunStory", "Slowdown", "TellingLines", "Verdict",
    "VersionStanding", "WorkerUse", "attempts_of", "cost_parts", "explain_failure", "failing_streak", "failure_causes",
    "job_findings", "job_overview", "job_status", "job_verdict", "looks_secret", "monthly_cost", "problem_rank",
    "run_cost", "run_dpu_hours", "run_story", "schedule_words", "slowdown", "telling_lines", "trigger_words",
    "typical_seconds", "version_standing", "worker_use", "worst_case_cost",
]
