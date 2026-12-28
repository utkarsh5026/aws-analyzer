"""
The S3 browser's big reads, on many threads at once (the s3 package's FanOutLister), each a job the page follows
(jobs.py, kept out of the jobs list) and stops when it moves on:

- POST /api/s3/listing: the rest of a folder after its first page (`after`, FolderPage.after), every range of it
  listed side by side, its entries sent as they come ('entries' events), then 'listed': whether it's all there and,
  when it stopped at `most`, the ranges left, which "List more" sends back to carry on.
- POST /api/s3/search: names below a folder (or in the whole bucket) that match the search box's text, in the same
  language as the page's own filter (s3/analysis/name_query.py: words, '.csv', 'part-0*', /regex/, >100MB, newer:7d,
  class:glacier, -word): every key below it listed side by side, only the
  matches sent ('found'), how many keys it has read so far ('scanning'), then 'searched': how many keys it read and whether it stopped short. It stops after
  SEARCH_FOUND_MOST matches or SEARCH_SCAN_MOST keys, and says so. A search for folders by what they hold
  (`has:newer:4h`, `is:folder >10GB`; s3/analysis/folder_contents.py) reads every file first, then sends the folders,
  each with its files' number, size and newest time; with `one_level`, only the folders right below `uri`, each
  counted whole.
"""

from __future__ import annotations

import logging
import time
import traceback
from dataclasses import asdict, dataclass, replace
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel, Field

from .._kit.errors import _error_code
from ..s3.analysis.folder_contents import FolderTally
from ..s3.analysis.key_ranges import KeyRange, key_after
from ..s3.analyzer.fan_out import FanOut, FanOutLister, ListedPage, ListingPlan
from ..s3.analysis.name_query import NameQuery, parse_name_query
from ..s3.explorer.navigator import Entry, Folder, parse_location
from .jobs import DONE, FAILED, STOPPED, Job
from .s3_browse import BrowsedEntry, S3Browser, browsed_entry, list_explanation, normal_uri

log = logging.getLogger("aws_analyzer.server")

LIST_MOST = 50_000
SEARCH_SCAN_MOST = 1_000_000
SEARCH_FOUND_MOST = 5_000
SEND_EVERY = 0.3
SEND_MOST = 2_000
SERVICE = "s3"


class ListingAsked(BaseModel):
    """
    The rest of a folder to list: where its first page ended (`after`), or the ranges an earlier listing left
    (`ranges`, [start_after, end] pairs, end null for open-ended), at most `most` more entries.
    """

    uri: str
    deep: bool = False
    after: str = ""
    ranges: list[tuple[str, str | None]] | None = None
    most: int = Field(default=LIST_MOST, ge=1, le=10 * LIST_MOST)


class SearchAsked(BaseModel):
    """
    What to look for (the search box's text) and below which folder ('s3://bucket/' for the whole bucket). A search for
    folders by what they hold can look at the folders right below it only (`one_level`).
    """

    uri: str
    text: str
    one_level: bool = False


class CantList(ValueError):
    """
    A listing or search that can't start: no bucket, or nothing to look for.
    """


class _Sender:
    """
    Sends entries as one job event per batch (`kind`), at most every SEND_EVERY seconds or SEND_MOST entries, so a
    fast listing doesn't send thousands of small messages.
    """

    def __init__(self, job: Job, kind: str):
        self.job, self.kind = job, kind
        self.waiting: list[dict[str, Any]] = []
        self.sent_at = time.monotonic()

    def add(self, entries: list[Entry]) -> None:
        self.add_browsed([browsed_entry(entry) for entry in entries])

    def add_browsed(self, entries: list[BrowsedEntry]) -> None:
        self.waiting += [asdict(entry) for entry in entries]
        if len(self.waiting) >= SEND_MOST or time.monotonic() - self.sent_at >= SEND_EVERY:
            self.flush()

    def flush(self) -> None:
        if self.waiting:
            self.job.add(self.kind, {"entries": self.waiting})
            self.waiting = []
        self.sent_at = time.monotonic()


@dataclass
class _Tally:
    """
    How many keys a search has read, and when it last said so (at most every SEND_EVERY seconds).
    """

    scanned: int = 0
    said_at: float = 0.0

    def is_due(self) -> bool:
        now = time.monotonic()
        if now - self.said_at < SEND_EVERY:
            return False
        self.said_at = now
        return True


def ranges_json(fan_out: FanOut) -> list[list[str | None]]:
    """
    The ranges a listing left, as the page keeps them and sends back.
    """
    return [[each.start_after, each.end] for each in fan_out.remaining]


def listing_ranges(asked: ListingAsked, prefix: str) -> list[KeyRange]:
    """
    Where a listing starts: the ranges sent back, else everything after the first page's last entry.
    """
    if asked.ranges:
        return [KeyRange(start_after or prefix, end) for start_after, end in asked.ranges]
    return [KeyRange(key_after(asked.after, not asked.deep) if asked.after else prefix)]


class S3Listings:
    """
    The fan-out listings and searches the browser asks for, each a job on the runner's board, on the browser's
    navigator's analyzer's listing client.
    """

    def __init__(self, browser: S3Browser):
        self.browser = browser

    def lister(self) -> FanOutLister:
        return FanOutLister(self.browser.navigator().core.listing_client())

    def start_listing(self, asked: ListingAsked) -> Job:
        """
        Starts listing the rest of a folder; its job, at once.
        """
        uri = normal_uri(asked.uri)
        bucket, prefix = parse_location(uri)
        if not bucket:
            raise CantList("Only a bucket's folders are listed this way: open a bucket first.")
        job = Job(SERVICE, "listing", f"listing {uri}", {"uri": uri}, shown=False)
        folder, ranges = Folder(uri, deep=asked.deep), listing_ranges(asked, prefix)
        return self.browser.runner.jobs.start(job, lambda started: self._list(started, folder, ranges, asked.most))

    def start_name_search(self, asked: SearchAsked) -> Job:
        """
        Starts searching every key below a folder for names that match `text`; its job, at once.
        """
        uri = normal_uri(asked.uri)
        if not parse_location(uri)[0]:
            raise CantList("Search below a folder works inside a bucket: open a bucket first.")
        wanted = parse_name_query(asked.text)
        if not wanted:
            raise CantList("Type what to look for first.")
        job = Job(SERVICE, "find", f"search {uri} for {asked.text!r}", {"uri": uri, "text": asked.text},
                  shown=False)

        def search(started: Job) -> None:
            if wanted.is_about_folders:
                self._search_folders(started, uri, wanted, asked.one_level)
            else:
                self._search(started, uri, wanted)

        return self.browser.runner.jobs.start(job, search)

    def _list(self, job: Job, folder: Folder, ranges: list[KeyRange], most: int) -> None:
        """
        A listing's work, on a job's thread: the entries as they come, then how far it got.
        """
        bucket, prefix = parse_location(folder.uri)
        sender, known = _Sender(job, "entries"), set()

        def take(page: ListedPage) -> None:
            raw = {"Contents": page.contents, "CommonPrefixes": [{"Prefix": each} for each in page.prefixes]}
            sender.add(self.browser.navigator().entries_of(folder, raw, known))

        def finish(fan_out: FanOut) -> None:
            sender.flush()
            job.add("listed", {"complete": fan_out.complete, "remaining": ranges_json(fan_out),
                               "listed": fan_out.listed, "requests": fan_out.requests})

        plan = ListingPlan(bucket, prefix, delimited=not folder.deep, ranges=ranges, most=most)
        self._run(job, lambda: self.lister().run(plan, stop=job.stop, on_page=take), finish, bucket, prefix)

    def _search(self, job: Job, uri: str, wanted: NameQuery) -> None:
        """
        A search's work, on a job's thread: every key below `uri` listed side by side, the matches sent as they
        come (each folder on the way to a key is a name too), then how much it read.
        """
        bucket, prefix = parse_location(uri)
        folder = Folder(uri, deep=True)
        sender, found = _Sender(job, "found"), set()
        tally = _Tally()

        def take(page: ListedPage) -> bool:
            tally.scanned += page.count
            if tally.is_due():
                job.add("scanning", {"scanned": tally.scanned, "found": len(found)})
            entries = self.browser.navigator().entries_of(folder, {"Contents": page.contents}, set())
            matches = [entry for entry in entries if entry.key not in found and wanted.matches(browsed_entry(entry))]
            room = SEARCH_FOUND_MOST - len(found)
            matches = matches[:room]
            found.update(entry.key for entry in matches)
            sender.add(matches)
            return len(found) >= SEARCH_FOUND_MOST

        def finish(fan_out: FanOut) -> None:
            sender.flush()
            by = ""
            if len(found) >= SEARCH_FOUND_MOST and not fan_out.complete:
                by = "found"
            elif not fan_out.complete and not job.stop.is_set():
                by = "scanned"
            job.add("searched", {"complete": fan_out.complete, "scanned": fan_out.listed, "found": len(found),
                                 "requests": fan_out.requests, "capped": by})

        plan = ListingPlan(bucket, prefix, most=SEARCH_SCAN_MOST)
        self._run(job, lambda: self.lister().run(plan, stop=job.stop, on_page=take), finish, bucket, prefix)

    def _search_folders(self, job: Job, uri: str, wanted: NameQuery, one_level: bool) -> None:
        """
        The work of a search for folders by what they hold, on a job's thread: every file below `uri` counted towards
        its folder, then the folders that match, since a folder is only known once all of it was read.
        """
        bucket, prefix = parse_location(uri)

        def as_searched(item: dict[str, Any]) -> BrowsedEntry:
            return browsed_entry(Entry("file", bucket, item["Key"], item.get("Size", 0), item.get("LastModified"),
                                       item.get("StorageClass", "STANDARD")))

        contents = FolderTally(wanted, prefix, one_level=one_level, as_searched=as_searched)
        tally = _Tally()

        def take(page: ListedPage) -> None:
            tally.scanned += page.count
            contents.add(page.contents)
            if tally.is_due():
                job.add("scanning", {"scanned": tally.scanned, "found": 0})

        def finish(fan_out: FanOut) -> None:
            folders = [replace(browsed_entry(Entry("folder", bucket, key, held.size, held.newest)), files=held.files)
                       for key, held in sorted(contents.held().items())]
            found = [folder for folder in folders if wanted.matches(folder)]
            sender = _Sender(job, "found")
            for start in range(0, min(len(found), SEARCH_FOUND_MOST), SEND_MOST):
                sender.add_browsed(found[start:min(start + SEND_MOST, SEARCH_FOUND_MOST)])
            sender.flush()
            by = "found" if len(found) > SEARCH_FOUND_MOST else ""
            if not fan_out.complete and not job.stop.is_set():
                by = "scanned"
            job.add("searched", {"complete": fan_out.complete, "scanned": fan_out.listed,
                                 "found": min(len(found), SEARCH_FOUND_MOST), "requests": fan_out.requests,
                                 "capped": by})

        plan = ListingPlan(bucket, prefix, most=SEARCH_SCAN_MOST)
        self._run(job, lambda: self.lister().run(plan, stop=job.stop, on_page=take), finish, bucket, prefix)

    @staticmethod
    def _run(job: Job, listing: Callable[[], FanOut], finish: Callable[[FanOut], None], bucket: str,
             prefix: str) -> None:
        """
        Runs a fan-out listing for a job and ends the job: done, stopped (the page moved on), or failed with a note
        saying why in words.
        """
        state = DONE
        try:
            fan_out = listing()
            finish(fan_out)
            if job.stop.is_set():
                state = STOPPED
        except (ClientError, BotoCoreError) as exc:
            state = FAILED
            code = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
            job.add("note", {"text": list_explanation(code, bucket, prefix) or str(exc), "code": code,
                             "level": "warn"})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            state = FAILED
            log.error("S3 listing failed:\n%s", traceback.format_exc())
            job.add("note", {"text": f"The listing stopped with {type(exc).__name__}: {exc}. The details are in the "
                                     "terminal running aws-analyzer serve.", "level": "warn"})
        finally:
            job.finish(state)


def add_listing_routes(app: FastAPI, listings: S3Listings, check_token: Callable[..., None]) -> None:
    """
    POST /api/s3/listing and POST /api/s3/search (see the module's docstring): the job's summary at once, 400 when
    it can't start.
    """

    def started(start: Callable[[], Job]) -> dict[str, Any]:
        try:
            return start().summary()
        except CantList as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/s3/listing", dependencies=[Depends(check_token)])
    def listing(asked: ListingAsked) -> dict[str, Any]:
        return started(lambda: listings.start_listing(asked))

    @app.post("/api/s3/search", dependencies=[Depends(check_token)])
    def name_search(asked: SearchAsked) -> dict[str, Any]:
        return started(lambda: listings.start_name_search(asked))
