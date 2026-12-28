"""
Names the way people type them (pure): in any case, a part of one, or with a typo. Every service names things with
this, so a name's upper and lower case never decides whether it's found. A name that differs only by case is taken for
the real one (same_name); a mistyped one never is, since a near miss can be another thing: close_names() are what to
offer instead.
"""

from __future__ import annotations

import difflib
import fnmatch
import re
from typing import Iterable

_WILDCARDS = "*?["
_NAME_WORD_RE = re.compile(r"[^\W\d]\w{2,}")
_LENGTH_APART = 3
_ALIKE_NAMES = 0.75


def matches_name(name: str, match: str | None) -> bool:
    """
    Whether a name is one that match= asks for, in any case: a glob over the whole name ('prod-*'), or a word without
    a wildcard anywhere in it ('orders' finds 'Prod-Orders-v2'). Nothing asked for matches every name.
    """
    wanted = str(match or "").strip().lower()
    if any(mark in wanted for mark in _WILDCARDS):
        return fnmatch.fnmatchcase(name.lower(), wanted)
    return wanted in name.lower()


def same_name(wanted: str, names: Iterable[str]) -> str | None:
    """
    The real name behind one typed in any case: itself when it's there, else the only one that differs just by case.
    None when there's none, or when several do ('Orders' and 'orders' for 'ORDERS'), since either could be meant.
    """
    known = list(names)
    if wanted in known:
        return wanted
    alike = {name for name in known if name.lower() == wanted.lower()}
    return alike.pop() if len(alike) == 1 else None


def close_names(wanted: str, names: Iterable[str], *, n: int = 3, cutoff: float = 0.5) -> list[str]:
    """
    The names a mistyped one was probably meant to be, at most `n`, in any case: the ones that differ only by case
    first, then the closest in spelling, then those that hold what was typed ('etl' -> 'orders-etl').
    """
    typed = wanted.strip().lower()
    if not typed:
        return []
    by_lower: dict[str, list[str]] = {}
    for name in dict.fromkeys(names):
        by_lower.setdefault(name.lower(), []).append(name)
    spelled = difflib.get_close_matches(typed, list(by_lower), n=n, cutoff=cutoff)
    holding = [name for name in by_lower if typed in name]
    ranked = dict.fromkeys([*([typed] if typed in by_lower else []), *spelled, *holding])
    return [name for lowered in ranked for name in by_lower[lowered]][:n]


def did_you_mean(close: Iterable[str]) -> str:
    """
    Close names as the end of a "not there" sentence: ' Did you mean 'orders' or 'orders-dev'?', '' for none.
    """
    offered = " or ".join(repr(name) for name in close)
    return f" Did you mean {offered}?" if offered else ""


def name_words(texts: Iterable[str]) -> list[str]:
    """
    The different words in some text that could be names, in the order they first come.
    """
    return list(dict.fromkeys(word for text in texts for word in _NAME_WORD_RE.findall(text)))


def near_words(searched: str, texts: Iterable[str], *, n: int = 3) -> list[str]:
    """
    Words in some text (code, log lines) spelled like the ones searched for and not found, for "did you mean":
    'custmer_id' -> ['customer_id']. A word that is there, in any case, isn't a typo, so it suggests nothing.
    """
    known: dict[str, str] = {}
    for word in name_words(texts):
        known.setdefault(word.lower(), word)
    found: dict[str, None] = {}
    for word in dict.fromkeys(_NAME_WORD_RE.findall(searched.lower())):
        if word in known:
            continue
        alike = [each for each in known if abs(len(each) - len(word)) <= _LENGTH_APART]
        found.update(dict.fromkeys(difflib.get_close_matches(word, alike, n=n, cutoff=_ALIKE_NAMES)))
    return [known[word] for word in found][:n]
