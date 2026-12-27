"""
One Step Functions execution beside another, as data: GET /api/stepfunctions/compare?machine=&ref=[&other=][&days=]
[&started=], read by sfn_executions.py's ExecutionReads. By default the other one is the newest that succeeded before it
(StepFunctionsAnalyzer.last_success()). The answer is what sets the execution apart in one sentence, each state either
went through with how it ran in both, the input fields that differ, what that says to do, and the executions to pick
another from. The pure side is stepfunctions/analysis/compare.py, which the notebook's compare() draws too.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime

from ..stepfunctions.analysis import (
    InputDifference, MachineVerdict, StepDifference, compare_executions, comparison_findings, comparison_verdict,
)
from ..stepfunctions.comparing import SUCCESS_WINDOW
from ..stepfunctions.models import ExecutionDetail
from .page_parts import PageFinding, page_findings
from .sfn_pages import PageExecution, page_execution


@dataclass(frozen=True)
class PairAsked:
    """
    What to compare: the execution (`ref`, a name or ARN) and when it started ('' unless it's an Express one, whose log
    lines are looked for there), what to put beside it ('' for the last that succeeded before it), and over which
    days (`days` of them, up to `until`) the others to pick from are listed.
    """

    ref: str
    other: str = ""
    days: int = 7
    started: str = ""
    until: date | None = None


@dataclass
class ComparisonView:
    """
    The comparison (see the module's docstring): the execution asked about, the one it's beside (None when nothing
    succeeded to put beside it, which the verdict then says), and the executions `others` to pick another from.
    """

    this: PageExecution
    other: PageExecution | None
    read_at: datetime
    verdict: MachineVerdict
    others: list[PageExecution]
    partial: bool = False
    steps: list[StepDifference] = field(default_factory=list)
    inputs: list[InputDifference] = field(default_factory=list)
    findings: list[PageFinding] = field(default_factory=list)


def _others(listed: list[PageExecution], this: ExecutionDetail) -> list[PageExecution]:
    return [execution for execution in listed if execution.arn != this.execution.arn]


def comparison_view(this: ExecutionDetail, other: ExecutionDetail, *, others: list[PageExecution],
                    now: datetime) -> ComparisonView:
    """
    Two executions read whole, side by side (pure).
    """
    comparison = compare_executions(this, other)
    return ComparisonView(
        this=page_execution(this.execution), other=page_execution(other.execution), read_at=now,
        verdict=comparison_verdict(comparison), others=_others(others, this),
        partial=bool(this.partial or other.partial), steps=comparison.steps, inputs=comparison.inputs,
        findings=page_findings(comparison_findings(comparison)),
    )


def nothing_to_compare(this: ExecutionDetail, *, others: list[PageExecution], now: datetime) -> ComparisonView:
    """
    The answer when no execution succeeded in the last SUCCESS_WINDOW: a verdict that says so, and the others.
    """
    days = SUCCESS_WINDOW.removesuffix("d")
    left = _others(others, this)
    detail = "Pick another one below to put beside it." if left else "It's the only one there is to read."
    return ComparisonView(
        this=page_execution(this.execution), other=None, read_at=now, others=left,
        verdict=MachineVerdict(f"No execution succeeded in the last {days} days to compare it with", detail, "warn"))
