"""
What's watched, kept in one small JSON file so it survives a closed tab and a restarted server: watches.json in the
cache's watch/ folder, or AWS_ANALYZER_WATCHES's path (off keeps nothing on disk). It holds kinds and names, by the
profile and region the server reads, so a server on another account shows that account's own, and what someone asked to
be told about each (waits.py), so a restarted server goes on waiting, and the saved sets (sets.py). Written to
<name>.part then renamed, readable by this user only; nothing deletes it.
"""

from __future__ import annotations

import json
import os
from datetime import datetime
from pathlib import Path
from typing import Any

from ..._kit.history import _OFF
from ..._kit.local_files import sandbox_cache
from .model import Wait, Watch
from .sets import SetShelf, WatchSet

WATCHES_ENV = "AWS_ANALYZER_WATCHES"
WATCHES_FOLDER = "watch"
WATCHES_FILE = "watches.json"
SETS_KEY = "sets"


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


class WatchStore:
    """
    The watches of one place (a profile and region) in the file.
    """

    def __init__(self, path: Path | None, place: str) -> None:
        self.path = path
        self.place = place

    def load(self) -> list[Watch]:
        """
        What's watched here, in the order it was added; nothing when the file isn't there or can't be read.
        """
        if self.path is None:
            return []
        entries = _read_all(self.path).get(self.place)
        found = [_watch_of(entry) for entry in entries] if isinstance(entries, list) else []
        return [watch for watch in found if watch is not None]

    def load_sets(self) -> SetShelf:
        """
        The sets saved here; none when the file isn't there or can't be read.
        """
        shelves = _read_all(self.path).get(SETS_KEY) if self.path else None
        entry = shelves.get(self.place) if isinstance(shelves, dict) else None
        if not isinstance(entry, dict) or not isinstance(entry.get("sets"), list):
            return SetShelf()
        sets = [_set_of(each) for each in entry["sets"]]
        return SetShelf(tuple(each for each in sets if each is not None), str(entry.get("open") or ""))

    def save(self, watches: list[Watch], shelf: SetShelf | None = None) -> bool:
        """
        Keeps these as what's watched here, and as the saved sets when they're given; other places' stay as they are.
        False when it couldn't be written (they're watched all the same, until the server stops).
        """
        if self.path is None:
            return False
        kept = _read_all(self.path)
        kept[self.place] = [_watch_entry(watch) for watch in watches]
        if shelf is not None:
            shelves = kept.get(SETS_KEY)
            kept[SETS_KEY] = {**(shelves if isinstance(shelves, dict) else {}), self.place: _shelf_entry(shelf)}
        part = self.path.with_name(f"{self.path.name}.part")
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            descriptor = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(descriptor, "w", encoding="utf-8") as file:
                json.dump(kept, file, indent=2)
            os.replace(part, self.path)
        except OSError:
            return False
        return True
