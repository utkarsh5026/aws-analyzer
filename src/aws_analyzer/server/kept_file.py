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


def write_kept(path: Path | None, changed: dict[str, Any]) -> bool:
    """
    Puts these keys in the file and leaves its others as they are. False when there's no file to keep them in, or it
    couldn't be written.
    """
    if path is None:
        return False
    kept = {**read_kept(path), **changed}
    part = path.with_name(f"{path.name}.part")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        descriptor = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            json.dump(kept, file, indent=2)
        os.replace(part, path)
    except OSError:
        return False
    return True
