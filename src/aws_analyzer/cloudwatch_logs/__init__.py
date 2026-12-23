"""
cloudwatch_logs - CloudWatch Logs across a whole region: what did anything I run just write, and what keeps failing?

Part of aws-analyzer: ``pip install aws-analyzer``. It's what the Logs pages of ``aws-analyzer serve`` read through, and
has no notebook View: the pages are how to look at it, and CloudWatchLogsAnalyzer hands back the same as Python data.

Requirements: boto3 (required).

It reads only, and only with calls AWS doesn't charge for (DescribeLogGroups, FilterLogEvents, GetLogEvents), plus two
CloudWatch metrics per log group ($0.01 per 1,000) to tell which are busy. It never runs a Logs Insights query, which is
billed by what it scans.

Quick start
-----------
    core = CloudWatchLogsAnalyzer()                        # or CloudWatchLogsAnalyzer(region="eu-west-1")
    listing = core.groups()                                # every log group, what it keeps and for how long
    core.add_activity(listing)                             # what each was sent in the last week
    groups = busiest_groups(listing.groups)                # the 25 written to the most

    start, end = core.time_range("24h")
    reads = core.read_lines(groups, start, end, search="timeout -retrying", errors_only=True)
    for problem in group_problems(found_lines(reads)):     # the same error, however many times it was logged
        print(problem.count, problem.headline, list(problem.groups))
"""

from __future__ import annotations

from .prices import CLOUDWATCH_LOGS_PRICES
from .helpers import GROUP_KINDS, GroupKind, function_of, group_kind, short_name
from .models import DayLogs, GroupList, GroupRead, LogGroup, LogLine
from .analysis import (
    FoundLine, LineBucket, LineQuery, Problem, ReadLine, Totals, Verdict, busiest_groups, found_lines, group_findings,
    group_problems, groups_verdict, ingestion_cost, line_buckets, line_headline, lines_per_second, lines_verdict,
    monthly_cost, parse_line_query, read_line, retention_command, signature_of, storage_cost, totals_of,
)
from .analyzer import CloudWatchLogsAnalyzer

__all__ = [
    "CLOUDWATCH_LOGS_PRICES", "GROUP_KINDS", "CloudWatchLogsAnalyzer", "DayLogs", "FoundLine", "GroupKind", "GroupList",
    "GroupRead", "LineBucket", "LineQuery", "LogGroup", "LogLine", "Problem", "ReadLine", "Totals", "Verdict",
    "busiest_groups", "found_lines", "function_of", "group_findings", "group_kind", "group_problems",
    "groups_verdict", "ingestion_cost", "line_buckets", "line_headline", "lines_per_second", "lines_verdict",
    "monthly_cost", "parse_line_query", "read_line", "retention_command", "short_name", "signature_of",
    "storage_cost", "totals_of",
]
