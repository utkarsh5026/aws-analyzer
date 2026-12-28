"""
Python source for the code reports give to copy: a JSON value written the way a person would lay it out.
"""

from __future__ import annotations

from typing import Any

_LITERAL_INDENT = 4


class PythonName(str):
    """
    A variable's name inside a value, written as it is rather than as a quoted text: PythonName('query_vector').
    """

    def __repr__(self) -> str:
        return str(self)


def python_literal(value: Any, indent: int = 0, width: int = 100, column: int | None = None) -> str:
    """
    A JSON value as Python source, one key per line once it's too long for one line. column is where the value
    starts on its line (after its key), when that's further than indent.
    """
    flat = repr(value)
    start = indent if column is None else column
    if not isinstance(value, (dict, list)) or not value or start + len(flat) + 1 <= width:
        return flat
    inner = indent + _LITERAL_INDENT
    pad = " " * inner
    if isinstance(value, dict):
        lines = [f"{pad}{key!r}: {python_literal(each, inner, width, inner + 2 + len(repr(key)))},"
                 for key, each in value.items()]
        return "{\n" + "\n".join(lines) + "\n" + " " * indent + "}"
    lines = [f"{pad}{python_literal(each, inner, width)}," for each in value]
    return "[\n" + "\n".join(lines) + "\n" + " " * indent + "]"
