"""
Several servers of one profile and region, one watcher: files beside watches.json that only say who's reading. The
server that holds the place's `.watching` lock reads AWS and writes the wall it has after every round; the others show
that wall instead of reading (and paying for) the same things again. The system lets go of a lock when its process
ends, however it ends, so another server takes over by itself. Without file locks (Windows, or a disk that has none)
every server reads for itself.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from ... import __version__

try:
    import fcntl
except ImportError:
    fcntl = None

LOCK_WAIT_SECONDS = 2.0
LOCK_RETRY_SECONDS = 0.02
STALE_AFTER = timedelta(minutes=3)
FROM_THE_READER = ("story", "clock", "read_at", "problem", "cost")


class Lock:
    """
    A file locked by this server until release(). `descriptor` is None where there are no locks to take.
    """

    def __init__(self, descriptor: int | None = None) -> None:
        self.descriptor = descriptor

    def release(self) -> None:
        """
        Lets go of it; a second time does nothing.
        """
        if self.descriptor is not None:
            os.close(self.descriptor)
            self.descriptor = None


def try_lock(path: Path | None) -> Lock | None:
    """
    The lock on a file, made when it isn't there, or None while another holds it.
    """
    if path is None or fcntl is None:
        return Lock()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        descriptor = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
    except OSError:
        return Lock()
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(descriptor)
        return None
    except OSError:
        os.close(descriptor)
        return Lock()
    return Lock(descriptor)


@contextmanager
def locked(path: Path | None) -> Iterator[None]:
    """
    Holds a file's lock, waiting LOCK_WAIT_SECONDS for it at most: a server that was suspended while it held it must
    not stop the others.
    """
    gives_up = time.monotonic() + LOCK_WAIT_SECONDS
    lock = try_lock(path)
    while lock is None and time.monotonic() < gives_up:
        time.sleep(LOCK_RETRY_SECONDS)
        lock = try_lock(path)
    try:
        yield
    finally:
        if lock is not None:
            lock.release()


def write_private(path: Path, value: Any) -> bool:
    """
    Writes a value as JSON to <name>.part, readable by this user only, then renames it. False when it couldn't.
    """
    part = path.with_name(f"{path.name}.part")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        descriptor = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            json.dump(value, file, indent=2)
        os.replace(part, path)
    except OSError:
        return False
    return True


def with_tiles_of(own: dict[str, Any], theirs: dict[str, Any]) -> dict[str, Any]:
    """
    This server's wall with what the reading one knows: its tile for each thing on the wall now (a thing it hasn't
    read yet stays 'Reading…'), what's waited for as the file has it. Pure.
    """
    read = {tile["id"]: tile for tile in theirs["tiles"]}
    tiles = [{**read.get(tile["id"], tile), "waits": tile["waits"]} for tile in own["tiles"]]
    return {**own, **{key: theirs[key] for key in FROM_THE_READER}, "tiles": tiles}


class SharedWall:
    """
    The wall of one place (a profile and region) as the server that reads it left it, in a file beside `watches`
    (None: nothing is shared, and this server always reads).
    """

    def __init__(self, watches: Path | None, place: str) -> None:
        name = hashlib.sha256(place.encode()).hexdigest()[:12]
        self.path = watches.with_name(f"{watches.name}.{name}.wall") if watches else None
        self.lock_path = watches.with_name(f"{watches.name}.{name}.watching") if watches else None

    def take(self) -> Lock | None:
        """
        This server's turn to read, until it's released; None while another server has it.
        """
        return try_lock(self.lock_path)

    def write(self, wall: dict[str, Any], now: datetime) -> None:
        """
        Leaves the wall for the other servers.
        """
        if self.path is not None:
            write_private(self.path, {"version": __version__, "written": now.isoformat(), "wall": wall})

    def shown(self, own: dict[str, Any], now: datetime) -> dict[str, Any]:
        """
        This server's wall as the reading server knows it. One of another version may write its wall another way, so
        it's only said that it's there.
        """
        try:
            left = json.loads(self.path.read_text(encoding="utf-8")) if self.path else {}
            if left["version"] != __version__:
                return {**own, "problem": f"Another aws-analyzer ({left['version']}) watches these, and this one is "
                                          f"{__version__}: stop the other, and this one takes over"}
            wall = with_tiles_of(own, left["wall"])
            is_stale = now - datetime.fromisoformat(left["written"]) > STALE_AFTER
        except (OSError, ValueError, KeyError, TypeError):
            return own
        if is_stale:
            wall["problem"] = ("The aws-analyzer server that watches these has stopped answering: stop it, and this "
                               "one takes over")
        return wall
