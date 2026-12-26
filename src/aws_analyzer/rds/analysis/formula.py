"""
How many connections a database allows, pure. A parameter group writes max_connections as a number or as a formula over
the instance's memory, like 'LEAST({DBInstanceClassMemory/9531392},5000)', which is worked out here without running it.
"""

from __future__ import annotations

import ast
import math
import operator
from typing import Callable

_BYTES_PER_GB = 1024 ** 3
_OPERATORS: dict[type, Callable[[float, float], float]] = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
}
_FUNCTIONS: dict[str, Callable[..., float]] = {
    "least": min, "greatest": max, "sum": lambda *values: sum(values), "log": math.log2,
}
_MEMORY = "dbinstanceclassmemory"
_VCPUS = "dbinstancevcpu"


def _value(node: ast.AST, known: dict[str, float]) -> float:
    """
    What one part of the formula comes to. Raises ValueError for anything but numbers, the names in `known`, the four
    operations and RDS's four functions.
    """
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.Name) and node.id in known:
        return known[node.id]
    if isinstance(node, ast.BinOp) and type(node.op) in _OPERATORS:
        return _OPERATORS[type(node.op)](_value(node.left, known), _value(node.right, known))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCTIONS:
        return _FUNCTIONS[node.func.id](*(_value(argument, known) for argument in node.args))
    raise ValueError("not a parameter group's formula")


def connections_allowed(formula: str, memory_gb: float | None, vcpus: int | None = None) -> int | None:
    """
    What a max_connections value comes to on an instance with that much memory: '500' -> 500. None for a formula it can't
    read, or one that needs the memory of an instance class it doesn't know.
    """
    known = {_MEMORY: memory_gb * _BYTES_PER_GB} if memory_gb else {}
    if vcpus:
        known[_VCPUS] = float(vcpus)
    text = formula.strip().lower().replace("{", "(").replace("}", ")")
    try:
        allowed = _value(ast.parse(text, mode="eval").body, known)
    except (ValueError, SyntaxError, TypeError, ZeroDivisionError):
        return None
    return int(allowed) if allowed > 0 else None
