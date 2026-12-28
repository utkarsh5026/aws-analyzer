"""
Running the Lambda function a step called again, on its own, pure: which function, version and event the step sent, as
the history recorded them, why it can't be offered when it can't, and whether a redrive would come back to the step.
The web page opens the function's Invoke tab with these filled in; nothing here calls anything.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

from ..helpers import LAMBDA_ARN_RE, loads
from ..models import StepRun

LATEST = "$LATEST"
_TOKEN_MARK = ".waitForTaskToken"
_REGION_PART, _ACCOUNT_PART, _NAME_PART, _QUALIFIER_PART = 3, 4, 6, 7
_BETWEEN = " \t\r\n,:"


@dataclass
class RunAgain:
    """
    What a step's Lambda function is run again with: how the page names the function (`target`, its ARN when it's in
    another region than the state machine), the alias or version the step called ('' for $LATEST), why it can't be
    offered (`problem`, '' when it can) and what to know first (`note`).
    """

    target: str
    qualifier: str
    problem: str = ""
    note: str = ""


def _member_text(text: str, key: str) -> str:
    """
    One member of a JSON object exactly as it was written, so no number is rewritten; '' when it isn't there.
    """
    decoder = json.JSONDecoder()
    at = text.find("{") + 1
    while 0 < at < len(text):
        while text[at] in _BETWEEN:
            at += 1
        if text[at] == "}":
            return ""
        name, at = decoder.raw_decode(text, at)
        while text[at] in _BETWEEN:
            at += 1
        start = at
        _, at = decoder.raw_decode(text, at)
        if name == key:
            return text[start:at]
    return ""


def _call_parameters(step: StepRun) -> dict[str, object]:
    found = loads(step.parameters) if step.parameters else None
    return found if isinstance(found, dict) else {}


def event_sent(step: StepRun) -> str:
    """
    The event a step sent its Lambda function, as JSON text: the Payload of a lambda:invoke task ({} when it gave
    none), which its Parameters may have made out of the step's input, or what a task naming the function's ARN sent.
    '' when the history doesn't hold it.
    """
    if _call_parameters(step):
        return _member_text(step.parameters, "Payload") or "{}"
    return step.event


def _called(step: StepRun) -> tuple[str, str]:
    """
    The function a step called as it was named, without its alias or version, and that alias or version.
    """
    parameters = _call_parameters(step)
    reference = str(parameters.get("FunctionName") or step.resource)
    asked = str(parameters.get("Qualifier") or "")
    parts = reference.split(":")
    if LAMBDA_ARN_RE.match(reference):
        qualifier = asked or ":".join(parts[_QUALIFIER_PART:])
        return ":".join(parts[:_QUALIFIER_PART]), "" if qualifier == LATEST else qualifier
    qualifier = asked or ":".join(parts[1:])
    return parts[0], "" if qualifier == LATEST else qualifier


def is_sent_without_waiting(step: StepRun) -> bool:
    """
    Whether the step only handed Lambda the event (InvocationType Event), so how the function did isn't known.
    """
    return _call_parameters(step).get("InvocationType") == "Event"


def _problem(step: StepRun, *, is_other_account: bool) -> str:
    if is_other_account:
        return "It's in another AWS account, so it can't be run from here."
    if not (_call_parameters(step) or step.event):
        return "The history doesn't hold the event it was sent, so it can't be run again from here."
    if _TOKEN_MARK in step.resource and step.status == "running":
        return "The step is waiting for a callback: running it again now could complete it with the wrong answer."
    return ""


def run_again(step: StepRun, execution_arn: str) -> RunAgain | None:
    """
    How to run the Lambda function a step called again (see RunAgain); None for a step that called none.
    """
    if not step.function:
        return None
    reference, qualifier = _called(step)
    here, there = execution_arn.split(":"), reference.split(":")
    is_arn = len(there) > _NAME_PART
    is_other_account = is_arn and there[_ACCOUNT_PART] != here[_ACCOUNT_PART]
    is_other_region = is_arn and there[_REGION_PART] != here[_REGION_PART]
    note = ""
    if _TOKEN_MARK in step.resource:
        note = "Its event holds a task token from this step, which has ended: a callback made with it fails."
    return RunAgain(reference if is_other_region else step.function, qualifier,
                    _problem(step, is_other_account=is_other_account), note)


def _moved_on_after(step: StepRun, steps: list[StepRun]) -> bool:
    """
    Whether the flow entered another state beside this one after it failed, which only a Catch does.
    """
    ended = step.exited or (step.attempts[-1].ended if step.attempts else None)
    return ended is not None and any(
        other.id != step.id and other.parent == step.parent and other.iteration == step.iteration
        and other.entered >= ended for other in steps)


def was_caught(step: StepRun, steps: list[StepRun]) -> bool:
    """
    Whether a Catch took a failed step's error, on it or on a Map or Parallel around it. A redrive goes on from where
    the execution stopped, so it never comes back to a step whose error was caught.
    """
    by_id = {each.id: each for each in steps}
    around: StepRun | None = step
    while around is not None:
        if _moved_on_after(around, steps):
            return True
        around = by_id.get(around.parent) if around.parent else None
    return False
