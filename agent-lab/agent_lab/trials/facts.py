"""
What's true in the account when a trial starts, as sentences a question can be written from and an answer marked
against: Fact and FactSheet, and the numbers and error names a sentence holds, for checking one against another. Pure.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime, timezone

Tell = Callable[[str], None]
ABOUT_ALL = ""
NAMES_LISTED = 150
_MOST_LISTED = 8
_NUMBER = re.compile(r"(?<![\w.\-/:])\d[\d,]*(?:\.\d+)?")
_ERROR_NAME = re.compile(r"\b[A-Z]\w*(?:Error|Exception)\b")
_BUCKET_OF = re.compile(r"s3://[^/\s]+/?")
_FILE_TYPES = "avro|bz2|csv|gz|jsonl?|log|orc|parquet|pdf|tar|tsv|txt|xlsx|xml|ya?ml|zip"
_PATH = re.compile(rf"(?<![\w/])(?:(?:[\w=.+%-]+/)+(?:[\w=.+%-]*\.\w+)?|[\w=+%-]+(?:\.\w+)*\.(?:{_FILE_TYPES}))(?![\w/])")


@dataclass(frozen=True)
class Subject:
    """
    What a service's questions are about: one of them ('function'), several ('functions'), how a slot names all of them
    ('the whole region'), the key of the fact that lists them all, which a trap cites, and what a 'diagnose' question
    asks here.
    """

    one: str
    many: str
    all_of_them: str
    list_key: str
    puzzles: str

    @property
    def any_one(self) -> str:
        """
        'a function', 'an API'.
        """
        return f"{'an' if self.one[0].lower() in 'aeiou' else 'a'} {self.one}"


@dataclass(frozen=True)
class Fact:
    """
    One thing that's true: its key ('orders-etl.calls_24h', stable from one read to the next), the thing it's about
    ('orders-etl', or ABOUT_ALL for all of them), the sentence, and whether it moves by itself (a count of calls does, a memory
    setting doesn't), so an answer read a few minutes later may hold a slightly different number.
    """

    key: str
    about: str
    says: str
    moves: bool = False


@dataclass
class FactSheet:
    """
    A service's facts in one place ('us-east-1', 'this account') at one moment (`read_at`, ISO UTC): what they're about
    (`subject`), the facts, the name of everything there is (`names`, so a made-up one can be told apart), the ones it
    looks at closely (`looked_at`), the names inside those a point may only copy from its facts (`parts`: a state, an
    execution) and what couldn't be read (`problems`).
    """

    subject: Subject
    place: str
    read_at: str
    facts: list[Fact] = field(default_factory=list)
    names: list[str] = field(default_factory=list)
    looked_at: list[str] = field(default_factory=list)
    parts: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)

    def get(self, key: str) -> Fact | None:
        """
        The fact with that key, or None.
        """
        return next((fact for fact in self.facts if fact.key == key), None)

    def about(self, names: Iterable[str]) -> list[Fact]:
        """
        The facts about all of them, then those about these.
        """
        wanted = {ABOUT_ALL, *names}
        return [fact for fact in self.facts if fact.about in wanted]

    def named_in(self, text: str) -> set[str]:
        """
        The things a text names, a name inside a longer one not counted ('orders' in 'orders-etl').
        """
        return _names_in(self.names, text)

    def parts_in(self, text: str) -> set[str]:
        """
        The names inside them a text holds: {'LoadOrders', 'ord-7f3a'}.
        """
        return _names_in(self.parts, text)


def _names_in(names: Iterable[str], text: str) -> set[str]:
    """
    The names a text holds whole. One with a path in it ends where the path does: 'GET /orders' isn't in 'GET /orders/{id}'.
    """
    def is_in(name: str) -> bool:
        goes_on = r"[\w/-]" if "/" in name else r"[\w-]"
        return re.search(rf"(?<![\w-]){re.escape(name)}(?!{goes_on})", text) is not None

    return {name for name in names if is_in(name)}


def minute(moment: datetime) -> str:
    """
    A moment as a fact says it: '2026-12-25 10:00 UTC'.
    """
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def listed(rows: list[str]) -> str:
    """
    The first few of them in a sentence, and how many more there are.
    """
    more = len(rows) - _MOST_LISTED
    return ", ".join(rows[:_MOST_LISTED]) + (f" and {more} more" if more > 0 else "")


def say_nothing(_: str) -> None:
    """
    A `tell` for a reader nobody listens to.
    """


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


def paths_in(text: str) -> set[str]:
    """
    The folders and files a text names, without their bucket: {'logs/', 'curated/orders.csv', 'daily.csv'}. 'read/write'
    is neither.
    """
    return set(_PATH.findall(_BUCKET_OF.sub(" ", text)))
