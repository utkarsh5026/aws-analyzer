"""
The words typed to search logs: every word must be in the line, in any order and any case; "quotes" keep a phrase
together, OR (in capitals) tries either side, and -word leaves lines out: `timeout orders -retrying`,
`"access denied" OR throttled`. A JSON line can be asked by its fields: `status:504`, `path:/checkout`,
`duration>1000`, `user.plan:"free trial"`; a line of text that holds `status:504` as written is found too.

CloudWatch filters lines before it sends them, but it matches case exactly and can't mix every kind of term, so a
search is checked twice: CloudWatch is sent one word of each side of an OR, as a regular expression that takes either
case (LineQuery.pattern), and the whole search is then asked of each line it returns (LineQuery.matches).
"""

from __future__ import annotations

import operator
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from .lines import field_text, json_fields

_TOKEN_RE = re.compile(r'(-?)([A-Za-z_@][\w.@-]*(?:>=|<=|[:<>]))?"([^"]*)"|(\S+)')
_FIELD_RE = re.compile(r"([A-Za-z_@][\w.@-]*)(>=|<=|[:<>])(.+)")
_ESCAPED_IN_JSON_RE = re.compile(r'["\\/]')
_COMPARED: dict[str, Callable[[float, float], bool]] = {
    ">": operator.gt, ">=": operator.ge, "<": operator.lt, "<=": operator.le,
}
_IS = ":"
_OR = "OR"
_PLAIN_CHARACTERS = frozenset(":_#=@/;,-")
_PHRASE_SENT = 60
_LONGEST_PATTERN = 1024

ERROR_PATTERN = "%" + "|".join((
    "[Ee][Rr][Rr][Oo][Rr]", "[Ee]xception", "[Tt]raceback", "FATAL", "CRITICAL", "SEVERE", r"timed\x20out",
    r"[Ss]tatus\x22\x3A\x20?\x22?5[0-9][0-9]", r"\x22\x205[0-9][0-9]\x20")) + "%"


def _number(text: str) -> float | None:
    try:
        return float(text)
    except ValueError:
        return None


def _field_value(fields: dict[str, Any], name: str) -> Any:
    """
    A JSON line's field by its name in any case, or by its path in nested objects ('user.plan'); None without one.
    """
    lowered = {key.lower(): value for key, value in fields.items()}
    if name in lowered:
        return lowered[name]
    first, dot, rest = name.partition(".")
    inner = lowered.get(first)
    return _field_value(inner, rest) if dot and isinstance(inner, dict) else None


@dataclass(frozen=True)
class FieldTerm:
    """
    A field asked of JSON lines: its name, how it's compared (':' for is, or > >= < <=) and the value, in lower case.
    """

    name: str
    compared: str
    value: str

    @property
    def as_typed(self) -> str:
        return f"{self.name}{self.compared}{self.value}"

    @property
    def needle(self) -> str:
        """
        What any line that matches must hold as text: the value (its longest piece without what JSON may escape), or
        for a comparison the field's own name.
        """
        if self.compared != _IS:
            return self.name.rpartition(".")[2]
        return max(_ESCAPED_IN_JSON_RE.split(self.value), key=len)

    def matches(self, text: str, fields: dict[str, Any]) -> bool:
        if self.as_typed in text:
            return True
        found = _field_value(fields, self.name)
        if found is None:
            return False
        written = field_text(found).lower()
        if self.compared == _IS:
            return written == self.value
        left, right = _number(written), _number(self.value)
        return left is not None and right is not None and _COMPARED[self.compared](left, right)


@dataclass
class _Side:
    """
    One side of an OR: the texts a line must hold and the ones it mustn't, all in lower case, and the same for fields.
    """

    wanted: list[str] = field(default_factory=list)
    excluded: list[str] = field(default_factory=list)
    fields: list[FieldTerm] = field(default_factory=list)
    excluded_fields: list[FieldTerm] = field(default_factory=list)

    @property
    def is_empty(self) -> bool:
        return not (self.wanted or self.excluded or self.fields or self.excluded_fields)

    @property
    def needles(self) -> list[str]:
        """
        The texts a line must hold to match, each enough on its own for CloudWatch to look for.
        """
        return [*self.wanted, *(term.needle for term in self.fields if term.needle)]

    def matches(self, text: str, fields: dict[str, Any]) -> bool:
        has_words = all(word in text for word in self.wanted) and not any(word in text for word in self.excluded)
        if not has_words:
            return False
        return (all(term.matches(text, fields) for term in self.fields)
                and not any(term.matches(text, fields) for term in self.excluded_fields))


@dataclass
class LineQuery:
    """
    A search as read from its text; an empty one matches every line.
    """

    text: str
    sides: list[_Side] = field(default_factory=list)

    @property
    def is_empty(self) -> bool:
        return not self.sides

    def matches(self, message: str) -> bool:
        if self.is_empty:
            return True
        asks_fields = any(side.fields or side.excluded_fields for side in self.sides)
        lowered, fields = message.lower(), json_fields(message) if asks_fields else {}
        return any(side.matches(lowered, fields) for side in self.sides)

    @property
    def words(self) -> list[str]:
        """
        The texts looked for, for the page to mark in each line.
        """
        values = [term.value for side in self.sides for term in side.fields if term.compared == _IS]
        return list(dict.fromkeys([*(word for side in self.sides for word in side.wanted), *values]))

    def pattern(self, *, errors_only: bool = False) -> str:
        """
        What CloudWatch is asked for ('' for every line): the longest word of each side, in any case. A side that only
        leaves words out needs every line, and so does a pattern longer than CloudWatch takes.
        """
        anything = ERROR_PATTERN if errors_only else ""
        if self.is_empty or not all(side.needles for side in self.sides):
            return anything
        longest = [max(side.needles, key=len)[:_PHRASE_SENT] for side in self.sides]
        if not all(word.isascii() for word in longest):
            return anything
        pattern = "%" + "|".join(_any_case(word) for word in dict.fromkeys(longest)) + "%"
        return pattern if len(pattern) <= _LONGEST_PATTERN else anything


def _any_case(word: str) -> str:
    """
    A word as a CloudWatch regular expression that takes either case: 'key.x' -> '[Kk][Ee][Yy]\\x2E[Xx]'. Characters
    it doesn't allow as they are go by their code.
    """
    parts = []
    for char in word:
        if char.isalpha():
            parts.append(f"[{char.upper()}{char.lower()}]")
        elif char.isdigit() or char in _PLAIN_CHARACTERS:
            parts.append(char)
        else:
            parts.append(f"\\x{ord(char):02X}")
    return "".join(parts)


def _add_word(side: _Side, word: str, *, is_excluded: bool) -> None:
    if word:
        (side.excluded if is_excluded else side.wanted).append(word.lower())


def _add_field(side: _Side, term: FieldTerm, *, is_excluded: bool) -> None:
    (side.excluded_fields if is_excluded else side.fields).append(term)


def _add_token(side: _Side, word: str) -> None:
    """
    A token without quotes put in its side: a field asked for, else a word, either one left out by a - before it.
    """
    is_excluded = word.startswith("-") and len(word) > 1
    text = word.lstrip("-") if is_excluded else word.strip('"')
    asked = _FIELD_RE.fullmatch(text)
    if asked:
        name, compared, value = asked.groups()
        _add_field(side, FieldTerm(name.lower(), compared, value.lower()), is_excluded=is_excluded)
    else:
        _add_word(side, text, is_excluded=is_excluded)


def parse_line_query(text: str) -> LineQuery:
    """
    A search box's text as a LineQuery. Nothing typed is an error: an unfinished quote or OR is read as far as it goes.
    """
    sides = [_Side()]
    for match in _TOKEN_RE.finditer(text):
        minus, asked, phrase, word = match.groups()
        if word == _OR:
            sides.append(_Side())
        elif word is not None:
            _add_token(sides[-1], word)
        elif asked and phrase:
            name = asked.rstrip(":<>=")
            _add_field(sides[-1], FieldTerm(name.lower(), asked[len(name):], phrase.lower()), is_excluded=bool(minus))
        else:
            _add_word(sides[-1], f"{asked or ''}{phrase}", is_excluded=bool(minus))
    return LineQuery(text, [side for side in sides if not side.is_empty])
