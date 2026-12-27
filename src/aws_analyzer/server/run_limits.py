"""
How much of a function's log one read of its Logs tab goes through, and what to say when that wasn't enough: the read
stops at a number of lines (3,000 to start with), so a search over 20 days of a busy function can end days short of
what was asked. more_json() then says how far back it got, about how many lines the whole window takes and the limit
that would do, which the page asks about before it reads more. CloudWatch doesn't charge for reading lines this way; what
a bigger limit costs is time.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Iterable

from .._kit.datasets import json_value

LINE_LIMITS = (3_000, 10_000, 30_000, 100_000)
EVERY_RUN_MOST = 30_000
LINES_PER_HIT = 6
LINES_PER_RUN = 100
RUNS_SENT_MOST = 2_000
_A_DAY = timedelta(days=1)


@dataclass(frozen=True)
class LogsKept:
    """
    How long a log group keeps its lines, when the window asked for starts before that.
    """

    days: int
    asked_days: int


def asked_limit(text: str) -> int:
    """
    The lines a read may go through, from the address's lines= ('' for the usual). ValueError for one that isn't a number
    of lines, or is over the most.
    """
    if not text.strip():
        return LINE_LIMITS[0]
    try:
        limit = int(text)
    except ValueError:
        limit = 0
    if not 0 < limit <= LINE_LIMITS[-1]:
        raise ValueError(f"lines= is how many log lines to read, from 1 to {LINE_LIMITS[-1]:,}; got {text!r}.")
    return limit


def _window_share(page: Any) -> float:
    """
    How much of what was asked for a page read, from 0 to 1: of its window when the read stopped early, and of the
    places a search found when not every one was read whole.
    """
    share = 1.0
    window = page.until - page.since
    if page.truncated and page.covered_from and window:
        share = (page.until - page.covered_from) / window
    if page.windows_found > page.windows_read:
        share = min(share, page.windows_read / page.windows_found)
    return share


def _next_limit(limit: int, needs: int | None, most: int) -> int | None:
    """
    The limit to offer: the smallest that would do, else the biggest there is; None when it's in use already.
    """
    bigger = [step for step in LINE_LIMITS if limit < step <= most]
    if not bigger:
        return None
    if needs is None:
        return bigger[0]
    return next((step for step in bigger if step >= needs), bigger[-1])


def more_json(pages: Iterable[Any], *, limit: int, is_narrowed: bool) -> dict[str, Any] | None:
    """
    What a read left out because of its limit, None when it read everything: the limit, how far back it got (None when
    only some of the runs found were read), how many places a search found and read, about how many lines the
    window needs, the limit to offer, and whether that would be enough. `is_narrowed` is whether a search picks the
    runs: with none every line read is sent, so the most is lower.
    """
    pages = list(pages)
    short = [page for page in pages if _window_share(page) < 1]
    if not short:
        return None
    share = min(_window_share(page) for page in short)
    needs = math.ceil(limit / share) if share > 0 else None
    offered = _next_limit(limit, needs, LINE_LIMITS[-1] if is_narrowed else EVERY_RUN_MOST)
    reached = [page.covered_from for page in short if page.truncated and page.covered_from]
    return {"limit": limit, "since": json_value(pages[0].since),
            "covered_from": json_value(min(reached)) if reached and len(pages) == 1 else None,
            "found": sum(page.windows_found for page in pages), "read": sum(page.windows_read for page in pages),
            "needs": needs, "next": offered, "is_enough": bool(offered and needs and offered >= needs)}


def logs_kept(core: Any, page: Any, since: datetime, until: datetime) -> LogsKept | None:
    """
    How long the function's log group keeps its lines, when that's shorter than the window asked for goes back: what's
    missing was deleted, and no limit brings it back. None when it keeps enough, or can't be asked. A window of a day
    or less isn't looked up: a log group keeps at least one.
    """
    from botocore.exceptions import BotoCoreError, ClientError

    if until - since <= _A_DAY or page.errors:
        return None
    try:
        group = core.log_group(page.log_group, page.function.region)
    except (BotoCoreError, ClientError):
        return None
    if group is None or group.retention_days is None:
        return None
    asked_days = math.ceil((until - since) / _A_DAY)
    return LogsKept(group.retention_days, asked_days) if group.retention_days < asked_days else None
