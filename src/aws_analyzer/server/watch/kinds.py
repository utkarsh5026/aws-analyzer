"""
What a service writes so its things can be watched: a WatchKind. Only the first five fields are needed (what it's
called, how to find one, which numbers to read and the page that shows it); a kind that gives no judge() gets
judge_by_usual, which compares each number with the hour before it. The optional ones make a tile say more:

- judge: what the numbers mean, in words;
- look: a free or cheap read of its own between CloudWatch's minutes (a queue's counts), every LOOK_SECONDS;
- dig: what's behind a failure, read only while judge() says 'bad' (a function's error lines), once a minute;
- logs: the log groups it writes to, so its lines join the ones under the wall;
- changed: when it was last changed, marked on its lane;
- waits: what "Tell me when..." offers for it (waits.py): it's empty, it finished.

To add a service: write <service>_kind.py with a make_kind() that returns one of these, and add it to KIND_MODULES.
Import what it uses from the analyzer's package (`from ...messaging import Queue`), never from a module inside it: the
page asks for its catalog and the wall at once, on two threads, and only importing the package itself waits for the
other thread to finish importing it.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import datetime
from functools import lru_cache
from importlib import import_module
from statistics import median
from typing import Any

from .model import OK, QUIET, WARN, Chart, Found, KindOffered, Link, Metric, Reading, Seen
from .waits import WaitKind, offered

KIND_MODULES = ("lambda_kind", "queue_kind", "machine_kind", "table_kind", "api_kind", "ecs_kind")

RECENT_MINUTES = 5
OFF_RATIO = 3.0


class NotFound(ValueError):
    """
    The thing asked for isn't there, or can't be watched, in words.
    """


@dataclass(frozen=True)
class WatchKind:
    """
    How one kind of thing is watched. `key` is also what its service's search calls it (Resource.kind). `page` turns
    the watched name into the address of its page, and `pages` are the 'service/command' addresses that show one.
    """

    key: str
    service: str
    title: str
    find: Callable[[Any, str], Found]
    metrics: Callable[[Found], list[Metric]]
    page: Callable[[str], str]
    pages: tuple[str, ...] = ()
    judge: Callable[[Seen, str], Reading] | None = None
    look: Callable[[Any, Found], Any] | None = None
    dig: Callable[[Any, Seen], Any] | None = None
    logs: Callable[[Found], list[str]] | None = None
    changed: Callable[[Found], datetime | None] | None = None
    waits: tuple[WaitKind, ...] = ()

    def read(self, seen: Seen, name: str) -> Reading:
        """
        What the numbers say, by the kind's own judgement or the usual one, with a button to its page when the
        judgement gave none.
        """
        reading = self.judge(seen, name) if self.judge else judge_by_usual(seen, self.metrics(seen.found))
        if reading.links:
            return reading
        return replace(reading, links=[Link("Open it", self.page(name))])

    def offered(self) -> KindOffered:
        """
        The kind as the page offers it.
        """
        return KindOffered(self.key, self.service, self.title, list(self.pages), offered(self.waits))


def _number(value: float, unit: str) -> str:
    text = f"{value:,.0f}" if value >= 10 or value == int(value) else f"{value:,.1f}"
    return f"{text}{unit}" if unit.startswith("%") else f"{text} {unit}".strip()


def _is_off(values: list[float]) -> bool:
    """
    Whether the last RECENT_MINUTES are well over what the rest of the hour was.
    """
    recent, before = values[-RECENT_MINUTES:], values[:-RECENT_MINUTES]
    if not before:
        return False
    usual = median(before)
    return usual > 0 and median(recent) >= OFF_RATIO * usual


def judge_by_usual(seen: Seen, metrics: list[Metric]) -> Reading:
    """
    What a kind without a judgement of its own says: its first number now, as a warning when any of its numbers is
    over OFF_RATIO times what it was in the hour before.
    """
    lead = metrics[0]
    now = seen.last(lead.key)
    label = lead.label or lead.name
    chart = Chart("line", seen.series.get(lead.key, []), label)
    if now is None:
        return Reading(QUIET, "Quiet", "CloudWatch has nothing for the last hour", chart)
    off = [metric for metric in metrics if _is_off([v for v in seen.series.get(metric.key, []) if v is not None])]
    says = _number(now, lead.unit)
    if off:
        names = ", ".join(metric.label or metric.name for metric in off)
        return Reading(WARN, f"{says}, more than usual", f"{names}: over {OFF_RATIO:.0f} times the hour before", chart)
    return Reading(OK, says, f"{label}, about what the last hour was", chart)


@lru_cache(maxsize=1)
def built_in_kinds() -> dict[str, WatchKind]:
    """
    Every kind of KIND_MODULES by its key, imported the first time Watch is asked for.
    """
    made = [import_module(f".{module}", __package__).make_kind() for module in KIND_MODULES]
    return {kind.key: kind for kind in made}
