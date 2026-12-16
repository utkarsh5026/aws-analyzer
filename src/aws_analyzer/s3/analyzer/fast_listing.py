"""
The client the browser's fan-out listings use: a connection for every thread FanOutLister may grow to, and a quicker
way to read the dates in a listing.

Reading a page of 1,000 keys takes botocore about 70 ms of the processor, and Python runs one thread's reading at a
time, so however many threads wait on S3, a listing can't go faster than about 14 pages a second. Most of that time is
dateutil reading each key's LastModified; Python's own datetime.fromisoformat reads S3's dates about six times
faster, to the same moment, so a listing client reads them that way and falls back to botocore's reader for anything
else.
"""

from __future__ import annotations

import threading
from datetime import datetime
from typing import Any

from botocore.config import Config
from botocore.parsers import ResponseParserFactory
from botocore.utils import parse_timestamp

from .fan_out import FAN_OUT_MOST


def fast_timestamp(value: Any) -> datetime:
    """
    '2026-01-01T09:30:00.000Z' -> the aware datetime botocore would give, without dateutil when the text is ISO 8601.
    """
    try:
        return datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return parse_timestamp(value)


def with_fast_timestamps(client: Any) -> Any:
    """
    The client, reading the responses it gets from now on with fast_timestamp. A client botocore made differently
    (no endpoint to set it on) is left as it is.
    """
    endpoint = getattr(client, "_endpoint", None)
    if endpoint is None or not hasattr(endpoint, "_response_parser_factory"):
        return client
    factory = ResponseParserFactory()
    factory.set_parser_defaults(timestamp_parser=fast_timestamp)
    endpoint._response_parser_factory = factory
    return client


class _FastListing:
    """
    S3Analyzer's listing client, made once.
    """

    session: Any
    client: Any
    _config: Config
    _client_given: bool
    _listing_client: Any
    _listing_lock: threading.Lock

    def listing_client(self) -> Any:
        """
        An S3 client for listing on many threads: as many connections as FanOutLister's most threads, and quick
        dates. The client passed to S3Analyzer(client=...) is used as it is.
        """
        if self._client_given:
            return self.client
        with self._listing_lock:
            if self._listing_client is None:
                config = self._config.merge(Config(max_pool_connections=FAN_OUT_MOST))
                listing = self.session.client("s3", region_name=self.client.meta.region_name, config=config)
                self._listing_client = with_fast_timestamps(listing)
        return self._listing_client
