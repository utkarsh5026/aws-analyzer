"""
What to do about one statement, pure: why it's heavy, what usually helps, what the load would be without it, and the
EXPLAIN to copy. Nothing here runs it.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..helpers import is_mysql, is_postgres
from ..models import DatabaseLoad, QueryLoad
from .load import LoadPeak, load_peak, wait_words

_OFTEN_A_SECOND = 100
_QUICK_MS = 10
_CUT_AT = 500
_WRITES = ("insert", "update", "delete", "merge", "replace")
_EXPLAINED = ("select", "with", *_WRITES)


@dataclass
class StatementHelp:
    """
    What usually helps a statement, what its load leaves when it's gone ('' when that isn't known), and its EXPLAIN
    ('' for one that can't be explained, or whose text AWS cut short).
    """

    says: str
    without: str
    explain: str


def _first_word(text: str) -> str:
    return (text.split(None, 1) or [""])[0].lower()


def _advice(query: QueryLoad, engine: str) -> str:
    """
    What usually helps, by what it waits for most and whether it writes.
    """
    wait = wait_words(next(iter(query.waits), ""))
    is_write = _first_word(query.text) in _WRITES
    is_often = (query.calls_per_second or 0) >= _OFTEN_A_SECOND and (query.ms_per_call or 0) < _QUICK_MS
    if wait == "Waiting for a lock":
        named = " 'What blocks what?' below names the one in the way." if is_postgres(engine) else ""
        return ("Another transaction holds the rows it wants. Keep transactions short, and change rows in the same order "
                f"everywhere.{named}")
    if wait == "Reading or writing the disk" and is_write:
        return ("Each commit waits for the disk. Put several rows in one statement or one transaction, so it waits once "
                "for all of them.")
    if is_often:
        return ("Each run is quick, but there are many of them. Ask for several rows at once, or keep the answer in the "
                "application for a while.")
    if wait == "Reading or writing the disk":
        return ("It reads rows that aren't in memory. An index on the columns it filters and sorts by usually means far "
                "fewer to read.")
    if wait == "Using the CPU":
        return ("It works through many rows each time. An index, or asking for fewer rows, cuts that; a report can run on "
                "a reader instead.")
    return ""


def _without(load: DatabaseLoad, whole: LoadPeak | None, rest: LoadPeak | None) -> str:
    """
    The busiest moment with and without it, and whether what's left fits the vCPUs.
    """
    if whole is None or rest is None:
        return ""
    says = f"Without it, the busiest moment goes from {whole.load:.1f} sessions at once to {rest.load:.1f}"
    if not load.vcpus or whole.load <= load.vcpus:
        return f"{says}."
    return f"{says}, {'still over' if rest.load > load.vcpus else 'within'} its {load.vcpus} vCPUs."


def _explain(text: str, engine: str) -> str:
    can_explain = (is_postgres(engine) or is_mysql(engine)) and _first_word(text) in _EXPLAINED
    return f"EXPLAIN {text}" if can_explain and len(text) < _CUT_AT else ""


def statement_help(load: DatabaseLoad, query: QueryLoad) -> StatementHelp:
    """
    What to do about one of a load's statements.
    """
    without = _without(load, load_peak(load), load_peak(load, without=query.id))
    return StatementHelp(_advice(query, load.engine), without, _explain(query.text, load.engine))
