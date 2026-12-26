"""
What the services' facts are read with: Found, what was read about one thing, where a part that can't be read becomes a
problem and never takes the others with it, and the words more than one service's facts are written in.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field

from botocore.exceptions import BotoCoreError, ClientError

from aws_analyzer._kit.errors import _error_name, _Hint
from aws_analyzer._kit.fmt import _duration

from .facts import ABOUT_ALL, Fact, listed

READ_ERRORS = (ClientError, BotoCoreError, _Hint)
_A_MINUTE = 60


@dataclass
class Found:
    """
    What was read about one thing: its facts, the names inside it a question may use (a state, a route, a function), and
    what couldn't be read.
    """

    facts: list[Fact] = field(default_factory=list)
    parts: set[str] = field(default_factory=set)
    problems: list[str] = field(default_factory=list)

    def add(self, name: str, reads: Iterable[tuple[str, Callable[[], Found]]]) -> Found:
        """
        Adds what each read finds about the thing called `name`, one that fails becoming a problem.
        """
        for what, read in reads:
            try:
                found = read()
            except READ_ERRORS as exc:
                self.problems.append(f"{name}'s {what}: {why(exc)}")
                continue
            self.facts += found.facts
            self.parts |= found.parts
            self.problems += found.problems
        return self


def why(exc: Exception) -> str:
    """
    Why a read failed: AWS's code for it, or the hint's own words.
    """
    return _error_name(exc) if isinstance(exc, (ClientError, BotoCoreError)) else str(exc)


def is_told_apart(name: str) -> bool:
    """
    Whether a name can't be mistaken for a word: 'orders-etl' and 'loadOrders', not 'reports'.
    """
    return re.search(r"[\W\d_]|[a-z][A-Z]", name) is not None


def took(seconds: float) -> str:
    """
    A run time, exactly and then as people say it: '10,800 seconds (3h 00m)'.
    """
    exact = f"{seconds:,.2f}".rstrip("0").rstrip(".") + " seconds"
    return exact if seconds < _A_MINUTE else f"{exact} ({_duration(seconds)})"


def region_fact(key: str, rows: list[str], some: str, none: str, *, moves: bool = False) -> Fact:
    """
    A fact that lists the things something is so of ('<some>: a, b.'), or says there are none (`none`).
    """
    return Fact(f"region.{key}", ABOUT_ALL, f"{some}: {listed(rows)}." if rows else none, moves)
