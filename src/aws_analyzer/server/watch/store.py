"""
What's watched, kept in one small JSON file so it survives a closed tab and a restarted server: watches.json in the
cache's watch/ folder, or AWS_ANALYZER_WATCHES's path (off keeps nothing on disk). It holds only kinds and names, by
the profile and region the server reads, so a server on another account shows that account's own. Written to
<name>.part then renamed, readable by this user only; nothing deletes it.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from ..._kit.history import _OFF
from ..._kit.local_files import sandbox_cache
from .model import Watch

WATCHES_ENV = "AWS_ANALYZER_WATCHES"
WATCHES_FOLDER = "watch"
WATCHES_FILE = "watches.json"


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


def _watch_of(entry: Any) -> Watch | None:
    if not isinstance(entry, dict):
        return None
    kind, name = entry.get("kind"), entry.get("name")
    return Watch(kind, name) if isinstance(kind, str) and isinstance(name, str) else None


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

    def save(self, watches: list[Watch]) -> bool:
        """
        Keeps these as what's watched here, other places' as they are. False when it couldn't be written (they're
        watched all the same, until the server stops).
        """
        if self.path is None:
            return False
        kept = _read_all(self.path)
        kept[self.place] = [{"kind": watch.kind, "name": watch.name} for watch in watches]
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
