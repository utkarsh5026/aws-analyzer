"""
The values a sentence turns on (its numbers, names, errors, paths and moments), and where in what the agent's tools
returned each one is: Value, Place, values_in() and Returned. It's how diagnosis.py tells a value the agent had from
one it made up. Pure.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from functools import cached_property
from typing import Any

from aws_analyzer.agent import ToolCall

from .facts import FactSheet, errors_in, paths_in

NUMBER, NAME, MOMENT = "number", "name", "moment"
_CITATION = re.compile(r"\[\d+(?:\s*,\s*\d+)*\]")
_WINDOW = re.compile(r"\b(?:last|past|previous)\s+(\d+)\s*(?:UTC\s+)?(minute|hour|day|week)s?\b", re.IGNORECASE)
_WINDOW_WORD = re.compile(r"\b(?:(today|last day|past day|daily|last night|overnight)|(this week|last week|past week|weekly))\b",
                          re.IGNORECASE)
_SHORT_WINDOW = re.compile(r"(\d+)\s*(m|h|d|w)")
_MOMENT = re.compile(r"\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z| UTC)?)?")
_MOMENT_SHOWN = len("2026-12-25T10:00")
_NUMBER = re.compile(r"(?<![\w.\-/:])(\d[\d,]*(?:\.\d+)?)\s?(ms|milliseconds?|s|sec|seconds?|min|minutes?|h|hours?|days?|"
                     r"bytes?|KB|MB|GB|TB|%)?(?![\w])", re.IGNORECASE)
_WORD = re.compile(r"[a-z]+")
_TIME = {"ms": 1.0, "millisecond": 1.0, "s": 1e3, "sec": 1e3, "second": 1e3, "min": 6e4, "minute": 6e4, "h": 3.6e6,
         "hour": 3.6e6, "day": 8.64e7}
_SIZE = {"byte": 1.0, "kb": 1024.0, "mb": 1024.0 ** 2, "gb": 1024.0 ** 3, "tb": 1024.0 ** 4}
_SHARE = {"%": 1.0, "share": 100.0}
_HOURS = {"minute": 1 / 60, "hour": 1, "day": 24, "week": 168, "m": 1 / 60, "h": 1, "d": 24, "w": 168}
_SAME_WORDS = {"failed": "error", "failure": "error", "fail": "error", "failing": "error", "invocation": "call", "document": "file",
               "object": "file", "times": "count", "execution": "run", "longest": "max", "throttle": "throttled"}
_LITTLE_WORDS = frozenset({"the", "its", "it", "of", "in", "is", "was", "has", "had", "and", "a", "an", "to", "for", "on"})
_ANYWHERE_FROM = 100
_MOVED_SHARE = 0.02
_MOST_LEAVES = 20_000
_BESIDE_MOST = 400
_NEAR = 160
_NOT_FACTS = frozenset({"ref", "complete"})


@dataclass(frozen=True)
class Value:
    """
    One value a sentence states: how it's written there ('1,673', '44.4 s', 'KeyError'), its kind (NUMBER, NAME or
    MOMENT), and for a number what it is, how far its rounding can be off and its unit ('' for a plain count).
    """

    shown: str
    kind: str
    number: float = 0.0
    slack: float = 0.0
    unit: str = ""

    def same_as(self, other: Value) -> bool:
        """
        Whether two sentences state the same value, however each wrote it: 44,405 ms and 44.4 s are.
        """
        if self.kind != other.kind:
            return False
        if self.kind != NUMBER:
            return self.shown.lower() == other.shown.lower()
        mine, others = _scale(self.unit), _scale(other.unit)
        if mine is None or others is None or mine[0] is not others[0]:
            return abs(self.number - other.number) <= max(self.slack, other.slack)
        gap = abs(self.number * mine[1] - other.number * others[1])
        return gap <= max(self.slack * mine[1], other.slack * others[1])


@dataclass(frozen=True)
class Place:
    """
    Where a tool result holds a value: the call, the way to it ('cloudwatch.errors') and what's there, as returned.
    """

    call: ToolCall
    path: str
    holds: str
    value: str


@dataclass(frozen=True)
class _Leaf:
    call: ToolCall
    path: str
    held: Any
    beside: str

    @cached_property
    def words(self) -> set[str]:
        """
        The words around it: the way to it, and the short texts next to it.
        """
        return _words(f"{self.path} {self.beside if len(self.beside) < _BESIDE_MOST else ''}")


def _scale(unit: str) -> tuple[dict[str, float], float] | None:
    return next(((family, family[unit]) for family in (_TIME, _SIZE, _SHARE) if unit in family), None)


def _number(text: str, unit: str) -> Value:
    digits = text.replace(",", "")
    decimals = len(digits.partition(".")[2])
    plain = unit.lower()
    plain = plain if plain in ("ms", "s") else plain.rstrip("s")
    shown = f"{text}{'' if plain == '%' else ' '}{unit}" if unit else text
    return Value(shown, NUMBER, float(digits), 0.5 * 10 ** -decimals * 1.001, plain)


def without_framing(text: str) -> str:
    """
    A sentence without its citations and time windows, whose numbers say where it looked and not what it found.
    """
    return _WINDOW.sub(" ", _CITATION.sub(" ", text))


def _once(values: Iterable[Value]) -> list[Value]:
    kept: list[Value] = []
    for value in values:
        if not any(value.same_as(other) for other in kept):
            kept.append(value)
    return kept


def values_in(text: str, sheet: FactSheet) -> list[Value]:
    """
    The values a sentence states, each once: '50 of 1,673 calls failed with KeyError' holds 50, 1,673 and KeyError.
    """
    plain = without_framing(text)
    moments = [Value(found[:_MOMENT_SHOWN].replace("T", " "), MOMENT) for found in _MOMENT.findall(plain)]
    plain = _MOMENT.sub(" ", plain)
    paths = paths_in(plain)
    names = sorted({*sheet.named_in(plain), *sheet.parts_in(plain), *errors_in(plain), *paths}, key=plain.find)
    numbers = [_number(*found) for found in _NUMBER.findall(plain)]
    return _once([*(Value(name, NAME) for name in names), *numbers, *moments])


def missing_from(values: Iterable[Value], others: Iterable[Value]) -> list[Value]:
    """
    The values that aren't among the others.
    """
    others = list(others)
    return [value for value in values if not any(value.same_as(other) for other in others)]


def window_hours(text: str) -> float | None:
    """
    How many hours back a sentence looks: 24 for 'in the last 24 hours' and 'today', None when it doesn't say.
    """
    found = _WINDOW.search(text)
    if found:
        return int(found.group(1)) * _HOURS[found.group(2).lower()]
    word = _WINDOW_WORD.search(text)
    if word is None:
        return None
    return 24.0 if word.group(1) else 168.0


def call_hours(call: ToolCall) -> float | None:
    """
    How many hours back a tool call was asked to look, None when it wasn't asked for a window like '24h' or days=7.
    """
    since = _SHORT_WINDOW.fullmatch(str(call.args.get("since") or "").strip())
    if since:
        return int(since.group(1)) * _HOURS[since.group(2)]
    days = call.args.get("days")
    return days * 24.0 if isinstance(days, (int, float)) and not isinstance(days, bool) else None


def _words(text: str) -> set[str]:
    """
    A text's words, singular and with the ones that mean the same made one: {'error', 'call'} for 'failed calls'.
    """
    found = set()
    for word in _WORD.findall(text.lower()):
        if word in _LITTLE_WORDS:
            continue
        word = _SAME_WORDS.get(word, word)
        word = word[:-1] if len(word) > 3 and word.endswith("s") else word
        found.add(_SAME_WORDS.get(word, word))
    return found


def near(text: str, value: str) -> str:
    """
    What a text says round a value, cut to _NEAR characters with a … where it was; a short text whole.
    """
    if len(text) <= _NEAR:
        return text
    start = max(0, text.lower().find(value.lower()) - _NEAR // 2)
    cut = text[start:start + _NEAR]
    return f"{'…' if start else ''}{cut}{'…' if start + _NEAR < len(text) else ''}"


def share_words(one: str, other: str) -> bool:
    """
    Whether two sentences are in words about the same.
    """
    return bool(_words(without_framing(one)) & _words(without_framing(other)))


def _is_number(held: Any) -> bool:
    return isinstance(held, (int, float)) and not isinstance(held, bool)


def _leaves(call: ToolCall, held: Any, path: str = "", beside: str = "") -> Iterator[_Leaf]:
    """
    Everything in a tool result with the way to it; `beside` are the short texts next to it, which say what it's about
    (a cause's kind, a function's name).
    """
    if isinstance(held, dict):
        texts = [each for each in held.values() if isinstance(each, str)]
        about = " ".join([beside, *texts]) if texts else beside
        for key, each in held.items():
            if not str(key).startswith("_") and key not in _NOT_FACTS:
                yield from _leaves(call, each, f"{path}.{key}" if path else str(key), about)
    elif isinstance(held, (list, tuple)):
        yield _Leaf(call, f"how many {path}", len(held), beside)
        for place, each in enumerate(held):
            yield from _leaves(call, each, f"{path}[{place}]", beside)
    elif held is not None and not isinstance(held, bool):
        yield _Leaf(call, path, held, beside)


def _key_unit(path: str) -> str:
    """
    The unit a key names at its end: 'ms' for 'median_ms', '%' for 'share_pct'.
    """
    ending = path.rpartition("_")[2].lower()
    return {"pct": "%", "ms": "ms", "s": "s", "seconds": "s", "bytes": "byte"}.get(
        ending, ending if ending in {**_SIZE, "days": 1, "hours": 1} else "")


def _numbers_of(leaf: _Leaf) -> list[Value]:
    if _is_number(leaf.held):
        return [Value(f"{leaf.held:,}", NUMBER, float(leaf.held), 0.0, _key_unit(leaf.path))]
    return [_number(*found) for found in _NUMBER.findall(_MOMENT.sub(" ", leaf.held))]


def _holds_text(held: Any, value: Value) -> bool:
    if not isinstance(held, str):
        return False
    if value.kind == MOMENT:
        return value.shown.replace(" ", "T") in held.replace(" ", "T")
    return re.search(rf"(?<![\w-]){re.escape(value.shown)}(?![\w-])", held, re.IGNORECASE) is not None


def _shown(held: Any) -> str:
    return f"{held:,}" if _is_number(held) else str(held)


@dataclass
class Returned:
    """
    What some tool calls returned, for finding values in. A model's own words (ToolCall.is_own_words) aren't in it.
    """

    calls: Iterable[ToolCall]
    sheet: FactSheet
    _found: list[_Leaf] = field(default_factory=list)

    def __post_init__(self) -> None:
        for call in self.calls:
            if call.is_own_words or call.result is None:
                continue
            for leaf in _leaves(call, call.result):
                if len(self._found) >= _MOST_LEAVES:
                    return
                self._found.append(leaf)

    def _is_about_others(self, leaf: _Leaf, wanted: set[str]) -> bool:
        """
        Whether a number is next to the name of something else than what the sentence is about: another function's 50.
        """
        named = self.sheet.named_in(leaf.beside)
        return bool(wanted and named and not named & wanted)

    def places(self, value: Value, sentence: str, about: set[str], *, may_move: bool = False) -> list[Place]:
        """
        Where the calls returned a value, the likeliest first. `sentence` states it and `about` names what it's about. A
        small number is only found where the words around it fit the sentence, since a 3 is somewhere in every result;
        `may_move` lets a count that moves by itself be a little off, there too.
        """
        said = _words(without_framing(sentence))
        found: list[tuple[int, Place]] = []
        for leaf in self._found:
            held = self._held(leaf, value, may_move=may_move and bool(said & leaf.words))
            if held is None:
                continue
            fits = len(said & (leaf.words | _words(near(str(leaf.held), held))))
            is_small = value.kind == NUMBER and value.number < _ANYWHERE_FROM and not value.number % 1
            if value.kind == NUMBER and (is_small and not fits or self._is_about_others(leaf, about)):
                continue
            found.append((fits, Place(leaf.call, leaf.path, _shown(leaf.held), held)))
        return [place for _, place in sorted(found, key=lambda each: -each[0])]

    @staticmethod
    def _held(leaf: _Leaf, value: Value, *, may_move: bool) -> str | None:
        """
        The value as a leaf writes it, None when it isn't there.
        """
        if value.kind != NUMBER:
            return value.shown if _holds_text(leaf.held, value) else None
        for number in _numbers_of(leaf):
            is_moved = may_move and number.unit == value.unit and (
                abs(number.number - value.number) <= _MOVED_SHARE * value.number)
            if is_moved or value.same_as(number):
                return number.shown
        return None

    def anywhere(self, value: Value) -> list[Place]:
        """
        Every place that holds a value, whatever it's about.
        """
        found = ((leaf, self._held(leaf, value, may_move=False)) for leaf in self._found)
        return [Place(leaf.call, leaf.path, _shown(leaf.held), held) for leaf, held in found if held is not None]
