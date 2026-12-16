"""
Pages of a listing read in other processes, so a fan-out listing isn't held to one processor.

Reading a page of 1,000 keys takes botocore about 14 ms of the processor, and Python runs one thread's reading at a
time, so the threads of a fan-out listing (fan_out.py) queue for it however many processors the machine has. Here the
threads still send the requests and wait on S3, but a page's XML goes to a small pool of worker processes, each with
its own interpreter, and comes back read: the same dict botocore would give, its keys decoded, its dates read by
fast_timestamp. Handing a page over and back costs the listing's own process well under a millisecond.

The pool is one per process, started the first time a big page comes in, with forkserver where the system has it (a
fork of a process running threads can deadlock) and spawn elsewhere. A page under SMALL_PAGE_BYTES is read in place,
and if the pool can't start or breaks, every page is: the listing goes on, only slower. AWS_ANALYZER_LISTING_PROCESSES
sets how many processes ('off' or 0 for none); by default it's one fewer than the processors, at most MOST_PROCESSES.
"""

from __future__ import annotations

import atexit
import multiprocessing
import os
import threading
from concurrent.futures import Executor, ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from typing import Any

import botocore.session
from botocore.handlers import decode_list_object_v2
from botocore.parsers import ResponseParserFactory

from .fast_listing import fast_timestamp, with_fast_timestamps

PROCESSES_ENV = "AWS_ANALYZER_LISTING_PROCESSES"
MOST_PROCESSES = 8
SMALL_PAGE_BYTES = 64 * 1024
LISTING_OUTPUT = "ListObjectsV2Output"
OFF_WORDS = {"off", "no", "false", "0", ""}
_POOL_FAILURES = (BrokenProcessPool, OSError, RuntimeError, EOFError)

_parser: Any = None
_output_shape: Any = None


def listing_processes(setting: str | None = None, cpus: int | None = None) -> int:
    """
    How many processes read pages: the setting (AWS_ANALYZER_LISTING_PROCESSES by default) when it's a number, none
    when it's 'off', else one fewer than the processors (`cpus`, the machine's by default), at most MOST_PROCESSES.
    """
    text = os.environ.get(PROCESSES_ENV) if setting is None else setting
    if text is not None:
        cleaned = text.strip().lower()
        if cleaned in OFF_WORDS:
            return 0
        if cleaned.isdigit():
            return int(cleaned)
    available = cpus if cpus is not None else os.cpu_count() or 1
    return max(0, min(available - 1, MOST_PROCESSES))


def _page_reader() -> tuple[Any, Any]:
    """
    This process's reader of ListObjectsV2 pages and the shape it reads them into, made once.
    """
    global _parser, _output_shape
    if _parser is None:
        factory = ResponseParserFactory()
        factory.set_parser_defaults(timestamp_parser=fast_timestamp)
        model = botocore.session.get_session().get_service_model("s3")
        _output_shape = model.operation_model("ListObjectsV2").output_shape
        _parser = factory.create_parser("rest-xml")
    return _parser, _output_shape


def read_listing_page(body: bytes, headers: dict[str, str] | None = None) -> dict[str, Any]:
    """
    A ListObjectsV2 answer's XML -> the dict botocore's client returns, its keys decoded from the URL encoding
    botocore asks S3 for. EncodingType is taken out once they are, so the client's own decoding leaves them be.
    """
    parser, shape = _page_reader()
    page = parser.parse({"status_code": 200, "headers": headers or {}, "body": body}, shape)
    decode_list_object_v2(page, context={"encoding_type_auto_set": True})
    page.pop("EncodingType", None)
    return page


def _warm() -> None:
    """
    Makes a new worker's page reader before the first page needs it.
    """
    _page_reader()


def _context() -> Any:
    """
    forkserver where the system has it, else spawn: never a plain fork of a process running threads.
    """
    method = "forkserver" if "forkserver" in multiprocessing.get_all_start_methods() else "spawn"
    return multiprocessing.get_context(method)


class PagePool:
    """
    The worker processes that read pages, started on first use. read() reads a page in one of them, or in place
    when the page is small, there are no processes, or the pool broke.
    """

    def __init__(self, processes: int):
        self.processes = processes
        self._pool: Executor | None = None
        self._broken = processes < 1
        self._lock = threading.Lock()

    @property
    def is_working(self) -> bool:
        return not self._broken

    def read(self, body: bytes, headers: dict[str, str]) -> dict[str, Any]:
        """
        The page read, in a worker process when it's worth it. A pool that can't start or breaks is given up, and
        the page is read here.
        """
        if self._broken or len(body) < SMALL_PAGE_BYTES:
            return read_listing_page(body, headers)
        try:
            return self._started().submit(read_listing_page, body, headers).result()
        except _POOL_FAILURES:
            self._give_up()
            return read_listing_page(body, headers)

    def _started(self) -> Executor:
        """
        The pool, started and warmed once (its workers each make their page reader at once).
        """
        with self._lock:
            if self._pool is None:
                self._pool = ProcessPoolExecutor(max_workers=self.processes, mp_context=_context())
                for _ in range(self.processes):
                    self._pool.submit(_warm)
            return self._pool

    def _give_up(self) -> None:
        with self._lock:
            self._broken = True
            pool, self._pool = self._pool, None
        if pool is not None:
            pool.shutdown(wait=False, cancel_futures=True)

    def close(self) -> None:
        """
        Stops the worker processes.
        """
        with self._lock:
            pool, self._pool = self._pool, None
        if pool is not None:
            pool.shutdown(wait=False, cancel_futures=True)


_shared_pool: PagePool | None = None
_shared_lock = threading.Lock()


def shared_pool() -> PagePool:
    """
    This process's one pool of page readers, as many as listing_processes() says.
    """
    global _shared_pool
    with _shared_lock:
        if _shared_pool is None:
            _shared_pool = PagePool(listing_processes())
            atexit.register(_shared_pool.close)
        return _shared_pool


class _PooledPageParser:
    """
    A response parser that hands a successful ListObjectsV2 page to the pool, and everything else (errors, other
    operations) to botocore's own parser.
    """

    def __init__(self, parser: Any, pool: PagePool):
        self._parser = parser
        self._pool = pool

    def parse(self, response: dict[str, Any], shape: Any) -> dict[str, Any]:
        is_listing_page = response["status_code"] < 300 and getattr(shape, "name", "") == LISTING_OUTPUT
        if not is_listing_page:
            return self._parser.parse(response, shape)
        return self._pool.read(response["body"], dict(response["headers"]))


class _PooledParserFactory(ResponseParserFactory):
    """
    botocore's parser factory, its parsers reading listing pages through the pool.
    """

    def __init__(self, pool: PagePool):
        super().__init__()
        self._pool = pool
        self.set_parser_defaults(timestamp_parser=fast_timestamp)

    def create_parser(self, protocol_name: str) -> Any:
        return _PooledPageParser(super().create_parser(protocol_name), self._pool)


def with_page_processes(client: Any, pool: PagePool | None = None) -> Any:
    """
    The client, reading its ListObjectsV2 pages in the pool's worker processes from now on (and its dates with
    fast_timestamp). A client botocore made differently, or no processes to read in, leaves it as it is.
    """
    pool = pool or shared_pool()
    endpoint = getattr(client, "_endpoint", None)
    if not pool.is_working or endpoint is None or not hasattr(endpoint, "_response_parser_factory"):
        return client
    endpoint._response_parser_factory = _PooledParserFactory(pool)
    return client


class _FastListing:
    """
    S3Analyzer's listing client, made once.
    """

    session: Any
    client: Any
    _config: Any
    _client_given: bool
    _listing_client: Any
    _listing_lock: threading.Lock

    def listing_client(self) -> Any:
        """
        An S3 client for listing on many threads, reading dates quickly and big pages in the shared pool's worker
        processes. The client passed to S3Analyzer(client=...) is used as it is.
        """
        if self._client_given:
            return self.client
        with self._listing_lock:
            if self._listing_client is None:
                listing = self.session.client("s3", region_name=self.client.meta.region_name, config=self._config)
                self._listing_client = with_page_processes(with_fast_timestamps(listing))
        return self._listing_client
