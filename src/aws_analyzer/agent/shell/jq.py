"""
jq, enough of it to read JSON results and JSON Lines logs: paths, [], pipes, commas, comparisons, arithmetic, objects
and arrays, text with \\(...) in it, select, map, group_by, sort_by and the usual functions. A program is read into
functions that give each input's results; there are no loops or definitions, so it always ends.
"""

from __future__ import annotations

import json
import re
from functools import cmp_to_key
from typing import Any, Callable, Iterator

from .options import Flags, read_flags
from .patterns import line_pattern
from .reading import ShellError
from .session import Output, Session

_JQ = Flags(switches="rcsenj", ignored="CMSa", longs={"raw-output": "r", "compact-output": "c", "slurp": "s",
                                                     "null-input": "n", "exit-status": "e", "join-output": "j"})
_TOKEN = re.compile(r"""
    (?P<space>\s+|\#[^\n]*)
  | (?P<number>\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)
  | (?P<field>\.[A-Za-z_]\w*)
  | (?P<name>@?[A-Za-z_]\w*)
  | (?P<mark>\.\.|//|==|!=|<=|>=|[.\[\]{}()|,:;?+\-*/%<>])
""", re.X)
_KINDS = {type(None): 0, bool: 1, int: 3, float: 3, str: 4, list: 5, dict: 6}
_KIND_NAMES = {type(None): "null", bool: "boolean", int: "number", float: "number", str: "string", list: "array",
               dict: "object"}
_MOST_DEPTH = 60
_SHOWN = 60

Results = Callable[[Any], Iterator[Any]]


def _is_true(value: Any) -> bool:
    return value is not None and value is not False


def _order(left: Any, right: Any) -> int:
    """
    jq's order: null, false, true, numbers, text, arrays, objects.
    """
    first, second = _KINDS[type(left)], _KINDS[type(right)]
    if first != second:
        return first - second
    if isinstance(left, list):
        for one, other in zip(left, right):
            if way := _order(one, other):
                return way
        return len(left) - len(right)
    if isinstance(left, dict):
        return _order([sorted(left), [left[key] for key in sorted(left)]],
                      [sorted(right), [right[key] for key in sorted(right)]])
    return 0 if left is None else (left > right) - (left < right)


_BY_ORDER = cmp_to_key(_order)


def _glimpse(value: Any) -> str:
    text = json.dumps(value, ensure_ascii=False)
    return text if len(text) <= _SHOWN else text[:_SHOWN] + "..."


def _kind_name(value: Any) -> str:
    return _KIND_NAMES[type(value)]


def _item(value: Any, key: Any) -> Any:
    """
    value[key], null where there's none.
    """
    if value is None:
        return None
    if isinstance(value, dict) and isinstance(key, str):
        return value.get(key)
    if isinstance(value, list) and isinstance(key, (int, float)) and not isinstance(key, bool):
        place = int(key)
        return value[place] if -len(value) <= place < len(value) else None
    raise ShellError(f"jq: {_kind_name(value)} {_glimpse(value)} has no {_glimpse(key)}"
                     + (f"; its keys are {', '.join(list(value)[:10])}" if isinstance(value, dict) else ""))


def _each(value: Any) -> Iterator[Any]:
    if isinstance(value, dict):
        return iter(value.values())
    if isinstance(value, list):
        return iter(value)
    raise ShellError(f"jq: [] needs an array or an object, not {_kind_name(value)} {_glimpse(value)}")


def _below(value: Any) -> Iterator[Any]:
    """
    `..`: a value and everything in it.
    """
    yield value
    if isinstance(value, (dict, list)):
        for each in _each(value):
            yield from _below(each)


def _as_array(value: Any) -> list[Any]:
    if not isinstance(value, list):
        raise ShellError(f"jq: that needs an array, not {_kind_name(value)} {_glimpse(value)}")
    return value


def _as_text(value: Any) -> str:
    return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _need_text(value: Any) -> str:
    if not isinstance(value, str):
        raise ShellError(f"jq: that needs text, not {_kind_name(value)} {_glimpse(value)}")
    return value


def _need_number(value: Any) -> int | float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ShellError(f"jq: that needs a number, not {_kind_name(value)} {_glimpse(value)}")
    return value


def _added(left: Any, right: Any) -> Any:
    if left is None or right is None:
        return right if left is None else left
    if _kind_name(left) != _kind_name(right) or isinstance(left, bool):
        raise ShellError(f"jq: {_kind_name(left)} and {_kind_name(right)} can't be added")
    return {**left, **right} if isinstance(left, dict) else left + right


def _calculated(mark: str, left: Any, right: Any) -> Any:
    if mark == "+":
        return _added(left, right)
    if mark == "-" and isinstance(left, list):
        gone = _as_array(right)
        return [each for each in left if each not in gone]
    first, second = _need_number(left), _need_number(right)
    if mark in "/%" and second == 0:
        raise ShellError("jq: division by zero")
    if mark == "/":
        result = first / second
        return int(result) if result.is_integer() else result
    return first - second if mark == "-" else first * second if mark == "*" else int(first) % int(second)


def _holds(mark: str, left: Any, right: Any) -> bool:
    way = _order(left, right)
    return {"==": way == 0, "!=": way != 0, "<": way < 0, "<=": way <= 0, ">": way > 0, ">=": way >= 0}[mark]


def _row(value: Any, separator: str) -> str:
    """
    @tsv's and @csv's line.
    """
    cells = []
    for each in _as_array(value):
        text = "" if each is None else _as_text(each)
        cells.append('"' + text.replace('"', '""') + '"' if separator == "," and isinstance(each, str)
                     else text.replace("\t", "\\t").replace("\n", "\\n"))
    return separator.join(cells)


def _number_from(value: Any) -> int | float:
    try:
        return value if isinstance(value, (int, float)) else json.loads(_need_text(value))
    except ValueError:
        raise ShellError(f"jq: {_glimpse(value)} isn't a number") from None


def _length(value: Any) -> int | float:
    if value is None:
        return 0
    return abs(value) if isinstance(value, (int, float)) else len(value)


def _keys(value: Any) -> list[Any]:
    return sorted(value) if isinstance(value, dict) else list(range(len(_as_array(value))))


def _all_added(value: Any) -> Any:
    total = None
    for each in _each(value):
        total = _added(total, each)
    return total


def _flat(value: Any) -> list[Any]:
    return [each for item in _as_array(value) for each in (_flat(item) if isinstance(item, list) else [item])]


def _unique(items: list[Any]) -> list[Any]:
    found: list[Any] = []
    for each in sorted(items, key=_BY_ORDER):
        if not found or _order(found[-1], each):
            found.append(each)
    return found


_PLAIN: dict[str, Callable[[Any], Any]] = {
    "length": _length, "keys": _keys, "add": _all_added, "flatten": _flat,
    "not": lambda value: not _is_true(value),
    "sort": lambda value: sorted(_as_array(value), key=_BY_ORDER),
    "unique": lambda value: _unique(_as_array(value)),
    "reverse": lambda value: _as_array(value)[::-1],
    "first": lambda value: _item(_as_array(value), 0),
    "last": lambda value: _item(_as_array(value), -1),
    "min": lambda value: min(_as_array(value), key=_BY_ORDER, default=None),
    "max": lambda value: max(_as_array(value), key=_BY_ORDER, default=None),
    "any": lambda value: any(map(_is_true, _each(value))),
    "all": lambda value: all(map(_is_true, _each(value))),
    "type": _kind_name, "tostring": _as_text, "tonumber": _number_from,
    "tojson": lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":")),
    "ascii_downcase": lambda value: _need_text(value).lower(),
    "ascii_upcase": lambda value: _need_text(value).upper(),
    "floor": lambda value: int(_need_number(value) // 1),
    "ceil": lambda value: int(-(-_need_number(value) // 1)),
    "round": lambda value: int((_need_number(value) + 0.5) // 1),
    "to_entries": lambda value: [{"key": key, "value": each} for key, each in dict(value).items()],
    "from_entries": lambda value: {str(_item(each, "key")): _item(each, "value") for each in _as_array(value)},
    "@tsv": lambda value: _row(value, "\t"), "@csv": lambda value: _row(value, ","),
}


def _json_in(value: Any) -> Any:
    try:
        return json.loads(_need_text(value))
    except ValueError:
        raise ShellError(f"jq: {_glimpse(value)} isn't JSON") from None


_PLAIN["fromjson"] = _json_in


def _tests(value: Any, wanted: Any, flags: Any = "") -> bool:
    return line_pattern(_need_text(wanted), any_case="i" in str(flags)).search(_need_text(value)) is not None


def _contains(value: Any, wanted: Any) -> bool:
    if isinstance(value, dict) and isinstance(wanted, dict):
        return all(key in value and _contains(value[key], wanted[key]) for key in wanted)
    if isinstance(value, list) and isinstance(wanted, list):
        return all(any(_contains(each, one) for each in value) for one in wanted)
    return wanted in value if isinstance(value, str) and isinstance(wanted, str) else _order(value, wanted) == 0


def _has(value: Any, key: Any) -> bool:
    return key in value if isinstance(value, dict) else 0 <= _need_number(key) < len(_as_array(value))


_WITH_VALUES: dict[str, Callable[..., Any]] = {
    "test": _tests, "contains": _contains, "has": _has,
    "startswith": lambda value, start: _need_text(value).startswith(_need_text(start)),
    "endswith": lambda value, end: _need_text(value).endswith(_need_text(end)),
    "split": lambda value, by: _need_text(value).split(_need_text(by)) if by else list(_need_text(value)),
    "join": lambda value, by: _need_text(by).join("" if each is None else _as_text(each) for each in _as_array(value)),
    "ltrimstr": lambda value, start: value.removeprefix(start) if isinstance(value, str) else value,
    "rtrimstr": lambda value, end: value.removesuffix(end) if isinstance(value, str) else value,
}


def _grouped(items: list[Any], by: Results) -> list[tuple[Any, list[Any]]]:
    """
    Items by what `by` gives of each, in order: [(key, the items with it), ...].
    """
    found: list[tuple[Any, list[Any]]] = []
    for key, each in sorted(((list(by(each)), each) for each in items), key=lambda pair: _BY_ORDER(pair[0])):
        if found and _order(found[-1][0], key) == 0:
            found[-1][1].append(each)
        else:
            found.append((key, [each]))
    return found


def _selected(value: Any, by: Results) -> Iterator[Any]:
    for kept in by(value):
        if _is_true(kept):
            yield value


_WITH_PROGRAM: dict[str, Callable[[Any, Results], Iterator[Any]]] = {
    "select": _selected,
    "map": lambda value, by: iter([[got for each in _each(value) for got in by(each)]]),
    "map_values": lambda value, by: iter([{key: next(by(each), None) for key, each in dict(value).items()}]),
    "sort_by": lambda value, by: iter([[each for _, same in _grouped(_as_array(value), by) for each in same]]),
    "group_by": lambda value, by: iter([[same for _, same in _grouped(_as_array(value), by)]]),
    "unique_by": lambda value, by: iter([[same[0] for _, same in _grouped(_as_array(value), by)]]),
    "min_by": lambda value, by: iter([(_grouped(_as_array(value), by) or [(None, [None])])[0][1][0]]),
    "max_by": lambda value, by: iter([(_grouped(_as_array(value), by) or [(None, [None])])[-1][1][-1]]),
    "any": lambda value, by: iter([any(_is_true(got) for each in _each(value) for got in by(each))]),
    "all": lambda value, by: iter([all(_is_true(got) for each in _each(value) for got in by(each))]),
}


class _Filter:
    """
    Reads a jq program into a function that gives a value's results.
    """

    def __init__(self, source: str):
        self.tokens: list[tuple[str, Any]] = []
        self.at = 0
        self.depth = 0
        self._read_tokens(source)

    def _read_tokens(self, source: str) -> None:
        at = 0
        while at < len(source):
            if source[at] == '"':
                parts, at = self._read_text(source, at + 1)
                self.tokens.append(("text", parts))
                continue
            match = _TOKEN.match(source, at)
            if match is None:
                raise ShellError(f"jq: {source[at]!r} isn't something it reads here")
            if match.lastgroup != "space":
                self.tokens.append((str(match.lastgroup), match[0]))
            at = match.end()

    @staticmethod
    def _read_text(source: str, at: int) -> tuple[list[str | Results], int]:
        """
        A text's parts, words and the programs in \\(...), and the place after its closing quote.
        """
        parts: list[str | Results] = []
        said = ""
        while at < len(source) and source[at] != '"':
            if source[at] != "\\":
                said += source[at]
                at += 1
            elif source[at + 1:at + 2] == "(":
                end = _closing(source, at + 2)
                parts += [said, _Filter(source[at + 2:end]).whole()]
                said, at = "", end + 1
            else:
                said += {"n": "\n", "t": "\t"}.get(source[at + 1:at + 2], source[at + 1:at + 2])
                at += 2
        if at >= len(source):
            raise ShellError('jq: a " isn\'t closed')
        return [*parts, said], at + 1

    def _take(self, *marks: str) -> str:
        if self.at < len(self.tokens) and self.tokens[self.at][0] in ("mark", "name") and self.tokens[self.at][1] in marks:
            self.at += 1
            return str(self.tokens[self.at - 1][1])
        return ""

    def _need(self, mark: str) -> None:
        if not self._take(mark):
            near = self.tokens[self.at][1] if self.at < len(self.tokens) else "the end"
            raise ShellError(f"jq: expected {mark} at {near!r}")

    def whole(self) -> Results:
        """
        The whole program.
        """
        if not self.tokens:
            return lambda value: iter([value])
        found = self._pipe()
        if self.at < len(self.tokens):
            raise ShellError(f"jq: {self.tokens[self.at][1]!r} isn't expected there")
        return found

    def _pipe(self) -> Results:
        self.depth += 1
        if self.depth > _MOST_DEPTH:
            raise ShellError("jq: the program is nested too deep")
        left = self._comma()
        if self._take("|"):
            right, first = self._pipe(), left
            left = lambda value: (got for each in first(value) for got in right(each))  # noqa: E731
        self.depth -= 1
        return left

    def _comma(self) -> Results:
        parts = [self._default()]
        while self._take(","):
            parts.append(self._default())
        return parts[0] if len(parts) == 1 else lambda value: (got for part in parts for got in part(value))

    def _default(self) -> Results:
        left = self._either()
        if not self._take("//"):
            return left
        right = self._default()

        def results(value: Any) -> Iterator[Any]:
            try:
                kept = [got for got in left(value) if _is_true(got)]
            except ShellError:
                kept = []
            return iter(kept) if kept else right(value)

        return results

    def _either(self) -> Results:
        left = self._both()
        while self._take("or"):
            left = self._pair(left, self._both(), lambda one, other: _is_true(one) or _is_true(other))
        return left

    def _both(self) -> Results:
        left = self._comparison()
        while self._take("and"):
            left = self._pair(left, self._comparison(), lambda one, other: _is_true(one) and _is_true(other))
        return left

    @staticmethod
    def _pair(left: Results, right: Results, work: Callable[[Any, Any], Any]) -> Results:
        return lambda value: (work(one, other) for other in right(value) for one in left(value))

    def _comparison(self) -> Results:
        left = self._sum()
        mark = self._take("==", "!=", "<=", ">=", "<", ">")
        return self._pair(left, self._sum(), lambda one, other: _holds(mark, one, other)) if mark else left

    def _sum(self) -> Results:
        left = self._product()
        while mark := self._take("+", "-"):
            left = self._working(mark, left, self._product())
        return left

    def _product(self) -> Results:
        left = self._path()
        while mark := self._take("*", "/", "%"):
            left = self._working(mark, left, self._path())
        return left

    def _working(self, mark: str, left: Results, right: Results) -> Results:
        return self._pair(left, right, lambda one, other: _calculated(mark, one, other))

    def _path(self) -> Results:
        """
        A value and what follows it: .a.b, .[0], .[], .["a key"], ?.
        """
        found = self._term()
        while self.at < len(self.tokens):
            kind, text = self.tokens[self.at]
            following = self.tokens[self.at + 1:self.at + 2]
            if kind == "field":
                self.at += 1
                found = self._at_key(found, lambda _value, key=text[1:]: iter([key]))
            elif text == "[" or (text == "." and following and following[0][1] == "["):
                self.at += 1 if text == "[" else 2
                found = self._bracket(found)
            elif text == "." and following and following[0][0] == "text":
                self.at += 2
                found = self._at_key(found, self._text(following[0][1]))
            elif text == "?" and kind == "mark":
                self.at += 1
                found = self._forgiving(found)
            else:
                break
        return found

    @staticmethod
    def _at_key(found: Results, key: Results) -> Results:
        return lambda value: (_item(each, name) for each in found(value) for name in key(value))

    @staticmethod
    def _forgiving(found: Results) -> Results:
        def results(value: Any) -> Iterator[Any]:
            try:
                yield from found(value)
            except ShellError:
                return

        return results

    def _bracket(self, found: Results) -> Results:
        """
        What's in the [ ] after a value: nothing (each item), a key, or a slice.
        """
        if self._take("]"):
            return lambda value: (got for each in found(value) for got in _each(each))
        first = None if self._take(":") else self._pipe()
        if first is not None and self._take("]"):
            return self._at_key(found, first)
        if first is not None:
            self._need(":")
        last = None if self._take("]") else self._pipe()
        if last is not None:
            self._need("]")

        def end(side: Results | None, value: Any) -> int | None:
            return None if side is None else int(_need_number(next(side(value), 0)))

        return lambda value: (None if each is None else each[end(first, value):end(last, value)] for each in found(value))

    def _term(self) -> Results:
        if self.at >= len(self.tokens):
            raise ShellError("jq: the program ends too soon")
        kind, text = self.tokens[self.at]
        self.at += 1
        if kind == "number":
            number = json.loads(text)
            return lambda value: iter([number])
        if kind == "text":
            return self._text(text)
        if kind == "field":
            return lambda value: iter([_item(value, text[1:])])
        if kind == "name":
            return self._named(text)
        return self._marked(text)

    def _marked(self, text: str) -> Results:
        """
        A value that begins with a mark: ., .., -, ( ), [ ] or { }.
        """
        if text == ".":
            is_quoted_key = self.at < len(self.tokens) and self.tokens[self.at][0] == "text"
            self.at -= is_quoted_key
            return lambda value: iter([value])
        if text == "..":
            return _below
        if text == "-":
            inner = self._path()
            return lambda value: (-_need_number(each) for each in inner(value))
        if text == "(":
            inner = self._pipe()
            self._need(")")
            return inner
        if text == "[":
            return self._array()
        if text == "{":
            return self._object()
        raise ShellError(f"jq: {text!r} isn't expected there")

    @staticmethod
    def _text(parts: list[str | Results]) -> Results:
        def results(value: Any) -> Iterator[Any]:
            yield "".join(part if isinstance(part, str) else _as_text(next(part(value), None)) for part in parts)

        return results

    def _array(self) -> Results:
        if self._take("]"):
            return lambda value: iter([[]])
        inner = self._pipe()
        self._need("]")
        return lambda value: iter([list(inner(value))])

    def _object(self) -> Results:
        """
        {name, "key": .value, (.k): 1}: one object, each value the first its program gives.
        """
        pairs: list[tuple[Results, Results]] = []
        while not self._take("}"):
            pairs.append(self._object_pair())
            if not self._take(",") and self.tokens[self.at:self.at + 1] != [("mark", "}")]:
                raise ShellError("jq: an object is like {name, errors: .count}")
        return lambda value: iter([{_as_text(next(key(value), None)): next(each(value), None) for key, each in pairs}])

    def _object_pair(self) -> tuple[Results, Results]:
        kind, text = self.tokens[self.at] if self.at < len(self.tokens) else ("end", "")
        self.at += 1
        if kind == "name":
            key: Results = lambda value: iter([text])  # noqa: E731
        elif kind == "text":
            key = self._text(text)
        elif text == "(":
            key = self._pipe()
            self._need(")")
        else:
            raise ShellError("jq: an object is like {name, errors: .count}")
        if self._take(":"):
            return key, self._default()
        return key, self._at_key(lambda value: iter([value]), key)

    def _named(self, name: str) -> Results:
        """
        true, false, null, a function, or a function with what it's given in ( ).
        """
        if name in ("true", "false", "null"):
            fixed = {"true": True, "false": False, "null": None}[name]
            return lambda value: iter([fixed])
        if name == "empty":
            return lambda value: iter(())
        given = []
        if self._take("("):
            given.append(self._pipe())
            while self._take(";"):
                given.append(self._pipe())
            self._need(")")
        if not given and name in _PLAIN:
            work = _PLAIN[name]
            return lambda value: iter([work(value)])
        if len(given) == 1 and name in _WITH_PROGRAM:
            running = _WITH_PROGRAM[name]
            return lambda value: running(value, given[0])
        if given and name in _WITH_VALUES:
            asking = _WITH_VALUES[name]
            return lambda value: iter([asking(value, *(next(each(value), None) for each in given))])
        has = ", ".join(sorted({*_PLAIN, *_WITH_VALUES, *_WITH_PROGRAM}))
        raise ShellError(f"jq: there's no {name}{'(...)' if given else ''} here; it has {has}")


def _closing(source: str, at: int) -> int:
    """
    The place of the ) that closes a text's \\(.
    """
    depth = 1
    while at < len(source):
        depth += {"(": 1, ")": -1}.get(source[at], 0)
        if not depth:
            return at
        at += 1
    raise ShellError("jq: a \\( isn't closed")


def _documents(name: str, lines: list[str]) -> Iterator[Any]:
    """
    The JSON values in some text, one after another: a whole document, or JSON Lines.
    """
    text, decoder, at = "\n".join(lines), json.JSONDecoder(), 0
    while True:
        while at < len(text) and text[at].isspace():
            at += 1
        if at >= len(text):
            return
        try:
            value, at = decoder.raw_decode(text, at)
        except (ValueError, RecursionError):
            line = text.count("\n", 0, at) + 1
            raise ShellError(f"jq: line {line} of {name or 'what was piped in'} isn't JSON: "
                             f"{_glimpse(text[at:at + _SHOWN].splitlines()[0])}") from None
        yield value


def run_jq(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    jq [-r] [-c] [-s] 'program' [file ...]: values out of JSON and JSON Lines.
    """
    given = read_flags("jq", args, _JQ)
    if not given.words:
        given.words = ["."]
    program = _Filter(given.words[0]).whole()
    if given.has("n"):
        values: Iterator[Any] = iter([None])
    else:
        values = (value for name, lines in shell.inputs("jq", given.words[1:], piped) for value in _documents(name, lines))
    if given.has("s"):
        values = iter([list(values)])
    out = Output()
    try:
        for value in values:
            for got in program(value):
                text = _as_json(got, is_raw=given.has("rj"), is_compact=given.has("c"))
                shell.meter.use(len(text))
                out.lines += text.split("\n")
    except (TypeError, AttributeError, ValueError, KeyError, OverflowError) as exc:
        raise ShellError(f"jq: the program can't work on that value ({exc})") from None
    except RecursionError:
        raise ShellError("jq: the value is nested too deep") from None
    return out


def _as_json(value: Any, *, is_raw: bool, is_compact: bool) -> str:
    if is_raw and isinstance(value, str):
        return value
    if is_compact:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return json.dumps(value, ensure_ascii=False, indent=2)
