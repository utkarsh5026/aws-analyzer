"""
What the notification centre says about files that went to S3: copied by the server (s3_copies.py) or uploaded by the
page, which alone knows when an upload is over (POST /api/notifications/upload, in routes.py).
"""

from __future__ import annotations

from collections.abc import Iterable
from os.path import commonprefix
from urllib.parse import urlencode

from .errands import Outcome


def files_words(count: int) -> str:
    """
    1 -> '1 file', 1200 -> '1,200 files'.
    """
    return "1 file" if count == 1 else f"{count:,} files"


def shared_folder(keys: Iterable[str]) -> str:
    """
    The deepest folder every key is in: 'a/b/x.csv' and 'a/c.csv' -> 'a/', '' for the bucket itself.
    """
    folders = [key[:key.rfind("/") + 1] for key in keys]
    shared = commonprefix(folders)
    return shared[:shared.rfind("/") + 1]


def folder_page(uri: str) -> str:
    """
    The address of an s3:// folder in the page's browser.
    """
    return f"#/s3/browse?{urlencode({'uri': uri})}"


def transfer_outcome(done: str, folder: str, landed: int, missing: int, why: str = "") -> Outcome:
    """
    How a transfer to `folder` ended: how many files were `done` ('copied', 'uploaded'), how many weren't, and the
    first reason given.
    """
    if not missing:
        return Outcome(False, f"{files_words(landed)} {done} to {folder}", action="Open the folder")
    title = f"{landed:,} of {files_words(landed + missing)} {done} to {folder}"
    return Outcome(True, title, why or f"{files_words(missing)} didn't get there.", action="Open the folder")
