"""
A state machine's definition for the code editor: GET /api/stepfunctions/definition/<machine>, its Amazon States
Language laid out to read (stepfunctions/analysis/source_lines.py's pretty_definition), the line each state starts on,
and the lines that name a Lambda function, so the editor can open that function's code beside it. One
DescribeStateMachine, where the state machine's page reads its numbers and executions too.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ..stepfunctions.analysis.callees import located
from ..stepfunctions.analysis.source_lines import LineSpan, pretty_definition, state_spans
from ..stepfunctions.models import Callee, StateMachine

FUNCTION = "function"


@dataclass
class DefinitionState:
    """
    A state and the line it starts on, with how many it's inside of.
    """

    name: str
    type: str
    line: int
    depth: int


@dataclass
class DefinitionCall:
    """
    A line that names a Lambda function: the state it's in, the function's name as people say it, and how to read it
    (`ref`: its ARN when it's in another region or account, else its name).
    """

    line: int
    state: str
    function: str
    ref: str


@dataclass
class DefinitionPage:
    """
    One state machine's definition as text, its states and the functions it names.
    """

    name: str
    arn: str
    type: str
    text: str
    states: list[DefinitionState]
    calls: list[DefinitionCall]


def _line_naming(lines: list[str], span: LineSpan, reference: str) -> int:
    """
    The line within a state that holds a reference, else the state's first.
    """
    for number in range(span.first, min(span.last, len(lines)) + 1):
        if f'"{reference}"' in lines[number - 1]:
            return number
    return span.first


def _call_of(callee: Callee, state: str, line: int) -> DefinitionCall:
    ref = callee.reference if callee.elsewhere else callee.name
    return DefinitionCall(line, state, callee.name, ref)


def definition_page(machine: StateMachine) -> DefinitionPage:
    """
    The page from a state machine already described. Pure.
    """
    text = pretty_definition(machine.definition)
    lines = text.splitlines()
    spans = state_spans(machine.definition)
    placed = [(state, spans[state.name]) for state in machine.states if state.name in spans]
    calls = [_call_of(callee, state.name, _line_naming(lines, span, callee.reference))
             for state, span in placed
             for callee in located(state.calls, machine.arn)
             if callee.kind == FUNCTION and callee.name]
    states = [DefinitionState(state.name, state.type, span.first, state.depth) for state, span in placed]
    return DefinitionPage(machine.name, machine.arn, machine.type, text,
                          sorted(states, key=lambda state: state.line), sorted(calls, key=lambda call: call.line))


def read_definition(core: Any, machine: str) -> DefinitionPage:
    """
    A state machine's definition, by name or ARN.
    """
    return definition_page(core.state_machine(machine))
