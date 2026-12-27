"""
The days a list's numbers cover, and what a lister keeps of each window it has read, shared by every *_list.py: a list
on the last 7 days and the same list on a week in November are two reads, each kept for a while, so going back to the
first one reads nothing.

    ListWindow      `days` whole days, the last one `until` (None: up to now)
    list_window     the window an address asks for, refused when it's longer than the numbers are read for
    asked_days      an address's days= and until= as a lister's arguments
    WindowReads     what a lister has read, by window, the last WINDOWS_KEPT of them
"""

from __future__ import annotations

import time
from collections.abc import Hashable
from datetime import date
from typing import Any, Generic, NamedTuple, Protocol, TypeVar

from .._kit.days import read_until

WINDOWS_KEPT = 6


class ListWindow(NamedTuple):
    """
    The days a list's numbers cover: `days` of them, up to the day `until`, or up to now when it's None.
    """

    days: int
    until: date | None = None


def list_window(days: int, until: date | None, *, most: int) -> ListWindow:
    """
    The window asked for. Raises ValueError for one shorter than a day or longer than `most` days.
    """
    if not 1 <= days <= most:
        raise ValueError(f"days= is 1 to {most}; got {days}")
    return ListWindow(days, until)


def asked_days(days: int | None, until: str) -> dict[str, Any]:
    """
    An address's days= and until= as a lister's arguments, `days` left out when it isn't asked, for the list's own.
    Raises ValueError for an until= that isn't a day it can read.
    """
    asked: dict[str, Any] = {"until": read_until(until)}
    if days is not None:
        asked["days"] = days
    return asked


class _Read(Protocol):
    seconds_at: float


ReadT = TypeVar("ReadT", bound=_Read)


class WindowReads(Generic[ReadT]):
    """
    What a lister has read, by window (and by region, for a list that has one), each for `kept_for` seconds.
    """

    def __init__(self, kept_for: float) -> None:
        self._kept_for = kept_for
        self._reads: dict[Hashable, ReadT] = {}

    def fresh(self, key: Hashable) -> ReadT | None:
        """
        What was read for `key`, or None when it wasn't, or too long ago.
        """
        read = self._reads.get(key)
        if read is None or time.monotonic() - read.seconds_at >= self._kept_for:
            return None
        return read

    def keep(self, key: Hashable, read: ReadT) -> ReadT:
        """
        Keeps a read, in place of the oldest one when there are too many.
        """
        self._reads.pop(key, None)
        self._reads[key] = read
        while len(self._reads) > WINDOWS_KEPT:
            self._reads.pop(next(iter(self._reads)))
        return read
