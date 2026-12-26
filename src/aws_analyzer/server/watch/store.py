"""
What's watched, kept in one small JSON file so it survives a closed tab and a restarted server: watches.json in the
cache's watch/ folder, or AWS_ANALYZER_WATCHES's path (off keeps nothing on disk). It holds kinds and names, by the
profile and region the server reads, so a server on another account shows that account's own, and what someone asked to
be told about each (waits.py), so a restarted server goes on waiting, the saved sets (sets.py), and the news of the
last EVENTS_KEPT_FOR with whether each thing was failing (alerts.py), so a restart neither loses nor repeats any.
Written to <name>.part then renamed, readable by this user only; nothing deletes it. Several servers may share it, so
one that changes it holds locked() and reads what the others wrote first.
"""

from __future__ import annotations

import json
import os
from contextlib import AbstractContextManager
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from ..._kit.fmt import _utcnow
from ..._kit.history import _OFF
from ..._kit.local_files import sandbox_cache
from .alerts import Known
from .model import Event, Wait, Watch
from .sets import SetShelf, WatchSet
from .sharing import locked, write_private

WATCHES_ENV = "AWS_ANALYZER_WATCHES"
WATCHES_FOLDER = "watch"
WATCHES_FILE = "watches.json"
SETS_KEY = "sets"
NEWS_KEY = "news"
EVENTS_KEPT_FOR = timedelta(days=7)


def watches_path() -> Path | None:
    """
    The file the watches are kept in, None when AWS_ANALYZER_WATCHES is off.
    """
    chosen = os.environ.get(WATCHES_ENV, "").strip()
    if chosen.lower() in _OFF:
        return None
    if chosen:
        return Path(chosen).expanduser()
    return Path(sandbox_cache()) / WATCHES_FOLDER / WATCHES_FILE


def _read_all(path: Path) -> dict[str, Any]:
    try:
        kept = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return kept if isinstance(kept, dict) else {}


def _wait_of(entry: Any) -> Wait | None:
    """
    A wait from the file, None for what isn't one.
    """
    try:
        done_at = entry["done_at"]
        return Wait(str(entry["key"]), str(entry["about"]), str(entry["label"]), datetime.fromisoformat(entry["asked"]),
                    dict(entry["state"]), str(entry["says"]), bool(entry["is_bad"]),
                    datetime.fromisoformat(done_at) if done_at else None)
    except (KeyError, TypeError, ValueError):
        return None


def _wait_entry(wait: Wait) -> dict[str, Any]:
    return {"key": wait.key, "about": wait.about, "label": wait.label, "asked": wait.asked.isoformat(),
            "state": wait.state, "says": wait.says, "is_bad": wait.is_bad,
            "done_at": wait.done_at.isoformat() if wait.done_at else None}


def _watch_entry(watch: Watch) -> dict[str, Any]:
    entry: dict[str, Any] = {"kind": watch.kind, "name": watch.name}
    if watch.waits:
        entry["waits"] = [_wait_entry(wait) for wait in watch.waits]
    return entry


def _watch_of(entry: Any) -> Watch | None:
    if not isinstance(entry, dict):
        return None
    kind, name = entry.get("kind"), entry.get("name")
    if not (isinstance(kind, str) and isinstance(name, str)):
        return None
    kept = entry.get("waits")
    waits = [_wait_of(each) for each in kept] if isinstance(kept, list) else []
    return Watch(kind, name, tuple(wait for wait in waits if wait is not None))


def _set_of(entry: Any) -> WatchSet | None:
    """
    A saved set from the file, None for what isn't one or holds nothing.
    """
    if not isinstance(entry, dict) or not isinstance(entry.get("name"), str) or not isinstance(entry.get("things"), list):
        return None
    things = [_watch_of(each) for each in entry["things"]]
    known = tuple(thing for thing in things if thing is not None)
    return WatchSet(entry["name"], known) if known else None


def _shelf_entry(shelf: SetShelf) -> dict[str, Any]:
    sets = [{"name": each.name, "things": [_watch_entry(thing) for thing in each.things]} for each in shelf.sets]
    return {"open": shelf.open, "sets": sets}


def _event_of(entry: Any) -> Event | None:
    """
    An event from the file, None for what isn't one.
    """
    try:
        return Event(**{**entry, "at": datetime.fromisoformat(entry["at"])})
    except (KeyError, TypeError, ValueError):
        return None


def _known_of(entry: Any) -> Known:
    """
    What was known of a thing, nothing for what the file doesn't say.
    """
    try:
        since = entry["since"]
        return Known(True, bool(entry["is_failing"]), datetime.fromisoformat(since) if since else None)
    except (KeyError, TypeError, ValueError):
        return Known()


@dataclass
class News:
    """
    What Watch told lately, oldest first, and what it knows of each thing by its watch's ID.
    """

    events: list[Event] = field(default_factory=list)
    known: dict[str, Known] = field(default_factory=dict)


def _news_of(entry: Any) -> News:
    if not isinstance(entry, dict):
        return News()
    events, known = entry.get("events"), entry.get("known")
    told = [_event_of(each) for each in events] if isinstance(events, list) else []
    things = known.items() if isinstance(known, dict) else ()
    return News([event for event in told if event is not None], {key: _known_of(each) for key, each in things})


def _news_entry(news: News) -> dict[str, Any]:
    oldest = _utcnow() - EVENTS_KEPT_FOR
    known = {key: {"is_failing": each.is_failing, "since": each.since.isoformat() if each.since else None}
             for key, each in news.known.items() if each.is_read}
    return {"events": [{**asdict(event), "at": event.at.isoformat()} for event in news.events if event.at > oldest],
            "known": known}


class WatchStore:
    """
    The watches of one place (a profile and region) in the file.
    """

    def __init__(self, path: Path | None, place: str) -> None:
        self.path = path
        self.place = place
        self._seen = self._stamp()

    def _stamp(self) -> tuple[int, int, int] | None:
        """
        What tells one writing of the file from the next, None when it isn't there.
        """
        try:
            there = os.stat(self.path) if self.path else None
        except OSError:
            return None
        return (there.st_mtime_ns, there.st_ino, there.st_size) if there else None

    def locked(self) -> AbstractContextManager[None]:
        """
        Keeps other servers from changing the file meanwhile.
        """
        return locked(self.path.with_name(f"{self.path.name}.lock") if self.path else None)

    def is_changed(self) -> bool:
        """
        Whether another server wrote the file since this one last read or wrote it. A file that's gone isn't a change:
        what's watched goes on.
        """
        stamp = self._stamp()
        return stamp is not None and stamp != self._seen

    def catch_up(self) -> bool:
        """
        Counts the file as read as it is now, and says whether it can be: one that's broken says nothing new.
        """
        self._seen = self._stamp()
        return self.path is not None and bool(_read_all(self.path))

    def load(self) -> list[Watch]:
        """
        What's watched here, in the order it was added; nothing when the file isn't there or can't be read.
        """
        if self.path is None:
            return []
        entries = _read_all(self.path).get(self.place)
        found = [_watch_of(entry) for entry in entries] if isinstance(entries, list) else []
        return [watch for watch in found if watch is not None]

    def _shelved(self, key: str) -> Any:
        """
        What the file keeps for this place under a key of its own.
        """
        places = _read_all(self.path).get(key) if self.path else None
        return places.get(self.place) if isinstance(places, dict) else None

    def load_sets(self) -> SetShelf:
        """
        The sets saved here; none when the file isn't there or can't be read.
        """
        entry = self._shelved(SETS_KEY)
        if not isinstance(entry, dict) or not isinstance(entry.get("sets"), list):
            return SetShelf()
        sets = [_set_of(each) for each in entry["sets"]]
        return SetShelf(tuple(each for each in sets if each is not None), str(entry.get("open") or ""))

    def load_news(self) -> News:
        """
        What was told here lately and what was known of each thing; nothing when the file doesn't say.
        """
        return _news_of(self._shelved(NEWS_KEY))

    def save(self, watches: list[Watch], shelf: SetShelf | None = None, news: News | None = None) -> bool:
        """
        Keeps these as what's watched here, and as the saved sets and the news when they're given; other places' stay
        as they are. False when it couldn't be written (they're watched all the same, until the server stops).
        """
        if self.path is None:
            return False
        kept = _read_all(self.path)
        kept[self.place] = [_watch_entry(watch) for watch in watches]
        if shelf is not None:
            self._put(kept, SETS_KEY, _shelf_entry(shelf))
        if news is not None:
            self._put(kept, NEWS_KEY, _news_entry(news))
        is_written = write_private(self.path, kept)
        if is_written:
            self._seen = self._stamp()
        return is_written

    def _put(self, kept: dict[str, Any], key: str, entry: dict[str, Any]) -> None:
        places = kept.get(key)
        kept[key] = {**(places if isinstance(places, dict) else {}), self.place: entry}
