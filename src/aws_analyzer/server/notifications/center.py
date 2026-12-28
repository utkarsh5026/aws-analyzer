"""
What happened, newest first, and what was looked at. A failure is one notification from beginning to end: it's added
when it starts, and its recovery ends that same one, so a night with three failures reads as three lines, each saying
how it went. Kept in one small JSON file beside the watches' (off with them), by the profile and region the server
reads, so a restarted server still knows; the oldest go once there are more than KEPT_MOST. Several servers may share the
file, so one that changes it holds its lock and takes over what the others wrote first.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field, replace
from datetime import datetime
from pathlib import Path
from typing import Any

from ..kept_file import read_kept, stamp_of, write_kept
from ..watch.sharing import locked

KEPT_MOST = 200

WATCH = "watch"
COMMAND = "command"

BAD_NEWS = "bad"
GOOD_NEWS = "ok"

GOING_ON = "going_on"
RECOVERED = "recovered"
LET_GO = "let_go"


@dataclass(frozen=True)
class Notification:
    """
    One thing that happened: where the news is from (`source`), the service it's about, whether it's bad news (`tone`),
    what it says, and the page that shows it (`href`, opened by a link that says `action`). `state` is '' for what
    happened once; a failure is 'going_on', then 'recovered' or 'let_go' (nobody watched it any more), at `ended_at`.
    `thing` is what it's about among its source's own (a watched thing's ID).
    """

    id: str
    source: str
    service: str
    tone: str
    title: str
    more: str
    href: str
    at: datetime
    action: str = "Open it"
    thing: str = ""
    state: str = ""
    ended_at: datetime | None = None
    is_read: bool = False


@dataclass(frozen=True)
class UnderWay:
    """
    Something the user started, or asked about, that hasn't ended (errands.py, follower.py): its ID, which its
    notification will have too, what it is in a few words, the page to go back to and when it started. `can_drop` says
    it goes on in AWS by itself, so being told about its end can be called off.
    """

    id: str
    source: str
    service: str
    title: str
    href: str
    at: datetime
    can_drop: bool = False


@dataclass(frozen=True)
class NotificationList:
    """
    Every notification kept, newest first, and what's under way. `revision` changes whenever they do, so a page knows
    when to ask again.
    """

    notifications: list[Notification]
    revision: str
    under_way: list[UnderWay] = field(default_factory=list)


def _entry(notification: Notification) -> dict[str, Any]:
    ended_at = notification.ended_at
    return {**asdict(notification), "at": notification.at.isoformat(),
            "ended_at": ended_at.isoformat() if ended_at else None}


def _notification_of(entry: Any) -> Notification | None:
    """
    A notification from the file, None for what isn't one.
    """
    try:
        ended_at = entry["ended_at"]
        return Notification(**{**entry, "at": datetime.fromisoformat(entry["at"]),
                               "ended_at": datetime.fromisoformat(ended_at) if ended_at else None})
    except (KeyError, TypeError, ValueError):
        return None


def notifications_path(watches: Path | None) -> Path | None:
    """
    The file they're kept in, beside the watches' (watches.json's is watches.notifications.json); None when that's off.
    """
    return watches.with_name(f"{watches.stem}.notifications.json") if watches else None


class NotificationCenter:
    """
    The notifications of one place (a profile and region), kept in `path`, or only in memory without one. Any thread
    may call it.
    """

    def __init__(self, path: Path | None = None, place: str = "") -> None:
        self.path = path
        self.place = place
        self._lock = threading.RLock()
        self._made = f"{time.time_ns():x}"
        self._changes = 0
        self._under_way: dict[str, UnderWay] = {}
        self._seen = stamp_of(path)
        self._kept = self._load()

    def _load(self) -> list[Notification]:
        entries = read_kept(self.path).get(self.place)
        found = [_notification_of(entry) for entry in entries] if isinstance(entries, list) else []
        return [notification for notification in found if notification is not None]

    def _sync(self) -> None:
        """
        Takes over what another server wrote since the file was last read or written here. One that's gone or broken
        changes nothing: what's kept in memory stays.
        """
        stamp = stamp_of(self.path)
        if stamp is None or stamp == self._seen:
            return
        self._seen = stamp
        if not read_kept(self.path):
            return
        kept = self._load()
        if kept != self._kept:
            self._kept = kept
            self._changes += 1

    @contextmanager
    def _changing(self) -> Iterator[None]:
        """
        Holds the notifications and their file, as every server left them, while something of them is changed. Never
        within another: the file's lock is taken anew each time.
        """
        lock_path = self.path.with_name(f"{self.path.name}.lock") if self.path else None
        with self._lock, locked(lock_path):
            self._sync()
            yield

    @property
    def revision(self) -> str:
        """
        What changes whenever a notification does, and isn't the same in two servers.
        """
        with self._lock:
            self._sync()
            return f"{self._made}-{self._changes}"

    def _keep(self, notifications: list[Notification]) -> None:
        """
        Makes these the ones kept, when anything about them changed.
        """
        if notifications == self._kept:
            return
        self._kept = notifications[:KEPT_MOST]
        self._changes += 1
        if write_kept(self.path, {self.place: [_entry(each) for each in self._kept]}):
            self._seen = stamp_of(self.path)

    def _change(self, is_meant: Callable[[Notification], bool], **changes: Any) -> None:
        with self._changing():
            self._keep([replace(each, **changes) if is_meant(each) else each for each in self._kept])

    def shown(self) -> NotificationList:
        """
        Every notification, newest first, and what's under way.
        """
        with self._lock:
            revision = self.revision
            return NotificationList(list(self._kept), revision, list(self._under_way.values()))

    def begin(self, started: UnderWay) -> None:
        """
        Puts something under way. How it ended before is dropped: an execution may be redriven after it failed.
        """
        with self._changing():
            self._keep([each for each in self._kept if each.id != started.id])
            self._under_way[started.id] = started
            self._changes += 1

    def end(self, started_id: str, notification: Notification | None = None) -> None:
        """
        Takes something off what's under way, and keeps how it ended; without a notification, the user stopped it.
        """
        with self._lock:
            if self._under_way.pop(started_id, None) is not None:
                self._changes += 1
        if notification is not None:
            self.add(notification)

    def add(self, notification: Notification) -> str:
        """
        Adds one and returns its ID; one that's there already (two pages saw the same command finish) stays as it is.
        """
        with self._changing():
            if all(each.id != notification.id for each in self._kept):
                newest_first = sorted([notification, *self._kept], key=lambda each: each.at, reverse=True)
                self._keep(newest_first)
        return notification.id

    def going_on(self, thing: str) -> Notification | None:
        """
        The failure of a thing that hasn't ended, if there's one.
        """
        with self._lock:
            self._sync()
            return next((each for each in self._kept if each.thing == thing and each.state == GOING_ON), None)

    def recovered(self, thing: str, at: datetime) -> str:
        """
        Ends a thing's failure well, and returns its ID; '' when it had none here (it was failing before anyone
        watched it).
        """
        failure = self.going_on(thing)
        if failure is None:
            return ""
        self._change(lambda each: each.id == failure.id, state=RECOVERED, ended_at=at)
        return failure.id

    def keep_going_on(self, things: Iterable[str]) -> None:
        """
        Lets go of the failures of everything but these: nobody watches the others, so how they end is never known.
        """
        watched = set(things)
        self._change(lambda each: each.state == GOING_ON and each.thing not in watched, state=LET_GO)

    def read(self, ids: Iterable[str] | None = None) -> None:
        """
        Marks these as looked at, or all of them.
        """
        meant = None if ids is None else set(ids)
        self._change(lambda each: meant is None or each.id in meant, is_read=True)

    def clear(self) -> None:
        """
        Forgets everything but the failures still going on, which are then read: they still have an ending to tell.
        """
        with self._changing():
            self._keep([replace(each, is_read=True) for each in self._kept if each.state == GOING_ON])
