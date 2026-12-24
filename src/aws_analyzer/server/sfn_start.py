"""
A Step Functions state machine's Start tab: start a new execution of it, with an input of your own or one an earlier
execution had. One of the few things the page does that changes something, so it's what the page's user asks for,
once per click, and nothing else calls it.

- GET /api/stepfunctions/start/<machine>?execution=&started=: what the tab starts from (`StartSetup`): the inputs
  worth starting from, the one of `execution` first.
- POST /api/stepfunctions/start/<machine>: starts one execution and answers at once with its name and ARN. The page
  then follows it by reading it like any other (GET /api/stepfunctions/execution).

The start itself is stepfunctions/start.py's ExecutionStarter.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .._kit.fmt import parse_time
from ..stepfunctions.start import (
    MAX_INPUT_BYTES, MAX_NAME_CHARS, ExecutionStarter, NameUsed as NameUsed, StartedExecution, StartingInput,
)

SERVICE = "stepfunctions"


@dataclass
class StartSetup:
    """
    What the Start tab starts from: the state machine, its type and region, whether its executions can be read after
    they start, the inputs to start from, the limits on what's typed, and what couldn't be read, in sentences.
    """

    machine: str
    arn: str
    type: str
    region: str
    keeps_history: bool
    inputs: list[StartingInput]
    max_input_bytes: int = MAX_INPUT_BYTES
    max_name_chars: int = MAX_NAME_CHARS
    notes: list[str] = field(default_factory=list)


def start_setup(core: Any, name: str, *, execution: str = "", started: str = "") -> StartSetup:
    """
    What the tab starts from for the state machine `name`, `execution` being the one to start again, if any.
    """
    machine = core.state_machine(name)
    found = ExecutionStarter(core).starting_inputs(
        machine, execution=execution, started=parse_time(started) if started else None)
    return StartSetup(machine=machine.name, arn=machine.arn, type=machine.type, region=core.region,
                      keeps_history=machine.has_executions, inputs=found.inputs, notes=found.notes)


def start_execution(core: Any, name: str, *, text: str, execution_name: str) -> StartedExecution:
    """
    Starts one execution of the state machine `name` with `text` as its input.
    """
    return ExecutionStarter(core).start(name, text, name=execution_name)
