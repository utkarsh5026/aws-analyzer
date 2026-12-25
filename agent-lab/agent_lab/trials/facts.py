"""
What's true in the account when a trial starts, as sentences a question can be written from and an answer marked
against: Fact and FactSheet, and the numbers and error names a sentence holds, for checking one against another. Pure.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

REGION_WIDE = ""
_NUMBER = re.compile(r"(?<![\w.\-/:])\d[\d,]*(?:\.\d+)?")
_ERROR_NAME = re.compile(r"\b[A-Z]\w*(?:Error|Exception)\b")


@dataclass(frozen=True)
class Fact:
    """
    One thing that's true: its key ('orders-etl.calls_24h', stable from one read to the next), the thing it's about
    ('orders-etl', or REGION_WIDE), the sentence, and whether it moves by itself (a count of calls does, a memory
    setting doesn't), so an answer read a few minutes later may hold a slightly different number.
    """

    key: str
    about: str
    says: str
    moves: bool = False


@dataclass
class FactSheet:
    """
    A service's facts in one region at one moment (`read_at`, ISO UTC): the facts, the name of everything there is
    (`names`, so a made-up one can be told apart), the ones it looks at closely (`looked_at`) and what couldn't be
    read (`problems`).
    """

    service: str
    region: str
    read_at: str
    facts: list[Fact] = field(default_factory=list)
    names: list[str] = field(default_factory=list)
    looked_at: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)

    def get(self, key: str) -> Fact | None:
        """
        The fact with that key, or None.
        """
        return next((fact for fact in self.facts if fact.key == key), None)

    def about(self, names: Iterable[str]) -> list[Fact]:
        """
        The region's own facts, then those about these things.
        """
        wanted = {REGION_WIDE, *names}
        return [fact for fact in self.facts if fact.about in wanted]

    def named_in(self, text: str) -> set[str]:
        """
        The things a text names, a name inside a longer one not counted ('orders' in 'orders-etl').
        """
        return {name for name in self.names if re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", text)}


def moved_facts(before: FactSheet, now: FactSheet) -> list[Fact]:
    """
    The facts that move by themselves and say something else than before, as they are now.
    """
    said = {fact.key: fact.says for fact in before.facts if fact.moves}
    return [fact for fact in now.facts if fact.key in said and said[fact.key] != fact.says]


def as_lines(facts: Iterable[Fact]) -> str:
    """
    Facts as a model reads them, a line each: '[orders-etl.memory] orders-etl has 1,024 MB of memory.'
    """
    return "\n".join(f"[{fact.key}] {fact.says}" for fact in facts)


def numbers_in(text: str) -> set[str]:
    """
    The numbers a text states, written one way: '1,024' and '1024.0' are both '1024'. A digit inside a name
    ('python3.12', 's3-loader-2') isn't one.
    """
    found = set()
    for number in _NUMBER.findall(text):
        plain = number.replace(",", "")
        found.add(plain.rstrip("0").rstrip(".") if "." in plain else plain)
    return found


def errors_in(text: str) -> set[str]:
    """
    The exception names a text states: {'KeyError', 'AccessDeniedException'}.
    """
    return set(_ERROR_NAME.findall(text))
