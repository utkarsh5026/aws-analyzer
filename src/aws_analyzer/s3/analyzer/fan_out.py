"""
FanOutLister: one folder's keys listed by many threads at once. S3 pages a listing one request after another, so a
folder of 100,000 keys is 100 requests in a row; this cuts the keys into ranges (analysis/key_ranges.py) and lists
each range on its own thread, cutting a busy range again whenever a thread has nothing to do, so every thread stays
busy until the folder is listed. Pages come back on the calling thread, in no particular order. It only reads.

A thread spends most of a request waiting on the network, but reading the page it gets back holds Python's one
interpreter lock, so past some number of threads more only queue for it: the machine's processors aren't the limit,
Python is, and where depends on how far S3 is. A listing starts on FAN_OUT_START threads and, after a round of pages in
which they were nearly always all busy and new ranges mostly held keys, tries twice as many, up to FAN_OUT_MOST,
keeping them only if keys then come GAIN_LEAST times as fast (_Growth); a small folder, or one whose keys don't cut
well, stays where it is.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from typing import Any, Callable

from ..analysis.key_ranges import DELIMITER, KeyAlphabet, KeyRange, key_after, split_key, varies_at
from .threads import _pool_size

FAN_OUT_START = 16
FAN_OUT_MOST = 64
PAGE_KEYS = 1000
WAIT_SECONDS = 0.25
BUSY_SHARE_LEAST = 0.75
EMPTY_SHARE_MOST = 0.5
GAIN_LEAST = 1.25
ROUND_PAGES = 2
SAMPLE_EVERY = 25


@dataclass
class ListedPage:
    """
    What one request listed of its range: S3's files ('Contents') and, with the delimiter, its folders
    ('CommonPrefixes'), trimmed to the range, as ListObjectsV2 returns them.
    """

    contents: list[dict[str, Any]]
    prefixes: list[str]

    @property
    def count(self) -> int:
        return len(self.contents) + len(self.prefixes)

    def sample(self) -> list[str]:
        """
        Every SAMPLE_EVERY-th key or folder of the page, and its last: enough to learn the characters its keys use.
        """
        keys = [item["Key"] for item in self.contents] + self.prefixes
        return [*keys[::SAMPLE_EVERY], *keys[-1:]]


@dataclass
class ListingPlan:
    """
    What to list: `prefix` in `bucket`, its first level with delimited=True (files and folders, as the '/' delimiter
    gives them), else every key below it; `ranges` where in it (all of it by default, or what an earlier run left in
    FanOut.remaining); at most `most` keys and folders (None: all of them).
    """

    bucket: str
    prefix: str = ""
    delimited: bool = False
    ranges: list[KeyRange] | None = None
    most: int | None = None


@dataclass
class FanOut:
    """
    How a fan-out listing went: keys and folders listed, requests made, whether it listed everything (`complete`),
    and when it stopped early (a limit, or Stop), the ranges still to list, which a later run carries on from.
    """

    listed: int = 0
    requests: int = 0
    complete: bool = True
    remaining: list[KeyRange] = field(default_factory=list)
    workers: int = 0


@dataclass
class _Lane:
    """
    One range being listed: where it has got to (`reached`, after the items listed so far), its continuation token,
    how many pages it has listed and where its last page's keys varied.
    """

    range: KeyRange
    reached: str
    token: str | None = None
    pages: int = 0
    varies: int | None = None
    is_cut: bool = False

    def rest(self) -> KeyRange:
        return KeyRange(self.reached, self.range.end)


@dataclass
class _Growth:
    """
    How many threads a listing uses now (`workers`), up to `most`, and what the round of pages since it last changed
    says about using more: a round is ROUND_PAGES pages for each thread, `started` when it began (time.monotonic()).
    A doubling is tried, the round after it left to warm up (`is_warming`: the new threads' first pages are still on
    their way), and kept only if the round after that lists keys GAIN_LEAST times as fast (`tried_from`, the rate
    before it: keys, not pages, since more threads cut more ranges and a cut's pages are often short); else the
    threads go back and stay (`is_settled`).
    """

    workers: int
    most: int
    started: float
    pages: int = 0
    items: int = 0
    waits: int = 0
    busy_waits: int = 0
    new_ranges: int = 0
    empty_new_ranges: int = 0
    rounds: int = 0
    tried_from: float | None = None
    is_warming: bool = False
    is_settled: bool = False

    def waiting(self, busy: int) -> None:
        """
        The listing waits for pages with `busy` threads out.
        """
        self.waits += 1
        self.busy_waits += busy >= self.workers

    def record(self, page: ListedPage, lane: _Lane) -> None:
        """
        One page back: whether it was a cut range's first, and whether that held any keys.
        """
        self.pages += 1
        self.items += page.count
        if lane.is_cut and lane.pages == 1:
            self.new_ranges += 1
            self.empty_new_ranges += not page.count

    def _looks_worth_more(self) -> bool:
        """
        Whether the round says more threads might list more: it isn't the first (whose ranges were cut before any
        key was seen), the threads were nearly always all busy, and new ranges mostly held keys.
        """
        return (
            self.rounds > 1
            and not self.is_settled
            and self.workers < self.most
            and self.busy_waits >= BUSY_SHARE_LEAST * self.waits
            and self.empty_new_ranges <= EMPTY_SHARE_MOST * self.new_ranges
        )

    def grow(self, now: float) -> bool:
        """
        At the end of a round: judges the doubling tried in it, or tries one when the round looks worth more threads,
        and starts a new round. Busy threads may be waiting on S3 or on Python reading pages (one thread at a time),
        so only the rate tells them apart. Whether it grew.
        """
        if self.pages < ROUND_PAGES * self.workers:
            return False
        self.rounds += 1
        rate = self.items / max(now - self.started, 1e-6)
        has_grown = False
        if self.is_warming:
            self.is_warming = False
        elif self.tried_from is not None:
            if rate < GAIN_LEAST * self.tried_from:
                self.workers //= 2
                self.is_settled = True
            self.tried_from = None
        elif self._looks_worth_more():
            self.tried_from = rate
            self.is_warming = True
            self.workers = min(self.workers * 2, self.most)
            has_grown = True
        self.started = now
        self.pages = self.items = self.waits = self.busy_waits = self.new_ranges = self.empty_new_ranges = 0
        return has_grown


class FanOutLister:
    """
    Lists everything in a folder with `workers` threads at once at first (FAN_OUT_START), growing to `most_workers`
    (FAN_OUT_MOST) while more threads list more, never past the client's connection pool. `client` is an S3 client;
    `most_workers=workers` keeps the count fixed.
    """

    def __init__(self, client: Any, workers: int = FAN_OUT_START, *, most_workers: int = FAN_OUT_MOST):
        self.client = client
        self.most_workers = max(1, min(most_workers, _pool_size(client)))
        self.workers = max(1, min(workers, self.most_workers))

    def run(
        self,
        plan: ListingPlan,
        *,
        stop: threading.Event | None = None,
        on_page: Callable[[ListedPage], bool | None] | None = None,
    ) -> FanOut:
        """
        Lists what `plan` says, stopping once its `most` keys and folders are listed, `stop` is set or on_page
        returns True (it has what it wanted). on_page(page) is called on this thread for each page, in the order pages
        come back. A ClientError stops it and is raised.
        """
        bucket, prefix, delimited, most = plan.bucket, plan.prefix, plan.delimited, plan.most
        stop = stop or threading.Event()
        lanes = deque(_Lane(each, each.start_after or prefix) for each in plan.ranges or [KeyRange(prefix)])
        busy: dict[Future, _Lane] = {}
        result = FanOut()
        growth = _Growth(self.workers, self.most_workers, time.monotonic())
        alphabet = KeyAlphabet(len(prefix))
        has_enough = False
        pool = ThreadPoolExecutor(max_workers=self.most_workers, thread_name_prefix="s3-fan-out")
        try:
            while lanes or busy:
                if has_enough or stop.is_set() or (most is not None and result.listed >= most):
                    break
                self._spread(lanes, busy, workers=growth.workers, alphabet=alphabet, is_blind=not result.requests)
                while lanes and len(busy) < growth.workers:
                    lane = lanes.popleft()
                    busy[pool.submit(self._request, bucket, prefix, lane, delimited)] = lane
                growth.waiting(len(busy))
                done, _ = wait(busy, timeout=WAIT_SECONDS, return_when=FIRST_COMPLETED)
                for future in done:
                    lane = busy.pop(future)
                    page = self._take(lane, future.result(), delimited, result)
                    for key in page.sample():
                        alphabet.add(key)
                    growth.record(page, lane)
                    if lane.token is not None:
                        lanes.append(lane)
                    if on_page is not None and page.count:
                        has_enough = bool(on_page(page)) or has_enough
                growth.grow(time.monotonic())
                result.workers = max(result.workers, growth.workers)
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        result.remaining = [lane.rest() for lane in [*lanes, *busy.values()]]
        result.complete = not result.remaining
        return result

    def _request(self, bucket: str, prefix: str, lane: _Lane, delimited: bool) -> dict[str, Any]:
        """
        One page of a lane, on a worker thread: from its token, or the first one after where its range starts.
        """
        request: dict[str, Any] = {"Bucket": bucket, "Prefix": prefix, "MaxKeys": PAGE_KEYS}
        if delimited:
            request["Delimiter"] = DELIMITER
        if lane.token:
            request["ContinuationToken"] = lane.token
        elif lane.reached > prefix:
            request["StartAfter"] = lane.reached
        return self.client.list_objects_v2(**request)

    @staticmethod
    def _take(lane: _Lane, answer: dict[str, Any], delimited: bool, result: FanOut) -> ListedPage:
        """
        A page a lane's request returned, trimmed to its range (the range may have been cut while it was asked
        for), and the lane moved on: its token while S3 has more inside the range, else none (it's done).
        """
        contents = [item for item in answer.get("Contents", []) if lane.range.holds(item["Key"])]
        prefixes = [item["Prefix"] for item in answer.get("CommonPrefixes", []) if lane.range.holds(item["Prefix"])]
        items = sorted([item["Key"] for item in contents] + prefixes)
        result.requests += 1
        result.listed += len(items)
        lane.pages += 1
        is_cut_short = len(items) < len(answer.get("Contents", [])) + len(answer.get("CommonPrefixes", []))
        lane.token = answer.get("NextContinuationToken") if answer.get("IsTruncated") and not is_cut_short else None
        if items:
            lane.reached = max(lane.reached, key_after(items[-1], delimited))
            lane.varies = varies_at(items[0], items[-1])
        return ListedPage(contents, prefixes)

    @staticmethod
    def _spread(
        lanes: deque[_Lane],
        busy: dict[Future, _Lane],
        *,
        workers: int,
        alphabet: KeyAlphabet,
        is_blind: bool,
    ) -> None:
        """
        While threads would sit idle, cut the range of the busiest lane (the one with the most pages, so the most
        keys to come) in two and queue the upper half. Only a lane that has listed a page with more after it is cut,
        since it's known to hold more; before the first page is back (`is_blind`), any range is, so each thread
        starts at once. Cuts are made of the characters the keys listed so far use below the folder (`alphabet`).
        """
        while len(lanes) + len(busy) < workers:
            going = [*lanes, *busy.values()]
            candidates = sorted((lane for lane in going if lane.pages or is_blind), key=lambda lane: -lane.pages)
            cut_lane = None
            for lane in candidates:
                known = alphabet if lane.varies is not None else None
                cut = split_key(lane.reached, lane.range.end, floor=alphabet.floor, varies=lane.varies, alphabet=known)
                if cut is not None:
                    cut_lane = (lane, cut)
                    break
            if cut_lane is None:
                return
            lane, cut = cut_lane
            upper = KeyRange(cut, lane.range.end)
            lane.range = KeyRange(lane.range.start_after, cut)
            lanes.append(_Lane(upper, cut, is_cut=True))

