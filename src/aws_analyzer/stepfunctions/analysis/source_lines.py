"""
A state machine's definition as text to read: indented JSON with its words as they were written, and the lines each
state takes up in it, so a list of the states can jump to their place. Pure: only the definition's text goes in.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any, NamedTuple

INNER_KEYS = ("ItemProcessor", "Iterator")
_INDENT = 2


class LineSpan(NamedTuple):
    """
    The first and last lines of something in a text, counted from 1.
    """

    first: int
    last: int


def pretty_json(value: Any) -> str:
    """
    A value as indented JSON, a dash or an accented letter kept as itself rather than as a \\u escape.
    """
    return json.dumps(value, indent=_INDENT, ensure_ascii=False, default=str)


def pretty_definition(definition: str) -> str:
    """
    The definition as it reads best: indented JSON, or as it came when it isn't JSON.
    """
    try:
        return pretty_json(json.loads(definition))
    except ValueError:
        return definition


def state_spans(definition: str) -> dict[str, LineSpan]:
    """
    The lines each state takes up in pretty_definition()'s text, by name, the states inside a Map or Parallel too;
    {} for a definition that isn't JSON.
    """
    try:
        parsed = json.loads(definition) if definition else {}
    except ValueError:
        return {}
    spans: dict[str, LineSpan] = {}
    _span_workflow(parsed, 1, spans)
    return spans


def _line_count(value: Any) -> int:
    if not isinstance(value, (dict, list)) or not value:
        return 1
    items = value.values() if isinstance(value, dict) else value
    return 2 + sum(_line_count(item) for item in items)


def _placed(value: dict[str, Any] | list[Any], first: int) -> Iterator[tuple[Any, Any, int]]:
    """
    Each item of an object or array that starts on line `first`: its key or place, its value and its own first line.
    """
    line = first + 1
    items = value.items() if isinstance(value, dict) else enumerate(value)
    for key, item in items:
        yield key, item, line
        line += _line_count(item)


def _span_workflow(workflow: Any, first: int, spans: dict[str, LineSpan]) -> None:
    if not isinstance(workflow, dict):
        return
    for key, states, states_line in _placed(workflow, first):
        if key != "States" or not isinstance(states, dict):
            continue
        for name, state, line in _placed(states, states_line):
            if isinstance(state, dict):
                spans.setdefault(name, LineSpan(line, line + _line_count(state) - 1))
                _span_inner(state, line, spans)


def _span_inner(state: dict[str, Any], first: int, spans: dict[str, LineSpan]) -> None:
    for key, value, line in _placed(state, first):
        if key in INNER_KEYS:
            _span_workflow(value, line, spans)
        elif key == "Branches" and isinstance(value, list):
            for _, branch, branch_line in _placed(value, line):
                _span_workflow(branch, branch_line, spans)
