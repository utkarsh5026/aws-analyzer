"""
"Tell me when...": something that ends (a queue is empty, an execution finishes, the calls after a deploy work), told
once. A service writes a WaitKind for each: begin() says what to compare with from now on, or refuses with a ValueError
when it's so already, and check() moves it on after every round of reads. What's kept between checks is a small dict
that goes in the watches' file, so a restarted server goes on waiting.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from .model import Found, Seen, Wait, WaitOffered

TOLD = "told"


@dataclass(frozen=True)
class Begun:
    """
    What a wait starts from: what it keeps, and what it's called when that depends on what was found ('ord-7f3a
    finishes'; '' for its kind's own label).
    """

    state: dict[str, Any] = field(default_factory=dict)
    label: str = ""


@dataclass(frozen=True)
class Checked:
    """
    A wait after a check: what it keeps, how far it is in a few words ('23 of 50 so far'), and once it's over, that
    and whether it ended badly.
    """

    state: dict[str, Any]
    says: str = ""
    is_done: bool = False
    is_bad: bool = False


@dataclass(frozen=True)
class WaitKind:
    """
    One thing to be told about. `label` finishes the sentence "Tell me when ..."; `about` is what a page may name
    besides the watched thing (one execution), and a kind that `needs_about` isn't in the menus, which can't name it.
    """

    key: str
    label: str
    begin: Callable[[Any, Found, str], Begun]
    check: Callable[[Any, Seen, dict[str, Any]], Checked]
    needs_about: bool = False


def offered(kinds: tuple[WaitKind, ...]) -> list[WaitOffered]:
    """
    The ones a menu can offer.
    """
    return [WaitOffered(kind.key, kind.label) for kind in kinds if not kind.needs_about]


def begin(kind: WaitKind, core: Any, found: Found, about: str, now: datetime) -> Wait:
    """
    A new wait; a ValueError in words when there's nothing to wait for.
    """
    if kind.needs_about and not about:
        raise ValueError(f"Say what to wait for: tell me when {kind.label}.")
    begun = kind.begin(core, found, about)
    return Wait(kind.key, about if kind.needs_about else "", begun.label or kind.label, now, begun.state)


def after_check(wait: Wait, checked: Checked, now: datetime) -> Wait:
    """
    The wait with what a check found.
    """
    return replace(wait, state=checked.state, says=checked.says, is_bad=checked.is_bad,
                   done_at=now if checked.is_done else None)
