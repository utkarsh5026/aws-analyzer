"""
stepfunctions - AWS Step Functions analysis for SageMaker / Jupyter notebooks.

Part of aws-analyzer: ``pip install aws-analyzer``, then ``from aws_analyzer import StepFunctionsView``.

Requirements: boto3 (required). pandas only for DataFrames, IPython only for rich HTML output. All are preinstalled
on SageMaker.

The package has two layers:

    StepFunctionsAnalyzer  Pure logic. Talks to Step Functions and CloudWatch and returns plain Python data
                           (dataclasses). Never prints.
    StepFunctionsView      Notebook UI. Calls StepFunctionsAnalyzer and renders readable cards and tables (HTML in
                           Jupyter, plain text in a terminal).

For a step that called Lambda, an execution's report shows that run's own log lines, found by the request ID the
execution's history records, read through aws_analyzer.lambda_functions. Nothing here starts, stops or redrives an
execution: findings show the command instead.

Quick start
-----------
    sfn = StepFunctionsView()                      # or StepFunctionsView(StepFunctionsAnalyzer(region="eu-west-1"))
    sfn.help()                                     # every command
    sfn.overview()                                 # every state machine: executions, failures, cost, warnings
    sfn.state_machine("order-pipeline")            # its numbers, what its definition risks, every state
    sfn.failures("order-pipeline")                 # where and why it fails, with the Lambda run to read
    sfn.execution("order-pipeline/ord-7f3a")       # one execution step by step, and the Lambda lines that broke it
    sfn.executions("order-pipeline", status="failed")
    sfn.graph("order-pipeline", execution="ord-7f3a")  # the flow drawn, coloured by the path one execution took
    sfn.graph("order-pipeline", timings=True)      # which states take the time, and which retry, over 20 executions
    sfn.explore("order-pipeline")                  # a window to click through it all (Jupyter, ipywidgets)

    core = sfn.core                                # the same analyzer, raw data
    detail = core.execution("order-pipeline/ord-7f3a")
    detail.failed_step.request_id                  # the Lambda run behind the failure
"""

from __future__ import annotations

from .prices import STEPFUNCTIONS_PRICES
from .helpers import console_url, execution_name, lambda_name, machine_name, parse_execution_ref, short_cause
from .models import (
    Attempt, Change, Execution, ExecutionDetail, ExecutionPage, FailureGroup, FailureReport, LambdaSettings,
    MachineNumbers, Overview, StateDef, StateMachine, StateTiming, StepRun, TimingReport,
)
from .analysis import (
    LAMBDA_SERVICE_ERRORS, REDRIVE_DAYS, can_redrive, catch_label, definition_findings, execution_findings,
    failure_findings, fill_detail, group_failures, idle_findings, logging_findings, machine_findings, mermaid,
    monthly_cost, numbers_findings, overview_findings, parse_definition, parse_execution, parse_state_machine,
    request_id_of_cause, request_id_of_output, resource_label, retry_label, transitions_per_execution,
    unbounded_waits, unretried_lambda_states, ExecutionStory, LogLine, Waterfall, WaterfallRow, merge_log, step_lines,
    waterfall, FlowLayout, FlowMarks, FlowNode, failure_marks, flow_layout, path_marks, state_timings, timing_findings,
    DayCount, FailureJump, daily_counts, failure_jump, trend_findings,
    ExecutionComparison, InputDifference, StepDifference, compare_executions, compare_inputs, compare_steps,
    comparison_findings, comparison_verdict, RetryAdvice, advice_finding, error_kind, matching_retry, retry_advice, retry_findings,
    ChangeVerdict, change_findings, change_text, change_verdict, group_change_findings,
    timing_marks, timing_report, StateLimit, state_limit_findings, state_limits,
    MachineOverview, StateLine, machine_overview,
)
from .analysis.datasets import (
    execution_data, executions_data, failures_data, machine_data, overview_data, timings_data,
)
from .analyzer import StepFunctionsAnalyzer
from .view import StepFunctionsView
from .explorer.window import StepFunctionsExplorer, explore

__all__ = [
    "RetryAdvice",
    "advice_finding",
    "error_kind",
    "matching_retry",
    "retry_advice",
    "retry_findings",
    "ExecutionComparison",
    "InputDifference",
    "StepDifference",
    "compare_executions",
    "compare_inputs",
    "compare_steps",
    "comparison_findings",
    "comparison_verdict",
    "Change",
    "ChangeVerdict",
    "change_findings",
    "change_text",
    "change_verdict",
    "group_change_findings",
    "DayCount",
    "FailureJump",
    "daily_counts",
    "failure_jump",
    "trend_findings",
    "LAMBDA_SERVICE_ERRORS",
    "REDRIVE_DAYS",
    "STEPFUNCTIONS_PRICES",
    "Attempt",
    "Execution",
    "ExecutionDetail",
    "ExecutionPage",
    "ExecutionStory",
    "FailureGroup",
    "FailureReport",
    "FlowLayout",
    "FlowMarks",
    "FlowNode",
    "LogLine",
    "MachineNumbers",
    "Overview",
    "StateDef",
    "StateMachine",
    "StateTiming",
    "StepFunctionsAnalyzer",
    "StepFunctionsExplorer",
    "StepFunctionsView",
    "StepRun",
    "TimingReport",
    "Waterfall",
    "WaterfallRow",
    "can_redrive",
    "catch_label",
    "console_url",
    "definition_findings",
    "execution_findings",
    "execution_name",
    "explore",
    "failure_findings",
    "failure_marks",
    "fill_detail",
    "flow_layout",
    "group_failures",
    "idle_findings",
    "lambda_name",
    "logging_findings",
    "machine_findings",
    "MachineOverview",
    "StateLine",
    "machine_overview",
    "StateLimit",
    "state_limits",
    "state_limit_findings",
    "LambdaSettings",
    "machine_name",
    "merge_log",
    "mermaid",
    "monthly_cost", "execution_data", "executions_data", "failures_data", "machine_data", "overview_data",
    "timings_data",
    "numbers_findings",
    "overview_findings",
    "parse_definition",
    "parse_execution",
    "parse_execution_ref",
    "parse_state_machine",
    "path_marks",
    "request_id_of_cause",
    "request_id_of_output",
    "resource_label",
    "retry_label",
    "short_cause",
    "state_timings",
    "step_lines",
    "timing_findings",
    "timing_marks",
    "timing_report",
    "transitions_per_execution",
    "unbounded_waits",
    "unretried_lambda_states",
    "waterfall",
]
