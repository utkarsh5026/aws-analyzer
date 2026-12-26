"""
What keeps a database busy, pure: its load by statement in one sentence, and what each kind of wait means.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..models import DatabaseLoad
from .usage import percent_words

_QUIET = 0.05
_ONE_QUERY = 0.4
_WAIT_WORDS = (
    ("CPU", "Using the CPU"), ("lock", "Waiting for a lock"), ("LWLock", "Waiting inside the database"),
    ("IO", "Reading or writing the disk"), ("io/", "Reading or writing the disk"), ("Client", "Waiting for the client"),
    ("synch/", "Waiting inside the database"), ("Timeout", "Sleeping"), ("IPC", "Waiting for another process"),
)


@dataclass
class LoadVerdict:
    """
    What the load comes to in a sentence, the facts behind it and its tone.
    """

    headline: str
    detail: str
    tone: str


def wait_words(name: str) -> str:
    """
    'IO:DataFileRead' -> 'Reading or writing the disk'; a wait it doesn't know keeps its name.
    """
    kind = name.split(":", 1)[0]
    if "lock" in name.lower() and not name.startswith(("LWLock", "synch/")):
        return "Waiting for a lock"
    return next((words for start, words in _WAIT_WORDS if kind.startswith(start)), name)


def load_verdict(load: DatabaseLoad) -> LoadVerdict:
    """
    Whether more sessions were at work than it has vCPUs for, and whether one statement is behind it.
    """
    window = "the last hour" if load.hours == 1 else f"the last {load.hours} hours"
    if load.total < _QUIET or not load.queries:
        return LoadVerdict("Hardly anything ran", f"Nothing kept it busy over {window}.", "ok")
    top = load.queries[0]
    share, wait = top.load / load.total, next(iter(top.waits), "")
    reason = f", mostly {wait_words(wait)[0].lower()}{wait_words(wait)[1:]}" if wait else ""
    detail = f"{load.total:.1f} sessions were at work at once on average over {window}"
    detail += f", on {load.vcpus} vCPUs." if load.vcpus else "."
    is_over = load.vcpus is not None and load.total > load.vcpus
    if share >= _ONE_QUERY:
        return LoadVerdict(f"One statement is {percent_words(share)} of its load{reason}", detail, "warn" if is_over else "ok")
    if is_over:
        return LoadVerdict("More sessions are at work than it has vCPUs for", detail, "warn")
    return LoadVerdict("No single statement stands out", detail, "ok")
