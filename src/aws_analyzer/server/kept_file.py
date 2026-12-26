"""
A small JSON file the server keeps something in between runs (the watches, the notifications), by the place it reads (a
profile and region). Written to <name>.part then renamed, readable by this user only; nothing deletes it.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any


def read_kept(path: Path | None) -> dict[str, Any]:
    """
    What the file holds; {} without a file, or when it can't be read.
    """
    if path is None:
        return {}
    try:
        kept = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return kept if isinstance(kept, dict) else {}


def stamp_of(path: Path | None) -> tuple[int, int, int] | None:
    """
    What tells one writing of a file from the next, None when it isn't there.
    """
    try:
        there = os.stat(path) if path else None
    except OSError:
        return None
    return (there.st_mtime_ns, there.st_ino, there.st_size) if there else None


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


def write_kept(path: Path | None, changed: dict[str, Any]) -> bool:
    """
    Puts these keys in the file and leaves its others as they are. False when there's no file to keep them in, or it
    couldn't be written.
    """
    return path is not None and write_private(path, {**read_kept(path), **changed})
