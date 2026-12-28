"""
lambda_functions.py - AWS Lambda toolkit for SageMaker / Jupyter notebooks.

Part of aws-analyzer: ``pip install aws-analyzer``, then ``from aws_analyzer import LambdaView``. It isn't called
lambda.py because `lambda` is a Python keyword, so `from aws_analyzer import lambda` can't work.

Requirements: boto3 (required). pandas only for DataFrames, IPython only for rich
HTML output. All are preinstalled on SageMaker.

The file has two layers:

    LambdaAnalyzer   Pure logic. Talks to AWS and returns plain Python data
                     (dataclasses, dicts, lists, DataFrames). Never prints.
    LambdaView       Notebook UI. Calls LambdaAnalyzer and renders readable
                     cards and tables (HTML in Jupyter, plain text in a terminal).

and a window on top of them, LambdaExplorer (explore()): every function to click
through, and for the one you pick its logs run by run, errors, run times, code and
settings (ipywidgets, which SageMaker notebooks have).

Functions and their settings come from Lambda, how often they ran, failed and were
throttled from CloudWatch, and what they logged from CloudWatch Logs. Nothing in this
package changes or deletes a function: where a change would help, the report shows the
command to run instead. The one call that does more than read is invoke(), which runs a
function once, only when you ask, with the event you give it. Environment variable
values are never shown.

Quick start
-----------
    ui = LambdaView()                                 # or LambdaView(LambdaAnalyzer(region="eu-west-1"))
    ui.help()                                         # list every command
    ui.functions()                                    # every function: runtime, triggers, use, errors, cost, warnings
    ui.functions(regions="all")                       # ...in every region your account has turned on
    ui.function_info("etl-nightly")                   # one function in plain English: triggers, access, cost, activity
    ui.errors("etl-nightly")                          # its errors in the last 24 hours, grouped by cause
    ui.logs("etl-nightly", search="KeyError")         # the newest lines it logged
    ui.runs("etl-nightly", where="duration > 15s")    # its runs as rows: filter, sort, pick columns, group by hour
    ui.performance("etl-nightly")                     # run times, memory used, cold starts, and the memory it needs
    ui.code("etl-nightly")                            # the files in its package, and the handler's source
    ui.diff("etl-nightly")                            # what changed since its last published version: files, lines, settings
    ui.invoke("etl-nightly", {"order_id": 42})        # run it once: its answer, run time, cost and log lines together
    ui.how_it_works("etl-nightly")                    # how its Python code works, step by step from the handler
    ui.how_it_works_page("etl-nightly")               # the same as a page of its own, to open in a browser tab
    ui.download("etl-nightly")                        # its package (.zip) saved in lambda-downloads/, next to the notebook
    ui.explore()                                      # all of it in a window, by clicking: functions, logs, errors

    from aws_analyzer.lambda_functions import explore
    explore("etl-nightly", tab="logs")                # the window, straight to one function's logs

    lam = ui.core                                     # same analyzer, raw data
    lam.sources("etl-nightly")                        # PackageSources: the text of its own source files, by path
    lam.search_code("etl-nightly", "customer_id")     # CodeSearch: the lines of its code that contain it, like grep
    lam.find_symbol("etl-nightly", "load_orders")     # SymbolReport: where it's defined and used, like a language server
    lam.search_all_code("customer_id")                # FleetSearch: the same search through every function's code
    lam.find_symbol_everywhere("load_orders")         # FleetSymbol: which functions define it, and which use it
    df = lam.overview(regions="all").to_df()          # one row per function
    detail = lam.describe("etl-nightly")              # FunctionDetail: .function, .triggers, .aliases, .metrics
    runs = lam.log_runs("etl-nightly").runs           # LogRun per call: its lines, status, run time, memory
    table = lam.runs("etl-nightly", where="duration > 15s")  # RunTable: each run as fields, to filter, sort, group
"""

from __future__ import annotations

from .._kit.fmt import HOURS_PER_MONTH, human_age, human_money, human_size, parse_size, parse_time
from .._kit.text import search_rank
from .prices import DAYS_PER_MONTH, LAMBDA_PRICES
from .helpers import (
    CODE_STORAGE_LIMIT, ENDING_SOON_DAYS, GB, KB, LATEST_RUNTIMES, MAX_TIMEOUT, MB, MEMORY_PER_VCPU, MEMORY_STEPS,
    RUNTIMES, TB, UNZIPPED_LIMIT, human_ms, parse_function_ref, parse_qualifier, runtime_family, stream_version,
)
from .models import (
    AccountLimits, Activity, Alias, AsyncConfig, AsyncCounts, ChangeEffect, CodeFile, CodeMatch, CodePackage, CodeSearch, CodeSymbol, CodeFrame, DailyUsage, ErrorGroup,
    ErrorReport, EventFate, FileChange, FleetSearch, FleetSymbol, FoundCode, FoundSymbol, Function, FunctionDetail, FunctionMetrics, FunctionUrl, Invocation, Layer, LibraryChange,
    LogEvent, LogGroup, FileOutline, OutlineEntry, PackageDownload, PackageSources, Performance, ProvisionedConcurrency, QueueState, RuntimeStatus,
    SavedPage,
    SettingChange, SymbolReport, SymbolUse, Trigger, UnreadCode, Version, VersionDiff,
)
from .analysis.functions import (
    environment_bytes, masked_config, parse_event_source_mapping, parse_function, parse_policy, parse_version, runtime_status,
)
from .analysis.cost import (
    CostWorking,
    cost_workings,
    function_monthly_cost,
    log_storage_monthly_cost,
    provisioned_monthly_cost,
)
from .analysis.overview import Overview
from .analysis.findings import (
    RECENT_DAYS, account_findings, change_effect, failing_since_change, function_findings, secret_like,
)
from .analysis.headline import cost_verdict, overview_verdict, passing_checks
from .analysis.package_layout import PackageLayout, PackagePart, package_layout, package_parts
from .analysis.settings import FunctionSettings, SettingGroup, SettingMeter, SettingRow, function_settings, settings_verdict
from .analysis.errors import (
    cause_search, classify_error, code_frames, error_findings, failing_frame, group_errors, request_id_of,
    time_slots, window_findings,
)
from .analysis.datasets import (
    errors_data,
    function_data,
    functions_data,
    logs_data,
    overview_rows,
    performance_data,
    runs_data,
)
from .analysis.fates import event_fates, fate_findings, parse_async_config, parse_redrive
from .analysis.limits import ConnectionLimit, connection_limits, limit_findings
from .analysis.causes import (
    CauseAdvice, CauseCase, CauseState, ChartColumns, Verdict, calls_after, cause_advice, cause_cases, cause_state,
    chart_columns, column_counts, errors_verdict, failure_pattern, runs_verdict,
)
from .analysis.logs import (
    LineParts, LogPage, LogRun, SearchReach, TimeBucket, line_level, parse_report, readable_line, run_console_url, shown_level,
    run_insights_query, run_timeline, slow_cutoff, split_line, split_runs,
)
from .analysis.invoke import Invoked, call_cost, event_payload, invoke_findings, tail_events
from .analysis.live import (
    LIVE_WINDOW_MINUTES, LiveFunction, in_flight, live_rank, minute_values, ran_lately, running_for,
    timeout_warning,
)
from .analysis.performance import (
    ColdWarm, ContainerMemory, RunSpan, RunStats, RunTimeBin, TimeSlice, cold_vs_warm, hung_timeouts, memory_by_container,
    memory_to_try, percentile, performance_findings, performance_passing, performance_verdict,
    run_cost, run_groups, run_stats, run_time_bins,
    slowdown, suggest_memory, time_slices, timed_out,
)
from .analysis.query import QueryError, RunQuery, looks_like_query, parse_query, search_box_query
from .analysis.word_search import SearchError, SearchTerms, WordSearch, word_search
from .analysis.runs import (
    BUILTIN_FIELDS, FieldInfo, LoggedEvent, RunGroup, RunRow, RunTable, failure_groups, logged_event, run_fields,
    run_table, runs_findings,
)
from .analysis.package import (
    DOWNLOADS, PackageMarks, handler_file, is_secret_file, package_file_name, package_findings, package_marks,
    page_file_name, read_package,
)
from .analysis.code_search import search_package
from .analysis.source import (
    SOURCE_FILE_BYTES, SourceIndex, file_kinds, file_outline, find_symbol_in, read_sources,
    source_files, source_index,
)
from .analysis.versions import diff_findings, diff_packages, diff_settings, version_before
from .analysis.changes import (
    FunctionChanges, FunctionLook, cause_key, change_findings, function_changes, function_look, new_causes_finding,
    new_error_causes,
)
from .analysis.codemap.model import AwsCall, CodeFunction, CodeMap, CodeSpot, CodeStep, EnvRead, EventField, ImportUse
from .analysis.codemap.mapping import map_code, map_package
from .analysis.codemap.findings import code_map_findings
from .analysis.codemap.graph import CodeGraph, GraphEdge, GraphNode, code_graph
from .analyzer import LambdaAnalyzer
from .view import LambdaView
from .explorer.window import LambdaExplorer, explore
from .explorer.tester import LambdaTester

__all__ = [
    "Activity",
    "LIVE_WINDOW_MINUTES",
    "LiveFunction",
    "in_flight",
    "live_rank",
    "minute_values",
    "ran_lately",
    "running_for",
    "timeout_warning",
    "runs_findings",
    "run_table",
    "failure_groups",
    "run_fields",
    "parse_query",
    "looks_like_query",
    "search_box_query",
    "word_search",
    "logged_event",
    "RunTable",
    "RunRow",
    "RunQuery",
    "RunGroup",
    "QueryError",
    "WordSearch",
    "SearchTerms",
    "SearchError",
    "LoggedEvent",
    "FieldInfo",
    "BUILTIN_FIELDS",
    "CODE_STORAGE_LIMIT",
    "DAYS_PER_MONTH",
    "DOWNLOADS",
    "ENDING_SOON_DAYS",
    "GB",
    "HOURS_PER_MONTH",
    "KB",
    "LAMBDA_PRICES",
    "LATEST_RUNTIMES",
    "MAX_TIMEOUT",
    "MB",
    "MEMORY_PER_VCPU",
    "MEMORY_STEPS",
    "RECENT_DAYS",
    "RUNTIMES",
    "TB",
    "UNZIPPED_LIMIT",
    "AccountLimits",
    "Alias",
    "AsyncConfig",
    "AsyncCounts",
    "EventFate",
    "QueueState",
    "AwsCall",
    "CodeFile",
    "CodeMatch",
    "CodeSearch",
    "FileOutline",
    "FleetSearch",
    "FleetSymbol",
    "FoundCode",
    "FoundSymbol",
    "OutlineEntry",
    "SOURCE_FILE_BYTES",
    "SourceIndex",
    "CodeSymbol",
    "CodeFunction",
    "CodeGraph",
    "CodeMap",
    "CodePackage",
    "CodeSpot",
    "CodeStep",
    "DailyUsage",
    "EnvRead",
    "ChangeEffect",
    "CodeFrame",
    "ErrorGroup",
    "ErrorReport",
    "EventField",
    "FileChange",
    "Function",
    "FunctionDetail",
    "FunctionChanges",
    "FunctionMetrics",
    "FunctionLook",
    "FunctionUrl",
    "GraphEdge",
    "GraphNode",
    "ImportUse",
    "Invocation",
    "LambdaAnalyzer",
    "LambdaExplorer",
    "LambdaTester",
    "LambdaView",
    "Layer",
    "LibraryChange",
    "LogEvent",
    "LogGroup",
    "LogPage",
    "SearchReach",
    "LogRun",
    "TimeBucket",
    "Overview",
    "PackageDownload",
    "PackageSources",
    "Performance",
    "ProvisionedConcurrency",
    "RuntimeStatus",
    "SavedPage",
    "SettingChange",
    "SymbolReport",
    "SymbolUse",
    "Trigger",
    "UnreadCode",
    "Version",
    "VersionDiff",
    "account_findings",
    "cause_search",
    "cause_key",
    "change_findings",
    "classify_error",
    "code_frames",
    "code_graph",
    "code_map_findings",
    "diff_findings",
    "diff_packages",
    "diff_settings",
    "environment_bytes",
    "error_findings",
    "event_fates",
    "ConnectionLimit",
    "connection_limits",
    "limit_findings",
    "fate_findings",
    "errors_data",
    "function_data",
    "functions_data",
    "logs_data",
    "overview_rows",
    "performance_data",
    "runs_data",
    "parse_async_config",
    "parse_redrive",
    "explore",
    "function_findings",
    "change_effect",
    "failing_since_change",
    "overview_verdict",
    "passing_checks",
    "function_changes",
    "function_look",
    "function_monthly_cost",
    "cost_workings",
    "CostWorking",
    "failing_frame",
    "time_slots",
    "CauseAdvice",
    "CauseCase",
    "CauseState",
    "ChartColumns",
    "Verdict",
    "calls_after",
    "cause_advice",
    "cause_cases",
    "cause_state",
    "chart_columns",
    "column_counts",
    "errors_verdict",
    "runs_verdict",
    "failure_pattern",
    "window_findings",
    "group_errors",
    "handler_file",
    "human_age",
    "human_money",
    "human_ms",
    "human_size",
    "line_level",
    "shown_level",
    "LineParts",
    "split_line",
    "log_storage_monthly_cost",
    "map_code",
    "map_package",
    "file_kinds",
    "file_outline",
    "find_symbol_in",
    "read_sources",
    "search_package",
    "source_index",
    "source_files",
    "masked_config",
    "new_causes_finding",
    "new_error_causes",
    "package_file_name",
    "package_findings",
    "page_file_name",
    "parse_event_source_mapping",
    "parse_function",
    "parse_function_ref",
    "parse_policy",
    "parse_qualifier",
    "parse_report",
    "parse_size",
    "parse_time",
    "parse_version",
    "percentile",
    "performance_findings",
    "performance_passing",
    "FunctionSettings",
    "SettingGroup",
    "SettingMeter",
    "SettingRow",
    "function_settings",
    "settings_verdict",
    "cost_verdict",
    "PackageLayout",
    "PackagePart",
    "package_layout",
    "package_parts",
    "provisioned_monthly_cost",
    "read_package",
    "is_secret_file",
    "package_marks",
    "PackageMarks",
    "readable_line",
    "request_id_of",
    "runtime_family",
    "runtime_status",
    "search_rank",
    "secret_like",
    "run_console_url",
    "run_insights_query",
    "run_timeline",
    "slow_cutoff",
    "split_runs",
    "stream_version",
    "suggest_memory",
    "version_before",
    "ColdWarm",
    "ContainerMemory",
    "RunSpan",
    "RunStats",
    "RunTimeBin",
    "TimeSlice",
    "cold_vs_warm",
    "hung_timeouts",
    "memory_by_container",
    "memory_to_try",
    "performance_verdict",
    "run_cost",
    "run_groups",
    "run_stats",
    "run_time_bins",
    "slowdown",
    "time_slices",
    "timed_out",
    "Invoked",
    "call_cost",
    "event_payload",
    "invoke_findings",
    "tail_events",
]
