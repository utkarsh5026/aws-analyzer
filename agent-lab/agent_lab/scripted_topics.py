"""
What the scripted model (scripted_model.py) knows to ask and answer: a Topic is one question with the tools it calls, the
points it writes from the facts and the answer it gives. Each service's are in <service>_topics.py.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

LEFT_OUT = 1

Facts = dict[str, str]
Points = list[tuple[str, str]]


@dataclass(frozen=True)
class Topic:
    """
    A question it knows: its kind, its words ({n} is the function, bucket or state machine), what it thinks aloud, the
    tools it calls, the points it writes from the facts ([] when they don't hold one) and the answer it gives from the
    tools' results.
    """

    kind: str
    asks: str
    thinks: str
    calls: Callable[[str], list[tuple[str, dict[str, Any]]]]
    points: Callable[[str, Facts], Points]
    answers: Callable[[str, list[dict[str, Any]]], str]

    def name_in(self, text: str) -> str | None:
        """
        What a question of this topic is about ('' for one about them all), None for another question.
        """
        pattern = re.escape(self.asks).replace(re.escape("{n}"), "(?P<n>\\S+?)")
        found = re.search(pattern, text)
        return None if found is None else found.groupdict().get("n", "")


def pick(facts: Facts, key: str, pattern: str, says: str) -> Points:
    """
    One point: `says` filled in with what `pattern` finds in a fact, citing it; [] when it isn't there.
    """
    found = re.search(pattern, facts.get(key, ""))
    return [(says.format(*found.groups()), key)] if found else []
