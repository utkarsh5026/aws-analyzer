"""
A Look: what one check of a service found, as it's kept to compare with the next. A problem is told from others by
what it says without its amounts, since "running for 9d 3h, about $100.96 so far" is the same problem tomorrow with
other numbers. No AWS call.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import asdict, dataclass, replace
from typing import Any

from ..attention import Concern

LEVELS = ("info", "warn", "bad")
_ASIDE = re.compile(r"\s*\([^)]*\)")
_MONEY = re.compile(r"<?\$[\d,.]*\d(/\w+)?")
_DAY = re.compile(r"\b(\d{4}-\d{2}-\d{2}|\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)\b")
_AMOUNT = re.compile(r"(?<![\w./:-])(?<!port )(?<!version )\d[\d,.]*(%|mo|ms|min|[smhdwy]| ?[KMGT]?B)?(?![\w/:-])")
_COUNTED_WORD = re.compile(r"# ([a-z]+?)s?\b")
_ONE_OR_MANY = {"have": "has", "are": "is", "were": "was"}
_CARD_AMOUNT = re.compile(r"<?\$([\d,]+(?:\.\d+)?)")
_MONTHLY = "/ month"


@dataclass(frozen=True)
class Problem:
    """
    One finding about one thing: what tells it from others (its key), how bad, what it said, and the thing it names
    ('' when its sentence does).
    """

    key: str
    level: str
    headline: str
    target: str = ""


@dataclass(frozen=True)
class Cost:
    """
    What a service's report says it costs, under the report's own label ('Est. cost / month').
    """

    label: str
    amount: float


@dataclass(frozen=True)
class Look:
    """
    What a check of a service found: its problems by key and its cost when it gives one. `is_whole` is False when a
    part of the service couldn't be read, so a problem that's missing may still be there.
    """

    problems: dict[str, Problem]
    cost: Cost | None = None
    is_whole: bool = True


def problem_key(headline: str, target: str = "") -> str:
    """
    What a problem says without what changes by itself: its amounts, ages, dates and asides. Digits within a name
    ('churn-v1') and a port or version stay.
    """
    text = _DAY.sub("#", _MONEY.sub("#", _ASIDE.sub("", headline)))
    text = _COUNTED_WORD.sub(r"# \1", _AMOUNT.sub("#", text))
    words = [_ONE_OR_MANY.get(word, word) for word in text.split()]
    return f"{' '.join(words).rstrip('.')}|{target}"


def worse_of(one: Problem, other: Problem) -> Problem:
    """
    The worse of two findings with the same key.
    """
    return other if LEVELS.index(other.level) > LEVELS.index(one.level) else one


def _problems(concerns: Iterable[Concern]) -> dict[str, Problem]:
    found: dict[str, Problem] = {}
    for concern in concerns:
        for target in [each.name for each in concern.targets] or [""]:
            problem = Problem(problem_key(concern.headline, target), concern.level, concern.headline, target)
            found[problem.key] = worse_of(found.get(problem.key, problem), problem)
    return found


def cost_in(cards: list[list[str]]) -> Cost | None:
    """
    What the report's cards say the service costs: its monthly card, else the first about cost; None without one.
    """
    priced = [(label, _CARD_AMOUNT.match(value)) for label, value, *_ in cards]
    costs = [Cost(label, float(amount[1].replace(",", ""))) for label, amount in priced if amount]
    monthly = [cost for cost in costs if _MONTHLY in cost.label]
    about_cost = [cost for cost in costs if "cost" in cost.label.lower()]
    return next(iter([*monthly, *about_cost]), None)


def look_of(concerns: list[Concern], cards: list[list[str]], *, is_whole: bool) -> Look:
    """
    A check's findings and cards as a Look. The concerns are the ones read without the service's names, so what a
    problem is called never depends on whether the search was used before.
    """
    return Look(_problems(concerns), cost_in(cards), is_whole)


def look_entry(look: Look) -> dict[str, Any]:
    """
    A look as JSON, for the file.
    """
    return {"problems": [asdict(problem) for problem in look.problems.values()],
            "cost": asdict(look.cost) if look.cost else None, "is_whole": look.is_whole}


def look_from(entry: dict[str, Any]) -> Look | None:
    """
    A look from the file, None for what isn't one.
    """
    try:
        problems = [Problem(**each) for each in entry["problems"]]
        cost = Cost(**entry["cost"]) if entry["cost"] else None
        is_known = all(problem.level in LEVELS for problem in problems)
        return Look({problem.key: problem for problem in problems}, cost, bool(entry["is_whole"])) if is_known else None
    except (KeyError, TypeError):
        return None


def settled(look: Look, before: Look | None) -> Look:
    """
    The look to keep: one that couldn't read everything keeps the problems known before, so they don't come back as
    new once the service can be read again.
    """
    if look.is_whole or before is None:
        return look
    return replace(look, problems={**before.problems, **look.problems}, cost=look.cost or before.cost)
