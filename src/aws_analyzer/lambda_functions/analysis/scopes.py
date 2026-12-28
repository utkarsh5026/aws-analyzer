"""
Which function, method or class a line of source is in (Scopes): Python's from its syntax tree, other languages' from
the patterns their definitions match and how far the line is indented under one. Pure, and nothing is run.
"""

from __future__ import annotations

import ast
import posixpath
import re
from dataclasses import dataclass

from .source import SourceIndex, definition_pattern

_INDENT = " \t"


@dataclass(frozen=True)
class Scope:
    """
    A definition and the lines it spans, by its dotted name ('Orders.load').
    """

    name: str
    first: int
    last: int


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(_INDENT))


def _python_scopes(body: list[ast.stmt], parents: tuple[str, ...] = ()) -> list[Scope]:
    """
    Every class and function in a syntax tree, a nested one after the one it's in.
    """
    found = []
    for node in body:
        inside = parents
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            inside = (*parents, node.name)
            first = min([node.lineno, *(decorator.lineno for decorator in node.decorator_list)])
            found.append(Scope(".".join(inside), first, node.end_lineno or node.lineno))
        children = [child for child in ast.iter_child_nodes(node) if isinstance(child, (ast.stmt, ast.excepthandler))]
        found += _python_scopes(children, inside)
    return found


class Scopes:
    """
    A file's definitions, to ask which one a line is in.
    """

    def __init__(self, path: str, text: str, index: SourceIndex):
        self.lines = text.splitlines()
        self.pattern = definition_pattern(path)
        self.spans: list[Scope] | None = None
        if posixpath.splitext(path)[1].lower() == ".py":
            try:
                self.spans = _python_scopes(index.tree(path, text).body)
            except (SyntaxError, ValueError, RecursionError):
                self.spans = None

    def name_at(self, number: int) -> str:
        """
        The innermost function, method or class line `number` is in, or '' outside them all.
        """
        if self.spans is not None:
            around = [scope for scope in self.spans if scope.first <= number <= scope.last]
            return around[-1].name if around else ""
        return self._name_above(number)

    def _name_above(self, number: int) -> str:
        """
        The nearest definition above a line that it's indented under, for a file read by pattern.
        """
        if self.pattern is None or not 0 < number <= len(self.lines):
            return ""
        here = self.pattern.match(self.lines[number - 1])
        if here:
            return _defined_name(here)
        indent = _indent(self.lines[number - 1])
        for line in reversed(self.lines[: number - 1]):
            if indent == 0:
                return ""
            if not line.strip() or _indent(line) >= indent:
                continue
            found = self.pattern.match(line)
            if found:
                return _defined_name(found)
            indent = _indent(line)
        return ""


def _defined_name(found: re.Match[str]) -> str:
    groups = found.groupdict()
    return groups.get("name") or groups.get("arrow") or groups.get("method") or ""
