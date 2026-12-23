"""
The words typed to search logs: every word must be in the line, in any order and any case; "quotes" keep a phrase
together, OR (in capitals) tries either side, and -word leaves lines out: `timeout orders -retrying`,
`"access denied" OR throttled`.

CloudWatch filters lines before it sends them, but it matches case exactly and can't mix every kind of term, so a
search is checked twice: CloudWatch is sent one word of each side of an OR, as a regular expression that takes either
case (LineQuery.pattern), and the whole search is then asked of each line it returns (LineQuery.matches).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_TOKEN_RE = re.compile(r'(-?)"([^"]*)"|(\S+)')
_OR = "OR"
_PLAIN_CHARACTERS = frozenset(":_#=@/;,-")
_PHRASE_SENT = 60
_LONGEST_PATTERN = 1024

ERROR_PATTERN = "%" + "|".join((
    "[Ee][Rr][Rr][Oo][Rr]", "[Ee]xception", "[Tt]raceback", "FATAL", "CRITICAL", "SEVERE", r"timed\x20out",
    r"[Ss]tatus\x22\x3A\x20?\x22?5[0-9][0-9]", r"\x22\x205[0-9][0-9]\x20")) + "%"


@dataclass
class _Side:
    """
    One side of an OR: the texts a line must hold and the ones it mustn't, all in lower case.
    """

    wanted: list[str] = field(default_factory=list)
    excluded: list[str] = field(default_factory=list)

    def matches(self, text: str) -> bool:
        return all(word in text for word in self.wanted) and not any(word in text for word in self.excluded)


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
        lowered = message.lower()
        return self.is_empty or any(side.matches(lowered) for side in self.sides)

    @property
    def words(self) -> list[str]:
        """
        The texts looked for, for the page to mark in each line.
        """
        return list(dict.fromkeys(word for side in self.sides for word in side.wanted))

    def pattern(self, *, errors_only: bool = False) -> str:
        """
        What CloudWatch is asked for ('' for every line): the longest word of each side, in any case. A side that only
        leaves words out needs every line, and so does a pattern longer than CloudWatch takes.
        """
        anything = ERROR_PATTERN if errors_only else ""
        if self.is_empty or not all(side.wanted for side in self.sides):
            return anything
        longest = [max(side.wanted, key=len)[:_PHRASE_SENT] for side in self.sides]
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


def parse_line_query(text: str) -> LineQuery:
    """
    A search box's text as a LineQuery. Nothing typed is an error: an unfinished quote or OR is read as far as it goes.
    """
    sides = [_Side()]
    for match in _TOKEN_RE.finditer(text):
        minus, phrase, word = match.groups()
        if word == _OR:
            sides.append(_Side())
        elif word is None:
            _add_word(sides[-1], phrase, is_excluded=bool(minus))
        else:
            is_excluded = word.startswith("-") and len(word) > 1
            _add_word(sides[-1], word.lstrip("-") if is_excluded else word.strip('"'), is_excluded=is_excluded)
    return LineQuery(text, [side for side in sides if side.wanted or side.excluded])
