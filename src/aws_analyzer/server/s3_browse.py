"""
The page's S3 browser, read straight from the s3 package's S3Navigator rather than through a View: GET /api/s3/folder
is one page of a folder (or every bucket) as JSON, GET /api/s3/open says where a pasted path or link goes, and
GET /api/s3/lookup asks S3 for the names in a folder that start with some text. Each answer is one or two S3 requests
and keeps nothing: the page holds where it is, what it has listed and the token for the next page, and does the
sorting, filtering and counting itself.
"""

from __future__ import annotations

import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any, Callable

from fastapi import Depends, FastAPI

from ..s3.explorer.navigator import (
    Entry, Folder, S3Navigator, breadcrumbs, console_url, explain_list_error, folder_uri, parse_location,
)
from .runner import ReportRunner

PAGE_SIZE = 1000

CREDENTIAL_CODES = {"InvalidAccessKeyId", "ExpiredToken", "SignatureDoesNotMatch", "NoCredentials",
                    "NoCredentialsError", "TokenRetrievalError", "UnauthorizedSSOTokenError"}
CREDENTIALS_HINT = ("AWS didn't accept the credentials aws-analyzer serve started with (they may have expired). "
                    "Refresh them, or start it again with --profile, then press ↻.")


@dataclass
class Crumb:
    """
    One step of the path above the list: 'All buckets', then the bucket, then each folder.
    """

    label: str
    uri: str


@dataclass
class BrowsedEntry:
    """
    A bucket, folder or file as the page lists it. `modified` is ISO time (a bucket's creation date); `type` is what
    the file is counted under ('csv'), `types` every type a '.csv' search word finds it by (the page picks its icon
    from `type`). A folder found by what it holds (s3_listing.py) has its files' number and size, and its newest file's
    time; any other folder has none of them.
    """

    kind: str
    name: str
    key: str
    uri: str
    size: int | None
    modified: str | None
    storage_class: str
    archived: bool
    type: str
    types: list[str]
    files: int | None = None


@dataclass
class FolderPage:
    """
    One page of a folder: its entries in S3's order, where the next page starts (`token`, when `more`), the path to
    it, its console link, and when it couldn't be listed, why (`error`) and what to do (`explanation`). `after` is the
    last key the page holds, where the rest of the folder starts (POST /api/s3/listing lists it on many threads).
    """

    uri: str
    bucket: str
    prefix: str
    deep: bool
    crumbs: list[Crumb]
    entries: list[BrowsedEntry]
    more: bool
    token: str | None
    console: str
    error: str = ""
    error_code: str = ""
    explanation: str = ""
    after: str = ""


@dataclass
class OpenedPath:
    """
    Where a pasted path goes: the folder to list, the file in it to show (when the path was a file's), and a notice
    when there's nothing by that name.
    """

    folder: str
    file: str = ""
    notice: str = ""


@dataclass
class LookedUp:
    """
    The names of a folder starting with `text`, in one request; `asked` is false when there was nothing to ask.
    """

    uri: str
    text: str
    asked: bool
    entries: list[BrowsedEntry] = field(default_factory=list)


def _iso(moment: datetime | None) -> str | None:
    return moment.isoformat() if moment else None


def browsed_entry(entry: Entry) -> BrowsedEntry:
    """
    An S3Navigator entry as the page gets it.
    """
    return BrowsedEntry(entry.kind, entry.name, entry.key, entry.uri, entry.size, _iso(entry.modified),
                        entry.storage_class, entry.archived, entry.file_type, entry.types)


def normal_uri(text: str | None) -> str:
    """
    A folder's address as the page keeps it: 's3://bucket/prefix/' from a path, a bucket name or a console link,
    '' for every bucket.
    """
    bucket, prefix = parse_location(text)
    return folder_uri(bucket, prefix)


def list_explanation(code: str, bucket: str, prefix: str) -> str:
    """
    What a listing error means and what to do, in words for the page (not the notebook's).
    """
    if not code:
        return ""
    if code in CREDENTIAL_CODES:
        return CREDENTIALS_HINT
    return explain_list_error(code, bucket, prefix)


def folder_page(folder: Folder) -> FolderPage:
    """
    A listed Folder as the page gets it.
    """
    bucket, prefix = parse_location(folder.uri)
    crumbs = [Crumb(label, uri) for label, uri in breadcrumbs(folder.uri)]
    entries = [browsed_entry(entry) for entry in folder.entries]
    return FolderPage(folder.uri, bucket, prefix, folder.deep, crumbs, entries, folder.more, folder.token,
                      console_url(folder.uri), folder.error, folder.error_code,
                      list_explanation(folder.error_code, bucket, prefix),
                      max((entry.key for entry in folder.entries), default="") if bucket else "")


class S3Browser:
    """
    The server's one S3Navigator, made on the runner's S3 analyzer the first time the page browses, so the
    browser and the S3 commands share their clients. Every read is stateless, so pages can be asked for side by side.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner
        self._navigator: S3Navigator | None = None
        self._making = threading.Lock()

    def navigator(self) -> S3Navigator:
        with self._making:
            if self._navigator is None:
                self._navigator = S3Navigator(self.runner.core("s3"), page_size=PAGE_SIZE)
            return self._navigator

    def folder(self, uri: str = "", token: str | None = None, *, deep: bool = False) -> FolderPage:
        """
        One page of the folder `uri` from `token` on (every bucket for ''); deep=True: everything below it.
        """
        return folder_page(self.navigator().page(normal_uri(uri), token or None, deep=deep))

    def open(self, path: str) -> OpenedPath:
        """
        Where a pasted path, bucket name, console link or object URL goes.
        """
        folder, file, notice = self.navigator().resolve(path)
        return OpenedPath(folder, file, notice)

    def lookup(self, uri: str, text: str) -> LookedUp:
        """
        The names in the folder `uri` that start with `text`, for a folder bigger than what the page has listed.
        """
        uri = normal_uri(uri)
        found = self.navigator().starting_with(uri, text.strip())
        entries = [browsed_entry(entry) for entry in found or []]
        return LookedUp(uri, text, found is not None, entries)


def add_s3_routes(app: FastAPI, browser: S3Browser, check_token: Callable[..., None]) -> None:
    """
    GET /api/s3/folder?uri=s3://b/raw/&token=...&deep=true, GET /api/s3/open?path=... and
    GET /api/s3/lookup?uri=...&text=part-0: the browser's reads (see the module's docstring). Listing errors come in
    the answer's `error`, so a folder that can't be read is a note on the page, not a failed request.
    """

    @app.get("/api/s3/folder", dependencies=[Depends(check_token)])
    def folder(uri: str = "", token: str = "", deep: bool = False) -> dict[str, Any]:
        return asdict(browser.folder(uri, token, deep=deep))

    @app.get("/api/s3/open", dependencies=[Depends(check_token)])
    def opened(path: str = "") -> dict[str, Any]:
        return asdict(browser.open(path))

    @app.get("/api/s3/lookup", dependencies=[Depends(check_token)])
    def lookup(uri: str, text: str) -> dict[str, Any]:
        return asdict(browser.lookup(uri, text))
