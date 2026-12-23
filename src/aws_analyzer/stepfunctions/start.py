"""
ExecutionStarter: the one place in aws-analyzer that starts a Step Functions execution, for the Start tab of a state
machine's page in the browser (server/sfn_start.py). It starts one new execution per call, with the input the user
gives, and does nothing else: it never stops, redrives or changes one.

It's a class of its own, beside StepFunctionsAnalyzer rather than part of it, so the notebook's StepFunctionsView and
the agent, which only have a StepFunctionsAnalyzer, have no way to start anything.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError, ConnectionClosedError, ReadTimeoutError

from .._kit.errors import _error_code, _Hint
from .._kit.fmt import _utcnow

from .analysis.definition import parse_execution
from .analyzer import StepFunctionsAnalyzer
from .helpers import FAILED_STATUSES
from .models import Execution, StateMachine

MAX_INPUT_BYTES = 256 * 1024
MAX_NAME_CHARS = 80
BAD_NAME_RE = re.compile(r"[\s<>{}\[\]?*\"#%\\^|~`$&,;:/\x00-\x1f\x7f-\x9f]")
NAME_RULE = f"at most {MAX_NAME_CHARS} characters, with no spaces and none of < > {{ }} [ ] ? * \" # % \\ ^ | ~ ` $ & , ; : /"
RECENT_DAYS = "7d"
RECENT_MOST = 50
STARTED_SLACK = timedelta(seconds=30)
EMPTY_INPUT = "{}"

_REFUSED = {
    "AccessDeniedException": "You need the states:StartExecution permission on this state machine.",
    "ExecutionLimitExceeded": "Too many of its executions are open already: wait for some to end.",
    "StateMachineDeleting": "The state machine is being deleted.",
}


class CantStart(ValueError):
    """
    An execution that can't be started: its input or name can't be sent, or Step Functions refused it. The message
    says why, in words for the page.
    """


class NameUsed(CantStart):
    """
    An execution of this state machine already had the name asked for.
    """


@dataclass
class StartingInput:
    """
    An input to start from: what its button says, where it came from ('asked', 'failed', 'succeeded' or 'empty'), the
    input itself, whole, and the execution it's from ('' for the empty one).
    """

    label: str
    kind: str
    input: str
    execution: str = ""


@dataclass
class StartingInputs:
    """
    The inputs to start from, the execution asked for first, and what couldn't be read, in sentences.
    """

    inputs: list[StartingInput]
    notes: list[str] = field(default_factory=list)


@dataclass
class StartedExecution:
    """
    An execution just started: its ARN, name and when it started. was_running says Step Functions started nothing new:
    one with the same name and input was already running, and this is that one.
    """

    arn: str
    name: str
    start: datetime
    was_running: bool = False


def _refuse_constant(word: str) -> Any:
    raise ValueError(f"{word} isn't JSON")


def start_input(text: str) -> str:
    """
    The input as it's sent, exactly as typed ('' sends {}); CantStart when it isn't JSON or is over MAX_INPUT_BYTES.
    """
    sent = text.strip() or EMPTY_INPUT
    try:
        size = len(sent.encode("utf-8"))
        json.loads(sent, parse_constant=_refuse_constant)
    except (ValueError, RecursionError) as exc:
        raise CantStart(f"The input isn't JSON: {exc}") from exc
    if size > MAX_INPUT_BYTES:
        raise CantStart(f"The input is {size:,} bytes: Step Functions takes at most {MAX_INPUT_BYTES:,}. Put the data "
                        "in S3 and send its path instead.")
    return sent


def start_name(text: str) -> str:
    """
    The execution's name as it's sent ('' lets Step Functions pick one); CantStart for one it wouldn't take.
    """
    name = text.strip()
    if len(name) > MAX_NAME_CHARS or BAD_NAME_RE.search(name):
        raise CantStart(f"An execution can't be named {name!r}: use {NAME_RULE}.")
    return name


def readable_input(text: str) -> str:
    """
    An execution's input indented to read and edit, only when that keeps every value as it was and still fits: a
    number Python would write differently (1.10, or more digits than a float holds) leaves the text as it came.
    """
    rewritten: list[str] = []

    def number(literal: str) -> float:
        value = float(literal)
        if repr(value) != literal:
            rewritten.append(literal)
        return value

    try:
        shown = json.dumps(json.loads(text, parse_float=number), indent=2, ensure_ascii=False)
        fits = len(shown.encode("utf-8")) <= MAX_INPUT_BYTES
    except (ValueError, RecursionError):
        return text
    return shown if fits and not rewritten else text


def _refusal(exc: ClientError) -> CantStart:
    code = _error_code(exc)
    if code == "ExecutionAlreadyExists":
        return NameUsed("An execution of this state machine already had that name (names stay taken for 90 days). "
                        "Pick another, or leave it empty.")
    said = exc.response.get("Error", {}).get("Message", "")
    words = f"Step Functions refused it ({code}): {said}".rstrip(": ")
    return CantStart(f"{words} {_REFUSED.get(code, '')}".strip())


class ExecutionStarter:
    """
    Starts executions on a StepFunctionsAnalyzer's session, and reads the inputs worth starting from.
    """

    def __init__(self, core: StepFunctionsAnalyzer) -> None:
        self.core = core

    def _start_client(self) -> Any:
        """
        A Step Functions client that never retries, since a retry could start a second execution. A client given to
        the analyzer is used as it is.
        """
        if self.core.given_client is not None:
            return self.core.given_client
        once = Config(retries={"total_max_attempts": 1, "mode": "standard"})
        return self.core.session.client("stepfunctions", region_name=self.core.region,
                                        config=self.core._config.merge(once))

    def start(self, ref: str, text: str = "", *, name: str = "") -> StartedExecution:
        """
        Starts one execution of the state machine `ref` (its name or ARN) with `text`, JSON, as its input, and returns
        at once without waiting for it to end. It runs for real: whatever its states write, send or call happens.
        """
        params = {"input": start_input(text)}
        asked_name = start_name(name)
        if asked_name:
            params["name"] = asked_name
        params["stateMachineArn"] = self.core.state_machine(ref).arn
        client = self._start_client()
        sent = _utcnow()
        try:
            answer = client.start_execution(**params)  # runs-on-request: the page's Start button, once per click
        except ClientError as exc:
            raise _refusal(exc) from exc
        except (ReadTimeoutError, ConnectionClosedError) as exc:
            raise CantStart("The connection dropped before Step Functions answered, so it may have started: look in "
                            "the Executions tab before you start it again.") from exc
        arn, start = answer["executionArn"], answer["startDate"]
        parts = arn.split(":")
        started_name = parts[7] if len(parts) > 7 else arn
        return StartedExecution(arn, started_name, start, was_running=start < sent - STARTED_SLACK)

    def _input_of(self, execution: Execution) -> str:
        """
        An execution's input whole: from its log lines when it was read there, else from DescribeExecution.
        """
        if execution.input or ":express:" in execution.arn:
            return execution.input
        return parse_execution(self.core.client.describe_execution(executionArn=execution.arn)).input

    def _asked(self, machine: StateMachine, ref: str, started: datetime | None) -> tuple[StartingInput | None, str]:
        """
        The input of the execution to start again, or why there's none.
        """
        try:
            arn = self.core.execution_arn(ref, machine=machine.arn)
            if ":express:" in arn:
                execution = self.core.execution(arn, logs=False, started=started).execution
            else:
                execution = parse_execution(self.core.client.describe_execution(executionArn=arn))
        except _Hint as exc:
            return None, f"Couldn't read the input of {ref}: {exc}"
        except (ClientError, BotoCoreError) as exc:
            code = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
            return None, f"Couldn't read the input of {ref} ({code}), so type it here."
        if not execution.input:
            return None, f"The input of {execution.name} wasn't recorded, so type it here."
        return StartingInput(f"From {execution.name}", "asked", readable_input(execution.input), execution.name), ""

    def _recent(self, machine: StateMachine) -> list[StartingInput]:
        """
        The inputs of its newest execution that didn't succeed and its newest that did, over RECENT_DAYS.
        """
        executions = self.core.executions(machine.arn, since=RECENT_DAYS, limit=RECENT_MOST).executions
        newest_first = sorted((each for each in executions if each.start), key=lambda each: each.start, reverse=True)
        found = []
        for kind, statuses, label in (("failed", FAILED_STATUSES, "Last one that failed"),
                                      ("succeeded", ("SUCCEEDED",), "Last one that succeeded")):
            newest = next((each for each in newest_first if each.status in statuses), None)
            text = self._input_of(newest) if newest is not None else ""
            if newest is not None and text:
                found.append(StartingInput(f"{label}: {newest.name}", kind, readable_input(text), newest.name))
        return found

    def starting_inputs(self, machine: StateMachine, *, execution: str = "",
                        started: datetime | None = None) -> StartingInputs:
        """
        The inputs worth starting from: the one of `execution` (its name or ARN; `started` is where an Express one's
        log lines are looked for), the newest failed and succeeded executions', and an empty one.
        """
        inputs: list[StartingInput] = []
        notes: list[str] = []
        if execution:
            asked, problem = self._asked(machine, execution, started)
            inputs += [asked] if asked is not None else []
            notes += [problem] if problem else []
        if machine.has_executions:
            try:
                recent = self._recent(machine)
            except (ClientError, BotoCoreError) as exc:
                code = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
                notes.append(f"Couldn't read its recent executions' inputs ({code}).")
                recent = []
            already = {each.execution for each in inputs}
            inputs += [each for each in recent if each.execution not in already]
        return StartingInputs([*inputs, StartingInput("Empty", "empty", EMPTY_INPUT)], notes)
