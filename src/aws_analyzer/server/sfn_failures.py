"""
A Step Functions state machine's Failures tab as data (GET /api/stepfunctions/failures/<machine>?days=): failures(),
which reads the end of each failed execution's history and what was deployed around them, turned by the pure
stepfunctions/analysis/failure_cases.py into a verdict that names the case to start with, each kind of failure as a
case (what changed just before it, what to do, the Retry rule to paste, the executions behind it and the commands that
redrive them), the deploys over the window and CloudWatch's executions a day. ExecutionReads (sfn_executions.py) reads
it and keeps it. Nothing here redrives an execution: every command is to copy.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from ..stepfunctions.analysis.answers import failed_answer, why_answer
from ..stepfunctions.analysis.failure_cases import (
    ChangeMark, FailureCase, failure_cases, failures_verdict, reading_notes, unsuccessful_of, window_changes,
)
from ..stepfunctions.analysis.machine_overview import MachineDay, MachineVerdict, machine_days
from ..stepfunctions.models import FailureReport
from .page_parts import PageAnswer, page_answers

FAILURES_READ = 50


@dataclass
class FailuresTab:
    """
    The Failures tab (see the module's docstring): the state machine's name, the window, the verdict, the cases, how
    many executions didn't succeed (see unsuccessful_of), how many were read and how many of those can still be redriven, CloudWatch's count of executions
    started (None when it couldn't be read) with its days, the changes, what couldn't be read (`notes`), and what Nim answers: why they fail
    first, always there, then whether it's serious.
    """

    machine: str
    days: int
    until: date | None
    since: datetime
    read_at: datetime
    verdict: MachineVerdict
    cases: list[FailureCase]
    unsuccessful: int
    failed: int
    redrivable: int
    truncated: bool
    started: int | None
    daily: list[MachineDay]
    changes: list[ChangeMark]
    source: str
    notes: list[str]
    answers: list[PageAnswer]


def failures_tab(report: FailureReport, *, days: int, until: date | None = None, now: datetime) -> FailuresTab:
    """
    The tab from what failures() read (pure).
    """
    cases = failure_cases(report, now)
    numbers = report.numbers
    return FailuresTab(
        machine=report.machine.name, days=days, until=until, since=report.since, read_at=now,
        verdict=failures_verdict(report, cases, days=days, until=until, now=now), cases=cases,
        unsuccessful=unsuccessful_of(report), failed=len(report.failed),
        redrivable=sum(group.redrivable for group in report.groups), truncated=report.truncated,
        started=numbers.started if numbers is not None else None, daily=machine_days(numbers),
        changes=window_changes(report), source=report.source, notes=reading_notes(report),
        answers=page_answers([why_answer(report, cases, days=days, until=until), failed_answer(report, cases)]),
    )
