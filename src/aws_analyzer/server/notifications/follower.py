"""
Follows what runs in AWS to its end and tells the notification centre, whatever page is open by then: what the page's
user started (an execution, a sync), and what they opened while it was running and want to be told about. Each thing is
asked about with one cheap read (endings.py), often while it's young and then less and less, so one that has run for
hours is asked about once a minute.

What's followed is kept beside the notifications (watches.follows.json), so a restarted server goes on and says what
ended meanwhile. Several servers may follow the same thing: the first to see its end takes it off the file, and the
others then say nothing.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _aws_refusal, _error_code
from ..._kit.fmt import _utcnow
from ..kept_file import read_kept, write_kept
from ..watch.sharing import locked
from .center import NotificationCenter, UnderWay
from .endings import ending_of
from .errands import Errand, Outcome, ended_notification, errand_id

log = logging.getLogger("aws_analyzer.server")

ASK_FIRST = 2.0
ASK_MOST = 60.0
ASKS_PER_AGE = 20
FOLLOWED_MOST = 50
WONT_CHANGE = ("AccessDenied", "DoesNotExist", "NotFound", "InvalidArn", "ValidationException", "UnauthorizedOperation")


@dataclass(frozen=True)
class Follow:
    """
    One thing followed: its kind and what names it (endings.py), what it's called, and since when it has run.
    """

    kind: str
    parts: tuple[str, ...]
    errand: Errand
    since: datetime

    @property
    def id(self) -> str:
        """
        The ID it has in the notification centre, under way and once it has ended.
        """
        return errand_id(self.kind, "|".join(self.parts))

    def under_way(self) -> UnderWay:
        return UnderWay(id=self.id, source=self.kind, service=self.errand.service, title=self.errand.title,
                        href=self.errand.href, at=self.since, can_drop=True)

    def entry(self) -> dict[str, Any]:
        return {"kind": self.kind, "parts": list(self.parts), "title": self.errand.title, "href": self.errand.href,
                "thing": self.errand.thing, "since": self.since.isoformat()}


def _follow_of(entry: Any) -> Follow | None:
    """
    A follow from the file, None for what isn't one.
    """
    try:
        kind, parts = entry["kind"], tuple(entry["parts"])
        errand = Errand(kind, ending_of(kind, parts).service, entry["title"], entry["href"], entry["thing"])
        return Follow(kind, parts, errand, datetime.fromisoformat(entry["since"]))
    except (KeyError, TypeError, ValueError):
        return None


class FollowStore:
    """
    The follows of one place (a profile and region) in their file; nothing is kept without one.
    """

    def __init__(self, path: Path | None, place: str) -> None:
        self.path = path
        self.place = place

    def load(self) -> list[Follow]:
        entries = read_kept(self.path).get(self.place)
        found = [_follow_of(entry) for entry in entries] if isinstance(entries, list) else []
        return [follow for follow in found if follow is not None]

    def _change(self, change: Callable[[list[Follow]], list[Follow]]) -> bool:
        if self.path is None:
            return False
        with locked(self.path.with_name(f"{self.path.name}.lock")):
            return write_kept(self.path, {self.place: [each.entry() for each in change(self.load())]})

    def add(self, follow: Follow) -> bool:
        """
        Keeps one; whether it could.
        """
        return self._change(lambda kept: [*(each for each in kept if each.id != follow.id), follow])

    def remove(self, follow_id: str) -> bool:
        """
        Takes one out; whether it was still there.
        """
        was_there: list[Follow] = []

        def without(kept: list[Follow]) -> list[Follow]:
            was_there.extend(each for each in kept if each.id == follow_id)
            return [each for each in kept if each.id != follow_id]

        self._change(without)
        return bool(was_there)


def next_ask(age: float) -> float:
    """
    The seconds to the next question about a thing that has run for `age` seconds.
    """
    return min(ASK_MOST, max(ASK_FIRST, age / ASKS_PER_AGE))


def _will_change(exc: ClientError) -> bool:
    return not any(word in _error_code(exc) for word in WONT_CHANGE)


class Follower:
    """
    Follows things to their end on one thread, which lives while there's something to follow. `core` gives a service's
    analyzer to ask through.
    """

    def __init__(self, core: Callable[[str], Any], center: Callable[[], NotificationCenter]) -> None:
        self._core = core
        self._center = center
        self._changed = threading.Condition()
        self._follows: dict[str, Follow] = {}
        self._due: dict[str, float] = {}
        self._kept: set[str] = set()
        self._thread: threading.Thread | None = None
        self._is_stopped = False

    def _store(self) -> FollowStore:
        center = self._center()
        path = center.path
        return FollowStore(path.with_name(path.name.replace("notifications", "follows")) if path else None, center.place)

    def started(self, kind: str, *parts: str) -> None:
        """
        Follows what the page's user just started; one whose end can't be asked about (an Express execution), or that
        can't be followed now, is left out: that it started is what matters to whoever called this.
        """
        try:
            errand = ending_of(kind, parts).errand(self._core(ending_of(kind, parts).service), parts)
            self._begin(Follow(kind, parts, errand, _utcnow()))
        except (ValueError, ClientError, BotoCoreError) as exc:
            log.info("Not following %s %s: %s", kind, parts, exc)

    def follow(self, kind: str, *parts: str) -> None:
        """
        Follows something that runs already. One that has ended by now is told at once. A ValueError, or AWS's own error,
        when it can't be followed.
        """
        ending = ending_of(kind, parts)
        with self._changed:
            if errand_id(kind, "|".join(parts)) in self._follows:
                return
        core = self._core(ending.service)
        errand = ending.errand(core, parts)
        look = ending.look(core, parts, errand.title)
        follow = Follow(kind, parts, errand, look.started or _utcnow())
        if look.outcome is not None:
            self._center().add(ended_notification(follow.id, errand, look.outcome))
            return
        self._begin(follow)

    def _begin(self, follow: Follow) -> None:
        with self._changed:
            if len(self._follows) >= FOLLOWED_MOST:
                raise ValueError(f"{FOLLOWED_MOST} things are followed already: stop following one, behind the bell.")
            self._follows[follow.id] = follow
            self._due[follow.id] = time.monotonic() + ASK_FIRST
            if self._store().add(follow):
                self._kept.add(follow.id)
            self._center().begin(follow.under_way())
            if self._thread is None and not self._is_stopped:
                self._thread = threading.Thread(target=self._run, name="aws-analyzer-follower", daemon=True)
                self._thread.start()
            self._changed.notify_all()

    def resume(self) -> None:
        """
        Goes on with what was followed when the server last ran.
        """
        for follow in self._store().load()[:FOLLOWED_MOST]:
            self._begin(follow)

    def forget(self, follow_id: str) -> None:
        """
        Follows a thing no longer: how it ends isn't told.
        """
        if self._drop(follow_id):
            self._store().remove(follow_id)
            self._center().end(follow_id)

    def stop(self) -> None:
        """
        Asks about nothing any more; what was followed stays kept for the next server.
        """
        with self._changed:
            self._is_stopped = True
            self._changed.notify_all()

    def _drop(self, follow_id: str) -> bool:
        with self._changed:
            self._due.pop(follow_id, None)
            return self._follows.pop(follow_id, None) is not None

    def _wait_for_due(self) -> list[Follow] | None:
        """
        The follows to ask about now, once there are any; None when nothing is left to follow.
        """
        with self._changed:
            while self._follows and not self._is_stopped:
                wait = min(self._due.values()) - time.monotonic()
                if wait <= 0:
                    return [self._follows[each] for each, due in self._due.items() if due <= time.monotonic()]
                self._changed.wait(wait)
            self._thread = None
            return None

    def _run(self) -> None:
        while (due := self._wait_for_due()) is not None:
            for follow in due:
                self._ask(follow)

    def _ask(self, follow: Follow) -> None:
        try:
            outcome = self._outcome(follow)
        except Exception:  # noqa: BLE001 - the thread's guard: one answer nobody foresaw must not stop the others
            log.exception("Couldn't tell how %s stands", follow.id)
            outcome = None
        if outcome is not None:
            self._end(follow, outcome)
            return
        with self._changed:
            if follow.id in self._follows:
                age = (_utcnow() - follow.since).total_seconds()
                self._due[follow.id] = time.monotonic() + next_ask(age)

    def _outcome(self, follow: Follow) -> Outcome | None:
        """
        How a thing ended, None while it runs or when AWS couldn't say this once. A refusal that won't change says so.
        """
        ending, title = ending_of(follow.kind, follow.parts), follow.errand.title
        try:
            return ending.look(self._core(ending.service), follow.parts, title).outcome
        except ClientError as exc:
            if _will_change(exc):
                return None
            return Outcome(True, f"{title} was started, but its end can't be told", _aws_refusal(exc))
        except ValueError as exc:
            return Outcome(True, f"{title} was started, but its end can't be told", str(exc))
        except BotoCoreError as exc:
            log.info("Couldn't ask about %s: %s", follow.id, exc)
            return None

    def _end(self, follow: Follow, outcome: Outcome) -> None:
        """
        Tells how a thing ended, unless it was dropped meanwhile, here or by another server.
        """
        if not self._drop(follow.id):
            return
        was_kept = follow.id in self._kept
        self._kept.discard(follow.id)
        is_still_kept = self._store().remove(follow.id)
        is_told_elsewhere = was_kept and not is_still_kept
        self._center().end(follow.id, None if is_told_elsewhere else ended_notification(follow.id, follow.errand, outcome))
