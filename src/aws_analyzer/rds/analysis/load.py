"""
What keeps a database busy, pure: its load by statement in one sentence, and what each kind of wait means.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from ..._kit.days import last_days
from ..._kit.fmt import _plural
from ..models import DatabaseLoad, LoadHistory
from .usage import percent_words

_HOURS_PER_DAY = 24
_MOMENT = timedelta(microseconds=1)

_QUIET = 0.05
_ONE_QUERY = 0.4
_LONG_OVER = 1.0
_MINUTES_PER_HOUR = 60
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


def merged_waits(history: LoadHistory) -> dict[str, list[float]]:
    """
    The load over time by what each wait means, waits that mean the same added up, the largest first.
    """
    merged: dict[str, list[float]] = {}
    for name, values in history.waits.items():
        says = wait_words(name)
        merged[says] = [one + other for one, other in zip(merged.get(says, [0.0] * len(values)), values)]
    return dict(sorted(merged.items(), key=lambda pair: sum(pair[1]), reverse=True))


@dataclass
class LoadPeak:
    """
    The busiest moment of a load: its sessions at work and when, and for how many hours there were more than vCPUs.
    """

    load: float
    at: datetime
    hours_over: float


def load_peak(load: DatabaseLoad, without: str = "") -> LoadPeak | None:
    """
    How busy it got, or how busy it would have been without one statement (its id); None with no history.
    """
    history = load.history
    if history is None or not history.times or without and without not in history.statements:
        return None
    totals = history.totals
    if not totals:
        return None
    if without:
        totals = [max(total - part, 0.0) for total, part in zip(totals, history.statements[without])]
    busiest = max(range(len(totals)), key=totals.__getitem__)
    over = sum(total > load.vcpus for total in totals) if load.vcpus else 0
    return LoadPeak(totals[busiest], history.times[busiest], over * history.minutes / _MINUTES_PER_HOUR)


def _hours_words(hours: float) -> str:
    return "under an hour" if hours < 1 else _plural(round(hours), "hour")


def _load_detail(load: DatabaseLoad, peak: LoadPeak | None) -> str:
    """
    The sessions at work against the vCPUs: at the busiest when it's known, else on average.
    """
    window = _window_words(load)
    on_vcpus = f", on {_plural(load.vcpus, 'vCPU')}" if load.vcpus else ""
    if peak is None:
        return f"{load.total:.1f} sessions were at work at once on average over {window}{on_vcpus}."
    detail = f"At its busiest, {peak.load:.1f} sessions were working or waiting at once{on_vcpus}."
    if peak.hours_over:
        detail += f" It had more than it can run at once for {_hours_words(peak.hours_over)} of {window}."
    return detail


def _window_words(load: DatabaseLoad) -> str:
    hours = load.hours
    if load.end is not None:
        return last_days(max(round(hours / _HOURS_PER_DAY), 1), (load.end - _MOMENT).date())
    return "the last hour" if hours == 1 else f"the last {hours} hours"


def load_verdict(load: DatabaseLoad) -> LoadVerdict:
    """
    Whether more sessions were at work than it has vCPUs for, and whether one statement is behind it.
    """
    if load.total < _QUIET or not load.queries:
        return LoadVerdict("Hardly anything ran", f"Nothing kept it busy over {_window_words(load)}.", "ok")
    top, peak = load.queries[0], load_peak(load)
    share, wait = top.load / load.total, next(iter(top.waits), "")
    reason = f", mostly {wait_words(wait)[0].lower()}{wait_words(wait)[1:]}" if wait else ""
    is_over = bool(load.vcpus and load.total > load.vcpus or peak and peak.hours_over >= _LONG_OVER)
    tone, detail = "warn" if is_over else "ok", _load_detail(load, peak)
    if share >= _ONE_QUERY:
        return LoadVerdict(f"One statement is {percent_words(share)} of its load{reason}", detail, tone)
    if is_over:
        return LoadVerdict("More sessions are at work than it has vCPUs for", detail, tone)
    return LoadVerdict("No single statement stands out", detail, tone)
