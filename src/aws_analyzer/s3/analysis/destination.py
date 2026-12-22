"""
Whether a typed S3 path is one that exists, for the box an upload or a copy is aimed with: each folder on the way is
marked there or not, and a name that's nearly one that exists is offered instead. No AWS calls: S3Analyzer.destination
reads what's there.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field

EXISTS, FRESH, NO_BUCKET, UNREADABLE, NOWHERE = "exists", "new", "no_bucket", "unreadable", "nowhere"
NEAR_EDITS = 2
MOST_SUGGESTIONS = 8


@dataclass
class PathStep:
    """
    One part of the path, the bucket first: its name, its address, and whether it's there (None: nobody looked).
    """

    name: str
    uri: str
    exists: bool | None


@dataclass
class Destination:
    """
    What's at a typed path: EXISTS (with how much is in it, `more` when that's only the first page), FRESH (nothing
    there yet, S3 makes a folder by itself), NO_BUCKET, UNREADABLE (`why`) or NOWHERE (no path yet). `is_file` says a
    file has that very name. `meant` is the address of a name one or two letters away, and `suggestions` what could
    finish the last part.
    """

    uri: str
    bucket: str
    prefix: str
    state: str
    steps: list[PathStep] = field(default_factory=list)
    folders: int = 0
    files: int = 0
    more: bool = False
    is_file: bool = False
    meant: str = ""
    suggestions: list[str] = field(default_factory=list)
    why: str = ""


def edits_between(first: str, second: str) -> int:
    """
    How many letters to add, drop, change or swap with the next to turn one word into the other ('ordres' and
    'orders' are 1 apart).
    """
    before_last: list[int] = []
    last = list(range(len(second) + 1))
    for i, letter in enumerate(first, 1):
        row = [i]
        for j, other in enumerate(second, 1):
            best = min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (letter != other))
            is_swap = i > 1 and j > 1 and letter == second[j - 2] and first[i - 2] == other
            row.append(min(best, before_last[j - 2] + 1) if is_swap else best)
        before_last, last = last, row
    return last[-1]


def _differ_in_numbers_only(first: str, second: str) -> bool:
    return re.sub(r"\d+", "#", first) == re.sub(r"\d+", "#", second)


def near_name(typed: str, names: Iterable[str]) -> str:
    """
    The name closest to what was typed, when it's NEAR_EDITS letters away or fewer (and not a whole other word), else
    ''. Names that differ only in their numbers ('2025', '2026') are different on purpose.
    """
    wanted = typed.lower()
    ranked = sorted((edits_between(wanted, name.lower()), name) for name in names
                    if abs(len(name) - len(typed)) <= NEAR_EDITS and not _differ_in_numbers_only(typed, name))
    if not ranked or ranked[0][0] > min(NEAR_EDITS, len(typed) - 2):
        return ""
    return ranked[0][1]


def matching_names(typed: str, names: Iterable[str]) -> list[str]:
    """
    The names that could finish what's typed: those starting with it, then those holding it.
    """
    wanted = typed.lower()
    held = [name for name in dict.fromkeys(names) if wanted in name.lower() and name != typed]
    return sorted(held, key=lambda name: (not name.lower().startswith(wanted), name.lower()))[:MOST_SUGGESTIONS]
