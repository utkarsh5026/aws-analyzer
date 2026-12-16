"""
FanOutLister: one folder's keys listed by many threads at once. S3 pages a listing one request after another, so a
folder of 100,000 keys is 100 requests in a row; this cuts the keys into ranges (analysis/key_ranges.py) and lists
each range on its own thread, cutting a busy range again whenever a thread has nothing to do, so every thread stays
busy until the folder is listed. Pages come back on the calling thread, in no particular order. It only reads.

A thread spends most of a request waiting on the network, and the listing client reads the page it gets back in a
worker process (page_processes.py), since reading it here would hold Python's one interpreter lock and the threads
would queue for it. Past FAN_OUT_WORKERS threads more listed no faster: doubling them to 32 or 64 only made more
requests, from S3 50 ms away or 500 ms away.
"""

from __future__ import annotations

import threading
from collections import deque
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from typing import Any, Callable

from ..analysis.key_ranges import DELIMITER, KeyAlphabet, KeyRange, key_after, split_key, varies_at
from .threads import _pool_size

FAN_OUT_WORKERS = 16
PAGE_KEYS = 1000
WAIT_SECONDS = 0.25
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

    def rest(self) -> KeyRange:
        return KeyRange(self.reached, self.range.end)


class FanOutLister:
    """
    Lists everything in a folder with `workers` threads at once (FAN_OUT_WORKERS), never more than the client's
    connection pool. `client` is an S3 client.
    """

    def __init__(self, client: Any, workers: int = FAN_OUT_WORKERS):
        self.client = client
        self.workers = max(1, min(workers, _pool_size(client)))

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
        alphabet = KeyAlphabet(len(prefix))
        has_enough = False
        pool = ThreadPoolExecutor(max_workers=self.workers, thread_name_prefix="s3-fan-out")
        try:
            while lanes or busy:
                if has_enough or stop.is_set() or (most is not None and result.listed >= most):
                    break
                self._spread(lanes, busy, workers=self.workers, alphabet=alphabet, is_blind=not result.requests)
                while lanes and len(busy) < self.workers:
                    lane = lanes.popleft()
                    busy[pool.submit(self._request, bucket, prefix, lane, delimited)] = lane
                done, _ = wait(busy, timeout=WAIT_SECONDS, return_when=FIRST_COMPLETED)
                for future in done:
                    lane = busy.pop(future)
                    page = self._take(lane, future.result(), delimited, result)
                    for key in page.sample():
                        alphabet.add(key)
                    if lane.token is not None:
                        lanes.append(lane)
                    if on_page is not None and page.count:
                        has_enough = bool(on_page(page)) or has_enough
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
            lanes.append(_Lane(upper, cut))

