"""
What a Lambda function's Invoke tab opens with when it's asked to run a step's function again: GET
/api/stepfunctions/step-event?machine=&ref=&step=[&state=&started=], the event that step sent, whole, the alias or
version it called, how it went then, and how the execution can be carried on once the function works. Read by
ExecutionReads (sfn_executions.py) from the execution's history; the pure side is
stepfunctions/analysis/run_again.py. Nothing here calls the function: the Invoke tab does, when its button is clicked.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..stepfunctions.analysis.failures import can_redrive
from ..stepfunctions.analysis.findings import redrive_command
from ..stepfunctions.analysis.run_again import event_sent, is_sent_without_waiting, run_again, was_caught
from ..stepfunctions.helpers import FAILED_STATUSES
from ..stepfunctions.models import ExecutionDetail, StepRun
from ..stepfunctions.start import readable_input


@dataclass
class StepEvent:
    """
    The event a step sent its Lambda function (see the module's docstring): where it's from, the function and the
    alias or version called ('' for $LATEST), the event as JSON text, what to know before running it, how the step went
    ('ok', 'failed', 'running', or 'sent' when it didn't wait for the answer) with its tries, error and last try's
    seconds, whether the execution didn't succeed, whether a Catch took the step's error, and the command that redrives
    the execution from this step ('' when it can't be).
    """

    machine: str
    execution: str
    execution_arn: str
    execution_start: datetime | None
    step: int
    state: str
    function: str
    qualifier: str
    event: str
    note: str
    outcome: str
    tries: int
    error: str
    seconds: float | None
    execution_failed: bool
    was_caught: bool
    redrive: str


def _step_at(detail: ExecutionDetail, index: int, state: str) -> StepRun:
    """
    The step at a place in the execution, which must still be the state it was: a long history is read in part, and a
    running execution's grows.
    """
    step = detail.steps[index] if 0 <= index < len(detail.steps) else None
    if step is None or (state and step.name != state):
        named = f"{state} isn't" if state else "There's no step"
        raise ValueError(f"{named} at that place in {detail.execution.name} any more: pick it again on the execution.")
    return step


def _outcome(step: StepRun) -> str:
    if step.status == "ok" and is_sent_without_waiting(step):
        return "sent"
    return step.status


def step_event(detail: ExecutionDetail, index: int, state: str, now: datetime) -> StepEvent:
    """
    A step's event from the execution read (pure). ValueError says why when there's none to run again.
    """
    step, execution = _step_at(detail, index, state), detail.execution
    again = run_again(step, execution.arn)
    if again is None:
        raise ValueError(f"{step.name} didn't call a Lambda function.")
    if again.problem:
        raise ValueError(again.problem)
    machine = detail.machine
    is_express = machine is not None and machine.is_express
    has_failed, is_caught = execution.status in FAILED_STATUSES, was_caught(step, detail.steps)
    goes_on_from_here = step.status == "failed" and has_failed and not is_caught
    last = step.attempts[-1] if step.attempts else None
    return StepEvent(
        machine=machine.name if machine is not None else execution.machine, execution=execution.name,
        execution_arn=execution.arn, execution_start=execution.start, step=index, state=step.name,
        function=step.function, qualifier=again.qualifier, event=readable_input(event_sent(step)), note=again.note,
        outcome=_outcome(step), tries=len(step.attempts), error=step.error,
        seconds=last.seconds if last is not None else step.seconds, execution_failed=has_failed, was_caught=is_caught,
        redrive=redrive_command(execution.arn)
        if goes_on_from_here and can_redrive(execution, now, express=is_express) else "",
    )
