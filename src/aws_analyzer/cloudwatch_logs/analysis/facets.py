"""
The fields JSON lines have in common, and which of their values the errors share: a search's lines counted by status,
path, customer..., for the page to offer as filters.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

from .lines import ERROR, SHOWN_FIELDS, field_text
from .story import FoundLine

FACETS_MOST = 8
VALUES_MOST = 6
_FEWEST_LINES = 5
_DISTINCT_MOST = 40
_VALUE_LONGEST = 60
_NOT_GIVEN = ("", "-")
_DECIMAL_RE = re.compile(r"-?\d+\.\d+")
_NAME_RE = re.compile(r"[A-Za-z_@][\w.@-]*")


@dataclass
class FacetValue:
    """
    One value of a field: how many lines hold it, and how many of those are errors.
    """

    text: str
    lines: int
    errors: int


@dataclass
class Facet:
    """
    A field of the lines found: how many lines have it, how many different values it takes, and its commonest ones.
    `stands_out` is the value the errors share more than other lines do ('' when none does).
    """

    name: str
    lines: int
    distinct: int
    values: list[FacetValue]
    stands_out: str = ""


@dataclass
class _Tally:
    lines: Counter[str] = field(default_factory=Counter)
    errors: Counter[str] = field(default_factory=Counter)
    is_plain: bool = True

    def add(self, value: Any, *, is_error: bool) -> None:
        text = field_text(value)
        if isinstance(value, (dict, list)) or len(text) > _VALUE_LONGEST:
            self.is_plain = False
        if self.is_plain and len(self.lines) <= _DISTINCT_MOST:
            self.lines[text] += 1
            self.errors[text] += is_error

    @property
    def is_measured(self) -> bool:
        """
        Whether it's an amount (a size, a duration), whose values say nothing one by one.
        """
        return any(_DECIMAL_RE.fullmatch(text) for text in self.lines)

    @property
    def is_worth_showing(self) -> bool:
        repeats = 1 < len(self.lines) <= _DISTINCT_MOST and self.lines.total() >= 2 * len(self.lines)
        return self.is_plain and repeats and not self.is_measured and self.lines.total() >= _FEWEST_LINES


def _stands_out(tally: _Tally) -> str:
    """
    The value that most of the errors hold and that fails at least twice as often as the field's lines do together.
    """
    errors, lines = tally.errors.total(), tally.lines.total()
    if errors < 2:
        return ""
    value, held = tally.errors.most_common(1)[0]
    is_most = held * 2 > errors
    fails_more = held / tally.lines[value] >= 2 * errors / lines
    return value if is_most and fails_more else ""


def _facet(name: str, tally: _Tally) -> Facet:
    special = _stands_out(tally)
    order = sorted(tally.lines, key=lambda value: (value != special, -tally.lines[value], value))
    values = [FacetValue(value, tally.lines[value], tally.errors[value]) for value in order[:VALUES_MOST]]
    return Facet(name, tally.lines.total(), len(tally.lines), values, special)


def line_facets(found: Iterable[FoundLine]) -> list[Facet]:
    """
    The fields worth filtering by: a few repeated values each, the ones that set the errors apart first, then the ones
    most lines have. The level, the message, times, IDs and measured amounts are left out, and so is a value that says there's
    none.
    """
    tallies: dict[str, _Tally] = {}
    for each in found:
        for name, value in each.read.written.items():
            is_offered = name not in SHOWN_FIELDS and _NAME_RE.fullmatch(name)
            if is_offered and value is not None and value not in _NOT_GIVEN:
                tallies.setdefault(name, _Tally()).add(value, is_error=each.read.level == ERROR)
    facets = [_facet(name, tally) for name, tally in tallies.items() if tally.is_worth_showing]
    return sorted(facets, key=lambda facet: (not facet.stands_out, -facet.lines, facet.name))[:FACETS_MOST]
