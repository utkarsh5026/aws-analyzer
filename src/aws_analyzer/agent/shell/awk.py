"""
awk, the part of it that sums and picks: patterns, fields, variables, arrays, if, for (k in a), print, printf and the
usual functions, so a column can be added up, averaged or counted by another. A program is read into functions that
run on each line; there's no while loop, so it always ends, and nothing it can write to or start.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Callable

from .options import Flags, read_flags
from .patterns import LinePattern, line_pattern
from .reading import ShellError
from .session import Meter, Output, Session

_AWK = Flags(valued="Fv", longs={"field-separator": "F", "assign": "v"})
_PATTERN = re.compile(r"/((?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\[\n])*)/")
_TOKEN = re.compile(r"""
    (?P<space>(?:[ \t]|\\\n|\#[^\n]*)+)
  | (?P<number>(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)
  | (?P<text>"(?:\\.|[^"\\])*")
  | (?P<name>[A-Za-z_]\w*)
  | (?P<mark>\+\+|--|\+=|-=|\*=|/=|%=|==|!=|<=|>=|&&|\|\||!~|[{}()\[\];,\n+\-*/%^!<>=~$?:|])
""", re.X)
_LEADING = re.compile(r"\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")
_LOOKS_NUMBER = re.compile(r"\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*")
_FORMAT = re.compile(r"%(?P<flags>[-+ 0#]*)(?P<width>\d*)(?:\.(?P<digits>\d*))?(?P<kind>[a-zA-Z%])")
_ESCAPED = {"n": "\n", "t": "\t", '"': '"', "\\": "\\", "/": "/"}
_REFUSED = {"while", "do", "function", "getline", "system", "close", "printf>"}
_MOST_TEXT = 200_000
_MOST_WIDTH = 500
_MOST_DEPTH = 60
_BY_TEN = 1e16

Value = Any


class Column(str):
    """
    Text that came from a line, which compares as a number when it looks like one, as awk's fields do.
    """


class _NextLine(Exception):
    """
    `next`: leaves the rest of the program for this line.
    """


class _Finished(Exception):
    """
    `exit`: goes on to END.
    """


@dataclass
class State:
    """
    A program running: its variables and arrays, the line it's on and what it has written.
    """

    meter: Meter
    values: dict[str, Value] = field(default_factory=lambda: {"FS": " ", "OFS": " ", "ORS": "\n", "NR": 0.0, "FNR": 0.0})
    arrays: dict[str, dict[str, Value]] = field(default_factory=dict)
    line: str = ""
    columns: list[str] = field(default_factory=list)
    written: list[str] = field(default_factory=list)
    inside: set[int] = field(default_factory=set)

    def read(self, line: str) -> None:
        """
        Makes a line the one the program is on, split into its columns.
        """
        self.line = line
        self.columns = split_columns(line, as_text(self.values["FS"]))

    def column(self, place: int) -> Value:
        if place == 0:
            return Column(self.line)
        return Column(self.columns[place - 1]) if 0 < place <= len(self.columns) else ""

    def set_column(self, place: int, value: Value) -> None:
        if place == 0:
            self.read(as_text(value))
            return
        if not 0 < place <= _MOST_WIDTH:
            raise ShellError(f"awk: ${place} is not a column")
        self.columns += [""] * (place - len(self.columns))
        self.columns[place - 1] = as_text(value)
        self.line = as_text(self.values["OFS"]).join(self.columns)

    def get(self, name: str) -> Value:
        return float(len(self.columns)) if name == "NF" else self.values.get(name, "")

    def write(self, text: str) -> None:
        self.meter.use(len(text))
        self.written.append(text)


Evaluate = Callable[[State], Value]


def split_columns(line: str, separator: str) -> list[str]:
    """
    A line's columns: by runs of spaces, one character, or a regular expression.
    """
    if separator == " ":
        return line.split()
    if not line:
        return []
    if len(separator) == 1:
        return line.split(separator)
    return re.split(line_pattern(separator).compiled, line)


def as_number(value: Value) -> float:
    """
    A value as awk's arithmetic reads it: the number it starts with, 0 for none.
    """
    if isinstance(value, float):
        return value
    match = _LEADING.match(value)
    return float(match[0]) if match else 0.0


def as_text(value: Value) -> str:
    """
    A value as awk prints it: 3.0 -> '3', 2 / 3 -> '0.666667'.
    """
    if not isinstance(value, float):
        return str(value)
    return str(int(value)) if value.is_integer() and abs(value) < _BY_TEN else f"{value:.6g}"


def is_true(value: Value) -> bool:
    if isinstance(value, float):
        return value != 0
    if isinstance(value, Column) and _LOOKS_NUMBER.fullmatch(value):
        return float(value) != 0
    return value != ""


def _joined(text: str) -> str:
    if len(text) > _MOST_TEXT:
        raise ShellError("awk: a value grew too long")
    return text


def _which_first(left: Value, right: Value) -> int:
    """
    -1, 0 or 1: as numbers when both are, or look like one in the line, else as text.
    """
    if all(isinstance(side, float) or side == "" or (isinstance(side, Column) and _LOOKS_NUMBER.fullmatch(side))
           for side in (left, right)) and (isinstance(left, float) or isinstance(right, float) or (left and right)):
        first, second = as_number(left), as_number(right)
    else:
        first, second = as_text(left), as_text(right)
    return (first > second) - (first < second)


def formatted(template: str, values: list[Value]) -> str:
    """
    printf's text: %s %d %i %f %e %g %x %c %% with widths.
    """
    waiting = list(values)

    def one(found: re.Match[str]) -> str:
        kind = found["kind"]
        if kind == "%":
            return "%"
        if int(found["width"] or 0) > _MOST_WIDTH or int(found["digits"] or 0) > _MOST_WIDTH:
            raise ShellError("awk: printf's width is too large")
        value = waiting.pop(0) if waiting else ""
        spec = found[0][:-1]
        if kind in "di":
            return (spec + "d") % int(as_number(value))
        if kind in "fFeEgG":
            return found[0] % as_number(value)
        if kind in "xXo":
            return found[0] % int(as_number(value))
        if kind in "sc":
            return (spec + "s") % (as_text(value)[:1] if kind == "c" else as_text(value))
        raise ShellError(f"awk: printf has no %{kind}")

    return _joined(_FORMAT.sub(one, template))


def _swap(pattern: LinePattern, written: str, text: str, *, times: int) -> tuple[str, int]:
    """
    sub's and gsub's text: & is what matched.
    """
    def one(found: re.Match[str]) -> str:
        return re.sub(r"\\&|&", lambda mark: "&" if mark[0] == "\\&" else found[0], written)

    changed, count = pattern.compiled.subn(one, text[:pattern.reach], count=times)
    return _joined(changed + text[pattern.reach:]), count


_ARITHMETIC: dict[str, Callable[[float, float], float]] = {
    "+": lambda a, b: a + b, "-": lambda a, b: a - b, "*": lambda a, b: a * b}


def _worked(mark: str, left: Value, right: Value) -> float:
    first, second = as_number(left), as_number(right)
    if mark in _ARITHMETIC:
        return _ARITHMETIC[mark](first, second)
    if mark in "/%" and second == 0:
        raise ShellError("awk: division by zero (no line matched? guard it: if (n) print s/n)")
    try:
        return float(first / second if mark == "/" else math.fmod(first, second) if mark == "%" else first ** second)
    except (OverflowError, TypeError, ValueError):
        raise ShellError("awk: the number is too large") from None


@dataclass(frozen=True)
class _Rule:
    """
    One `pattern { action }`: when it runs ('BEGIN', 'END' or on each line) and what it does.
    """

    when: str
    test: Evaluate | None
    until: Evaluate | None
    action: Evaluate


class _Program:
    """
    Reads an awk program into _Rules, each part of it into a function of the State.
    """

    def __init__(self, source: str):
        self.tokens = self._tokens(source)
        self.at = 0
        self.depth = 0
        self.is_printing = False
        self.arrays: set[str] = set()

    @staticmethod
    def _tokens(source: str) -> list[tuple[str, str]]:
        found: list[tuple[str, str]] = []
        at = 0
        while at < len(source):
            can_divide = bool(found) and (found[-1][0] in ("number", "name", "text") or found[-1][1] in (")", "]", "$"))
            if source[at] == "/" and not can_divide:
                match = _PATTERN.match(source, at)
                if match is None:
                    raise ShellError("awk: a /pattern/ isn't closed")
                found.append(("pattern", match[1].replace("\\/", "/")))
            else:
                match = _TOKEN.match(source, at)
                if match is None:
                    raise ShellError(f"awk: {source[at]!r} isn't something it reads here")
                if match.lastgroup != "space":
                    found.append((str(match.lastgroup), match[0]))
            at = match.end()
        return found

    def _peek(self, *marks: str) -> bool:
        """
        Whether the next token is one of these marks or words.
        """
        kind, text = self.tokens[self.at] if self.at < len(self.tokens) else ("end", "")
        return kind in ("mark", "name") and text in marks

    def _take(self, *marks: str) -> str:
        """
        The next token when it's one of `marks`, else ''.
        """
        if not self._peek(*marks):
            return ""
        self.at += 1
        return self.tokens[self.at - 1][1]

    def _need(self, mark: str) -> None:
        if not self._take(mark):
            near = self.tokens[self.at][1] if self.at < len(self.tokens) else "the end"
            raise ShellError(f"awk: expected {mark} at {near!r}")

    def _skip_ends(self) -> None:
        while self._take(";", "\n"):
            pass

    def rules(self) -> list[_Rule]:
        found = []
        self._skip_ends()
        while self.at < len(self.tokens):
            found.append(self._rule())
            self._skip_ends()
        return found

    def _rule(self) -> _Rule:
        when, test, until = self._take("BEGIN", "END"), None, None
        if not when and not self._peek("{"):
            test = self._expression()
            until = self._expression() if self._take(",") else None
        action = self._block() if self._peek("{") else self._print_line
        return _Rule(when, test, until, action)

    @staticmethod
    def _print_line(state: State) -> None:
        state.write(state.line)

    def _block(self) -> Evaluate:
        self._need("{")
        steps = []
        self._skip_ends()
        while not self._take("}"):
            if self.at >= len(self.tokens):
                raise ShellError("awk: a { isn't closed")
            steps.append(self._statement())
            self._skip_ends()

        def run(state: State) -> None:
            for step in steps:
                step(state)

        return run

    def _statement(self) -> Evaluate:
        self.depth += 1
        if self.depth > _MOST_DEPTH:
            raise ShellError("awk: the program is nested too deep")
        try:
            return self._read_statement()
        finally:
            self.depth -= 1

    def _read_statement(self) -> Evaluate:
        if self._peek("{"):
            return self._block()
        if self._peek(";"):
            return lambda state: None
        word = self._take("if", "for", "print", "printf", "next", "exit", "delete")
        if word == "if":
            return self._if()
        if word == "for":
            return self._for()
        if word in ("print", "printf"):
            return self._print(word)
        if word == "delete":
            return self._delete()
        if word:
            return self._leaving(_NextLine if word == "next" else _Finished)
        return self._expression()

    @staticmethod
    def _leaving(how: type[Exception]) -> Evaluate:
        def leave(_state: State) -> None:
            raise how

        return leave

    def _if(self) -> Evaluate:
        self._need("(")
        test = self._expression()
        self._need(")")
        self._skip_lines()
        yes = self._statement()
        before = self.at
        self._skip_ends()
        no = None
        if self._take("else"):
            self._skip_lines()
            no = self._statement()
        else:
            self.at = before

        def run(state: State) -> None:
            if is_true(test(state)):
                yes(state)
            elif no is not None:
                no(state)

        return run

    def _skip_lines(self) -> None:
        while self._take("\n"):
            pass

    def _for(self) -> Evaluate:
        """
        for (key in array): the one loop there is, over an array's keys as they were when it began.
        """
        self._need("(")
        key, array = self._name(), ""
        if self._take("in"):
            array = self._name()
        if not array or not self._take(")"):
            raise ShellError("awk: the only loop here is: for (key in array)")
        self._skip_lines()
        step = self._statement()

        def run(state: State) -> None:
            for each in list(state.arrays.get(array, {})):
                state.meter.use()
                state.values[key] = Column(each)
                step(state)

        return run

    def _name(self) -> str:
        kind, text = self.tokens[self.at] if self.at < len(self.tokens) else ("end", "")
        if kind != "name":
            raise ShellError(f"awk: expected a name at {text!r}")
        self.at += 1
        return text

    def _delete(self) -> Evaluate:
        array = self._name()
        key = self._key() if self._take("[") else None

        def run(state: State) -> None:
            if key is None:
                state.arrays.pop(array, None)
            else:
                state.arrays.get(array, {}).pop(as_text(key(state)), None)

        return run

    def _print(self, word: str) -> Evaluate:
        self.is_printing = True
        parts = [] if self._peek(";", "\n", "}") or self.at >= len(self.tokens) else self._list()
        self.is_printing = False
        if self._peek(">", "|"):
            raise ShellError("awk: print can't write to a file or a command here")
        if word == "printf" and not parts:
            raise ShellError("awk: printf needs a format")

        def run(state: State) -> None:
            values = [part(state) for part in parts]
            if word == "printf":
                state.write(formatted(as_text(values[0]), values[1:]) + "\0")
            else:
                state.write(as_text(state.values["OFS"]).join(map(as_text, values)) if values else state.line)

        return run

    def _list(self) -> list[Evaluate]:
        """
        Expressions by commas, in brackets or not.
        """
        parts = [self._expression()]
        while self._take(","):
            self._skip_lines()
            parts.append(self._expression())
        return parts

    def _expression(self) -> Evaluate:
        self.depth += 1
        if self.depth > _MOST_DEPTH:
            raise ShellError("awk: the program is nested too deep")
        try:
            return self._choice()
        finally:
            self.depth -= 1

    def _choice(self) -> Evaluate:
        test = self._either()
        if not self._take("?"):
            return test
        yes = self._expression()
        self._need(":")
        no = self._expression()
        return lambda state: yes(state) if is_true(test(state)) else no(state)

    def _either(self) -> Evaluate:
        left = self._both()
        while self._take("||"):
            left = self._or(left, self._both())
        return left

    @staticmethod
    def _or(left: Evaluate, right: Evaluate) -> Evaluate:
        return lambda state: float(is_true(left(state)) or is_true(right(state)))

    def _both(self) -> Evaluate:
        left = self._member()
        while self._take("&&"):
            left = self._and(left, self._member())
        return left

    @staticmethod
    def _and(left: Evaluate, right: Evaluate) -> Evaluate:
        return lambda state: float(is_true(left(state)) and is_true(right(state)))

    def _member(self) -> Evaluate:
        left = self._match()
        while self._take("in"):
            left = self._held(left, self._name())
        return left

    @staticmethod
    def _held(key: Evaluate, array: str) -> Evaluate:
        return lambda state: float(as_text(key(state)) in state.arrays.get(array, {}))

    def _match(self) -> Evaluate:
        left = self._comparison()
        while mark := self._take("~", "!~"):
            left = self._matching(left, self._pattern_of(), is_not=mark == "!~")
        return left

    @staticmethod
    def _matching(left: Evaluate, pattern: Callable[[State], LinePattern], *, is_not: bool) -> Evaluate:
        return lambda state: float((pattern(state).search(as_text(left(state))) is None) == is_not)

    def _pattern_of(self) -> Callable[[State], LinePattern]:
        """
        A pattern after ~ or in a function: /this/, or text worked out as it runs.
        """
        if self.at < len(self.tokens) and self.tokens[self.at][0] == "pattern":
            made = line_pattern(self.tokens[self.at][1])
            self.at += 1
            return lambda state: made
        source = self._joined_text()
        kept: dict[str, LinePattern] = {}

        def pattern(state: State) -> LinePattern:
            text = as_text(source(state))
            if text not in kept:
                kept.clear()
                kept[text] = line_pattern(text)
            return kept[text]

        return pattern

    def _comparison(self) -> Evaluate:
        left = self._joined_text()
        marks = ("<", "<=", "==", "!=", ">=") if self.is_printing else ("<", "<=", "==", "!=", ">=", ">")
        mark = self._take(*marks)
        if not mark:
            return left
        right = self._joined_text()
        holds: dict[str, Callable[[int], bool]] = {
            "<": lambda way: way < 0, "<=": lambda way: way <= 0, "==": lambda way: way == 0, "!=": lambda way: way != 0,
            ">=": lambda way: way >= 0, ">": lambda way: way > 0}
        return lambda state: float(holds[mark](_which_first(left(state), right(state))))

    def _joined_text(self) -> Evaluate:
        """
        Values side by side, which awk joins.
        """
        parts = [self._sum()]
        while self._starts_value():
            parts.append(self._sum())
        if len(parts) == 1:
            return parts[0]
        return lambda state: _joined("".join(as_text(part(state)) for part in parts))

    def _starts_value(self) -> bool:
        if self.at >= len(self.tokens):
            return False
        kind, text = self.tokens[self.at]
        return kind in ("number", "text") or (kind == "name" and text not in ("in", "else")) or (
            kind == "mark" and text in ("$", "(", "!", "++", "--"))

    def _sum(self) -> Evaluate:
        left = self._product()
        while mark := self._take("+", "-"):
            left = self._work(mark, left, self._product())
        return left

    def _product(self) -> Evaluate:
        left = self._signed()
        while mark := self._take("*", "/", "%"):
            left = self._work(mark, left, self._signed())
        return left

    @staticmethod
    def _work(mark: str, left: Evaluate, right: Evaluate) -> Evaluate:
        return lambda state: _worked(mark, left(state), right(state))

    def _signed(self) -> Evaluate:
        mark = self._take("-", "+", "!")
        if not mark:
            return self._power()
        value = self._signed()
        if mark == "!":
            return lambda state: float(not is_true(value(state)))
        return lambda state: as_number(value(state)) * (-1 if mark == "-" else 1)

    def _power(self) -> Evaluate:
        left = self._changed()
        return self._work("^", left, self._signed()) if self._take("^") else left

    def _changed(self) -> Evaluate:
        """
        A value, or one being set: x = 1, x += $2, x++, ++x, n[$1]++.
        """
        before = self._take("++", "--")
        value, put = self._value()
        mark = before or self._take("++", "--", "=", "+=", "-=", "*=", "/=", "%=")
        if not mark:
            return value
        if put is None:
            raise ShellError(f"awk: {mark} needs a name, a column or an array's item before it")
        if mark in ("++", "--"):
            return self._stepping(value, put, 1.0 if mark == "++" else -1.0, is_before=bool(before))
        amount = self._expression()

        def run(state: State) -> Value:
            new = amount(state) if mark == "=" else _worked(mark[0], value(state), amount(state))
            put(state, new)
            return new

        return run

    @staticmethod
    def _stepping(value: Evaluate, put: Callable[[State, Value], None], by: float, *, is_before: bool) -> Evaluate:
        def run(state: State) -> float:
            was = as_number(value(state))
            put(state, was + by)
            return was + by if is_before else was

        return run

    def _value(self) -> tuple[Evaluate, Callable[[State, Value], None] | None]:
        """
        (what the next value is, how to set it when it can be set).
        """
        if self.at >= len(self.tokens):
            raise ShellError("awk: the program ends too soon")
        kind, text = self.tokens[self.at]
        self.at += 1
        if kind == "number":
            number = float(text)
            return (lambda state: number), None
        if kind == "text":
            said = re.sub(r"\\(.)", lambda found: _ESCAPED.get(found[1], found[0]), text[1:-1])
            return (lambda state: said), None
        if kind == "pattern":
            pattern = line_pattern(text)
            return (lambda state: float(pattern.search(state.line) is not None)), None
        if kind == "name":
            return self._named(text)
        if text == "$":
            place, _ = self._value()
            return (lambda state: state.column(int(as_number(place(state)))),
                    lambda state, value: state.set_column(int(as_number(place(state))), value))
        if text == "(":
            return self._in_brackets(), None
        raise ShellError(f"awk: {text!r} isn't expected there")

    def _in_brackets(self) -> Evaluate:
        was_printing, self.is_printing = self.is_printing, False
        parts = self._list()
        self._need(")")
        self.is_printing = was_printing
        if len(parts) == 1:
            return parts[0]
        return lambda state: as_text(state.values["OFS"]).join(as_text(part(state)) for part in parts)

    def _key(self) -> Evaluate:
        """
        An array's key, up to its ].
        """
        parts = self._list()
        self._need("]")
        return lambda state: ",".join(as_text(part(state)) for part in parts)

    def _named(self, name: str) -> tuple[Evaluate, Callable[[State, Value], None] | None]:
        if name in _REFUSED:
            raise ShellError(f"awk: there's no {name} here; for (key in array) is the only loop")
        if name in _FUNCTIONS and (self._peek("(") or name == "length"):
            return self._function(name), None
        if self._take("["):
            key = self._key()
            return (lambda state: state.arrays.get(name, {}).get(as_text(key(state)), ""),
                    lambda state, value: _put_item(state, name, as_text(key(state)), value))
        if self._peek("("):
            raise ShellError(f"awk: there's no function {name}; it has {', '.join(_FUNCTIONS)}")
        return (lambda state: state.get(name)), (lambda state, value: state.values.__setitem__(name, value))

    def _function(self, name: str) -> Evaluate:
        if not self._take("("):
            return lambda state: float(len(state.line))
        was_printing, self.is_printing = self.is_printing, False
        run = self._splitting(name) if name in ("split", "sub", "gsub", "match") else self._plain(name)
        self._need(")")
        self.is_printing = was_printing
        return run

    def _plain(self, name: str) -> Evaluate:
        if name == "length" and self.at < len(self.tokens) and self.tokens[self.at][0] == "name" and (
                self.tokens[self.at + 1:self.at + 2] == [("mark", ")")]):
            named = self._name()
            return lambda state: float(len(state.arrays[named]) if named in state.arrays else len(as_text(state.get(named))))
        parts = [] if self._peek(")") else self._list()
        work = _FUNCTIONS[name]

        def run(state: State) -> Value:
            values = [part(state) for part in parts] or [Column(state.line)]
            try:
                return work(*values)
            except TypeError:
                raise ShellError(f"awk: {name} takes other values than it was given") from None
            except (ValueError, OverflowError):
                raise ShellError(f"awk: {name} can't work that out") from None

        return run

    def _splitting(self, name: str) -> Evaluate:
        """
        The functions that take a pattern or fill an array: split, sub, gsub, match.
        """
        if name in ("sub", "gsub"):
            return self._swapping(name)
        text = self._expression()
        self._need(",")
        if name == "match":
            pattern = self._pattern_of()
            return lambda state: _matched_at(pattern(state), as_text(text(state)))
        array = self._name()
        separator = self._pattern_of() if self._take(",") else None

        def run(state: State) -> float:
            by = separator(state).source if separator is not None else as_text(state.values["FS"])
            parts = split_columns(as_text(text(state)), by)
            state.arrays[array] = {str(place): Column(part) for place, part in enumerate(parts, 1)}
            return float(len(parts))

        return run

    def _swapping(self, name: str) -> Evaluate:
        pattern = self._pattern_of()
        self._need(",")
        written = self._expression()
        value, put = self._value() if self._take(",") else (
            lambda state: state.column(0), lambda state, new: state.set_column(0, new))
        if put is None:
            raise ShellError(f"awk: {name}'s third part must be a name or a column")

        def run(state: State) -> float:
            changed, count = _swap(pattern(state), as_text(written(state)), as_text(value(state)),
                                   times=1 if name == "sub" else 0)
            if count:
                put(state, changed)
            return float(count)

        return run


def _put_item(state: State, array: str, key: str, value: Value) -> None:
    state.arrays.setdefault(array, {})[key] = value


def _matched_at(pattern: LinePattern, text: str) -> float:
    match = pattern.search(text)
    return float(match.start() + 1) if match else 0.0


def _part_of(text: Value, start: Value, length: Value = math.inf) -> str:
    """
    substr: `length` characters from place `start`, counted from 1.
    """
    first = round(as_number(start))
    last = math.inf if length == math.inf else first + round(as_number(length))
    whole = as_text(text)
    return whole[max(0, first - 1):len(whole) if last == math.inf else max(0, int(last) - 1)]


_FUNCTIONS: dict[str, Callable[..., Value]] = {
    "length": lambda text: float(len(as_text(text))),
    "substr": _part_of,
    "index": lambda text, part: float(as_text(text).find(as_text(part)) + 1),
    "tolower": lambda text: as_text(text).lower(),
    "toupper": lambda text: as_text(text).upper(),
    "int": lambda number: float(int(as_number(number))),
    "sqrt": lambda number: math.sqrt(as_number(number)),
    "log": lambda number: math.log(as_number(number)),
    "exp": lambda number: math.exp(as_number(number)),
    "sprintf": lambda template, *values: formatted(as_text(template), list(values)),
    "split": lambda: None, "sub": lambda: None, "gsub": lambda: None, "match": lambda: None,
}


def _is_in_range(state: State, place: int, rule: _Rule) -> bool:
    """
    Whether a `from, to` rule holds for this line, which it does from one to the other.
    """
    assert rule.test is not None and rule.until is not None
    if place not in state.inside:
        if not is_true(rule.test(state)):
            return False
        state.inside.add(place)
    if is_true(rule.until(state)):
        state.inside.discard(place)
    return True


def _run_on_line(state: State, rules: list[_Rule]) -> None:
    for place, rule in enumerate(rules):
        if rule.when:
            continue
        if rule.until is not None:
            holds = _is_in_range(state, place, rule)
        else:
            holds = rule.test is None or is_true(rule.test(state))
        if holds:
            rule.action(state)


def _run_program(state: State, rules: list[_Rule], inputs: list[tuple[str, list[str]]]) -> None:
    """
    BEGIN's rules, then each line's, then END's.
    """
    try:
        for rule in rules:
            if rule.when == "BEGIN":
                rule.action(state)
        for name, lines in inputs:
            state.values.update(FNR=0.0, FILENAME=name)
            for line in lines:
                state.meter.use()
                state.values["NR"] += 1.0
                state.values["FNR"] += 1.0
                state.read(line)
                try:
                    _run_on_line(state, rules)
                except _NextLine:
                    continue
    except _Finished:
        pass
    try:
        for rule in rules:
            if rule.when == "END":
                rule.action(state)
    except (_Finished, _NextLine):
        pass


def run_awk(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    awk [-F SEP] [-v name=value] 'pattern {action}' [file ...]: columns picked, summed and counted.
    """
    options = 0
    while options < len(args) and args[options].startswith("-") and args[options] != "-":
        options += 2 if args[options] in ("-F", "-v") else 1
    given = read_flags("awk", args[:options], _AWK)
    words = args[options:]
    if not words:
        raise ShellError("awk: give a program, like: awk '{print $1}'")
    rules = _Program(words[0]).rules()
    state = State(shell.meter)
    if given.has("F"):
        state.values["FS"] = given.value("F").replace("\\t", "\t")
    for text in given.values("v"):
        name, _, value = text.partition("=")
        state.values[name] = Column(value)
    needs_lines = any(rule.when != "BEGIN" for rule in rules)
    _run_program(state, rules, shell.inputs("awk", words[1:], piped) if needs_lines else [])
    text = "".join(part[:-1] if part.endswith("\0") else part + "\n" for part in state.written)
    lines = text.split("\n")
    return Output(lines[:-1] if lines[-1] == "" else lines)
