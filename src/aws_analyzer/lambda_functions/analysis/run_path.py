"""
Which lines of a function's code one run went through, worked out from where it stopped: a traceback names the line
that failed, so the lines before it in the same function ran, the ones after it didn't, and the ones behind an `if`
or in a loop may have. Read with Python's ast module, never run. Also which code line wrote each log line (its text
matched against the function's print and logger calls), and the calls before the failure that look like writes, since
what they did stays done when the run fails. Pure.
"""

from __future__ import annotations

import ast
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field

RAN, MAYBE, STOPPED, NOT_REACHED = "ran", "maybe", "stopped", "not reached"

_LOG_METHODS = frozenset({"debug", "info", "warning", "warn", "error", "exception", "critical", "log"})

_LEAST_LITERAL = 5

_ALWAYS_WRITES = frozenset({
    "commit", "execute", "executemany", "insert_one", "insert_many", "publish", "save", "upload_file",
    "upload_fileobj", "put_item", "put_object", "bulk_write", "to_sql",
})

_WRITES_ON_A_STORE = frozenset({"insert", "update", "delete", "write", "send", "create", "put", "post", "patch"})

_STORE_NAME_RE = re.compile(
    r"(?:^|_)(db|database|conn|connection|cur|cursor|session|client|table|repo|store|"
    r"queue|warehouse|api|http|requests)$",
    re.IGNORECASE)

_ONLY_READS_RE = re.compile(r"\s*(select|show|describe|explain|with)\b", re.IGNORECASE)


_FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
_OWN_RETURNS = (*_FUNCTIONS, ast.Lambda, ast.ClassDef)


@dataclass
class WriteCall:
    """
    A call that looks like it changes something outside the function, by its name: its line and the call as written.
    """

    line: int
    code: str


@dataclass
class RunPath:
    """
    One function of the code as a run went through it: its name, first and last line, and each line's state: 'ran',
    'maybe' (behind an `if`, in a loop, or after the run was last seen), 'stopped' (the line that failed) or
    'not reached'. `writes` are the calls that look like writes, whatever their line's state.
    """

    function: str
    start: int
    end: int
    states: dict[int, str] = field(default_factory=dict)
    writes: list[WriteCall] = field(default_factory=list)


def _spans_line(node: ast.AST, line: int) -> bool:
    return node.lineno <= line <= (node.end_lineno or node.lineno)


def _blocks(node: ast.stmt) -> list[list[ast.stmt]]:
    """
    The blocks of statements under a compound statement, in order: its body, its handlers' or cases', its else and
    its finally.
    """
    blocks = [getattr(node, "body", [])]
    blocks.extend(branch.body for branch in [*getattr(node, "handlers", []), *getattr(node, "cases", [])])
    blocks.extend([getattr(node, "orelse", []), getattr(node, "finalbody", [])])
    return [block for block in blocks if block and isinstance(block[0], ast.stmt)]


def _may_return(node: ast.AST) -> bool:
    """
    Whether a statement can end the function early. A `continue` or `break` can't, and a function defined inside it
    returns for itself.
    """
    if isinstance(node, _OWN_RETURNS):
        return False
    return isinstance(node, ast.Return) or any(_may_return(child) for child in ast.iter_child_nodes(node))


def _runs_its_body(node: ast.stmt) -> bool:
    """
    Whether passing a compound statement means its whole body ran: a `with` that hides no error, or a `try` whose
    handlers all raise again, since one that carries on may have cut the body short.
    """
    if isinstance(node, (ast.With, ast.AsyncWith)):
        return not any("suppress(" in ast.unparse(item.context_expr) for item in node.items)
    return isinstance(node, ast.Try) and all(isinstance(each.body[-1], ast.Raise) for each in node.handlers)


class _Marker:
    """
    Marks each line of a function's statements for a run that stopped at `line`, or that finished.
    """

    def __init__(self, line: int, *, finished: bool = False) -> None:
        self.line = line
        self.has_finished = finished
        self.states: dict[int, str] = {}

    def _fill(self, node: ast.stmt, state: str) -> None:
        for number in range(node.lineno, (node.end_lineno or node.lineno) + 1):
            self.states[number] = state

    def _passed(self, node: ast.stmt, state: str) -> None:
        """
        A statement the run went past: itself `state`, and what's under it only maybe, but for a body that always
        runs.
        """
        self._fill(node, state)
        always = _runs_its_body(node)
        for place, block in enumerate(_blocks(node)):
            self.went_through(block, state if always and place == 0 else MAYBE)

    def went_through(self, statements: list[ast.stmt], state: str = RAN) -> None:
        """
        A block the run got to the end of. A finished run may have returned early instead, so what follows a statement
        that can return only may have run; one that stopped further on did pass them all.
        """
        for node in statements:
            self._passed(node, state)
            if self.has_finished and _may_return(node):
                state = MAYBE

    def stopped(self, statements: list[ast.stmt], in_loop: bool = False) -> None:
        """
        A run that stopped at self.line, somewhere in `statements`: what's before ran, what's after didn't (in a
        loop, an earlier round may have run it).
        """
        after = MAYBE if in_loop else NOT_REACHED
        is_past = False
        for node in statements:
            if is_past:
                self._fill(node, after)
            elif _spans_line(node, self.line):
                self._inside(node, in_loop, after)
                is_past = True
            else:
                self._passed(node, RAN)

    def _inside(self, node: ast.stmt, in_loop: bool, after: str) -> None:
        """
        The statement the run stopped in: a simple one is where it stopped; a compound one ran up to the block that
        holds the line, and its other blocks are another branch.
        """
        self._fill(node, RAN)
        loops = in_loop or isinstance(node, (ast.For, ast.AsyncFor, ast.While))
        is_try = isinstance(node, ast.Try)
        for block in _blocks(node):
            if block[0].lineno <= self.line <= (block[-1].end_lineno or block[-1].lineno):
                self.stopped(block, loops)
                continue
            for inner in block:
                self._fill(inner, MAYBE if is_try else after)
        self.states[self.line] = STOPPED


def _function_holding(tree: ast.Module, line: int) -> ast.FunctionDef | ast.AsyncFunctionDef | None:
    """
    The innermost function `line` is in; None for code outside any.
    """
    holding = [node for node in ast.walk(tree) if isinstance(node, _FUNCTIONS) and _spans_line(node, line)]
    return min(holding, key=lambda node: node.end_lineno - node.lineno) if holding else None


def _looks_like_a_write(call: ast.Call) -> bool:
    if not isinstance(call.func, ast.Attribute):
        return False
    method = call.func.attr
    first = call.args[0] if call.args else None
    if isinstance(first, ast.Constant) and _ONLY_READS_RE.match(str(first.value)) and method.startswith("execute"):
        return False
    if method in _ALWAYS_WRITES:
        return True
    receiver = ast.unparse(call.func.value).split("(")[0].split(".")[-1]
    return method in _WRITES_ON_A_STORE and bool(_STORE_NAME_RE.search(receiver))


def _write_calls(function: ast.AST) -> list[WriteCall]:
    calls = [node for node in ast.walk(function) if isinstance(node, ast.Call) and _looks_like_a_write(node)]
    return [WriteCall(call.lineno, ast.unparse(call)) for call in sorted(calls, key=lambda call: call.lineno)]


def _parsed_module(source: str) -> ast.Module | None:
    try:
        return ast.parse(source)
    except (SyntaxError, ValueError):
        return None


def run_path(source: str, line: int, *, stopped: bool = False, last_seen: bool = False) -> RunPath | None:
    """
    How a run went through the function that holds `line` of a Python file. `stopped` says the run failed on that line;
    `last_seen` that the line is only the last one known to have run (its log line is the run's last), so what's after
    may have run; neither, that the run finished. None when the file doesn't parse or the line is in no function.
    """
    tree = _parsed_module(source)
    function = _function_holding(tree, line) if tree is not None else None
    if function is None:
        return None
    marker = _Marker(line, finished=not stopped and not last_seen)
    if stopped or last_seen:
        marker.states[function.lineno] = RAN
        marker.stopped(function.body)
    else:
        marker.went_through(function.body)
    states = {number: state for number, state in marker.states.items() if number}
    for number in range(function.lineno, function.body[0].lineno):
        states[number] = STOPPED if stopped and number == line else RAN
    if last_seen:
        states = {number: MAYBE if state == NOT_REACHED else RAN if state == STOPPED else state
                  for number, state in states.items()}
    return RunPath(function.name, function.lineno, function.end_lineno or function.lineno, states,
                   _write_calls(function))


def _template(message: ast.expr) -> str:
    """
    The regular expression a logged message's text matches: its written parts as they are, and .*? for what's filled in
    (an f-string's values, a %s or a {}); '' when it writes too little to tell it from another line.
    """
    if isinstance(message, ast.JoinedStr):
        parts = [str(part.value) if isinstance(part, ast.Constant) else None for part in message.values]
    elif isinstance(message, ast.Constant) and isinstance(message.value, str):
        pieces = re.split(r"%[-+ 0#]*\d*(?:\.\d+)?[sdrfgxi]", message.value)
        parts = [part for piece in pieces for part in (piece, None)][:-1]
    else:
        return ""
    written = "".join(part for part in parts if part)
    if len(re.sub(r"[\W_]", "", written)) < _LEAST_LITERAL:
        return ""
    return "".join(re.escape(part) if part is not None else ".*?" for part in parts)


def _log_calls(function: ast.AST) -> Iterator[tuple[int, str]]:
    """
    (line, template) of each print and logger call in a function whose message can be told apart.
    """
    for node in ast.walk(function):
        if not isinstance(node, ast.Call) or not node.args:
            continue
        is_print = isinstance(node.func, ast.Name) and node.func.id == "print"
        is_logger = isinstance(node.func, ast.Attribute) and node.func.attr in _LOG_METHODS
        template = _template(node.args[0]) if is_print or is_logger else ""
        if template:
            yield node.lineno, template


def logging_lines(source: str, near: int, texts: Iterable[str]) -> list[int | None]:
    """
    For each logged text, the line of the function holding line `near` that wrote it: the one print or logger call whose
    message it matches. None for a text no call matches, or more than one.
    """
    logged = list(texts)
    tree = _parsed_module(source)
    function = _function_holding(tree, near) if tree is not None else None
    if function is None:
        return [None] * len(logged)
    calls = [(line, re.compile(template, re.DOTALL)) for line, template in _log_calls(function)]
    found = []
    for text in logged:
        matching = {line for line, template in calls if template.fullmatch(text.strip())}
        found.append(matching.pop() if len(matching) == 1 else None)
    return found
