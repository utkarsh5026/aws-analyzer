"""
The looks kept between runs: each service's two newest, in the explorers' history file (_kit/history.py), by the
profile and region the server reads. Looks less than an hour apart are one visit, so reloading a page doesn't lose
what changed since the last one. AWS_ANALYZER_HISTORY=off keeps none.
"""

from __future__ import annotations

from datetime import datetime

from ..._kit.history import PlaceHistory
from .changes import SinceThen, compare_looks
from .looks import Look, look_entry, look_from, settled

LOOKS_KIND = "service"


def remember_look(place: str, service: str, look: Look, now: datetime) -> SinceThen | None:
    """
    Keeps a look at a service and says what changed since the last visit to it; None on a first visit, or with the
    history off.
    """
    history = PlaceHistory.from_setting(True, LOOKS_KIND)
    if history is None:
        return None
    earlier = history.snapshot_before(place, service, now=now)
    before = look_from(earlier.data) if earlier else None
    history.save_snapshot(place, service, look_entry(settled(look, before)), at=now)
    return compare_looks(before, look, earlier.at) if earlier and before else None
