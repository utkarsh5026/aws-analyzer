"""
The reads of a DynamoDB table that go through many of its items, for its page: how many there are exactly ('count'), how
often each value of an attribute occurs ('values') and the largest items ('largest'). POST /api/dynamodb/reads starts
one as a job (jobs.py), because a big table takes a while: its events are 'progress' (how many items so far), then
'found' (a ReadFound) and 'done'. Stop ends the read where it is, and what it found by then still comes back, marked.

Each reads up to `limit` items, or every item without one, and says how many read units that used.
"""

from __future__ import annotations

import heapq
import logging
import time
import traceback
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from pydantic import BaseModel, Field

from .._kit.errors import _error_code
from ..dynamodb.analysis import count_values, request_cost
from ..dynamodb.analyzer import DynamoDBAnalyzer
from ..dynamodb.helpers import format_value, item_size, to_dynamo
from ..dynamodb.models import ReadStats
from .ddb_items import CELL_CHARS, filter_of, key_text
from .jobs import DONE, FAILED, PROGRESS_EVERY, STOPPED, Job, JobStopped
from .page_parts import page_json
from .runner import ReportRunner

log = logging.getLogger("aws_analyzer.server")
SERVICE = "dynamodb"
READ_KINDS = ("count", "values", "largest")
MOST_VALUES = 30
MOST_LARGEST = 20
EMPTY_TEXT = "(empty text)"


class ReadAsked(BaseModel):
    """
    What POST /api/dynamodb/reads takes: `where` is the Items tab's filters as JSON, and `limit` None reads every item.
    """

    kind: str
    table: str
    index: str = ""
    where: str = ""
    attribute: str = ""
    limit: int | None = Field(default=None, ge=1)


@dataclass
class FoundValue:
    """
    One value of the attribute counted, as text, how many items hold it and their total size.
    """

    text: str
    items: int
    size: int


@dataclass
class FoundItem:
    """
    One of the largest items: its key as text and as DynamoDB JSON (what opens it), and its size.
    """

    name: str
    key: str
    size: int


@dataclass
class ReadFound:
    """
    What a read found (see the module's docstring): `matched` the items counted (with a filter, those that match),
    `missing` the items without the attribute, `distinct` its different values, `is_whole` whether every item was
    read, and `cost` the read's in dollars (None on provisioned capacity).
    """

    kind: str
    scanned: int
    read_units: float
    cost: float | None
    is_whole: bool
    is_stopped: bool
    matched: int = 0
    missing: int = 0
    distinct: int = 0
    values: list[FoundValue] = field(default_factory=list)
    largest: list[FoundItem] = field(default_factory=list)


class _Follower:
    """
    Tells the job how many items were read so far, at most every PROGRESS_EVERY seconds.
    """

    def __init__(self, job: Job):
        self.job = job
        self.sent_at = 0.0

    def say(self, scanned: int) -> None:
        now = time.monotonic()
        if now - self.sent_at >= PROGRESS_EVERY:
            self.sent_at = now
            self.job.add("progress", {"count": scanned})

    def say_or_stop(self, scanned: int) -> None:
        self.say(scanned)
        if self.job.stop.is_set():
            raise JobStopped


def _until_stopped(items: Iterator[dict[str, Any]], job: Job) -> Iterator[dict[str, Any]]:
    for item in items:
        if job.stop.is_set():
            return
        yield item


def _items(core: DynamoDBAnalyzer, asked: ReadAsked, job: Job, stats: ReadStats) -> Iterator[dict[str, Any]]:
    items = core.iter_items(asked.table, where=filter_of(asked.where), index=asked.index or None, limit=asked.limit,
                            progress=_Follower(job).say, stats=stats)
    return _until_stopped(items, job)


def _count_items(core: DynamoDBAnalyzer, asked: ReadAsked, job: Job, stats: ReadStats) -> dict[str, Any]:
    try:
        core.count(asked.table, where=filter_of(asked.where), index=asked.index or None,
                   progress=_Follower(job).say_or_stop, stats=stats)
    except JobStopped:
        log.info("Counting %s was stopped after %s items", asked.table, f"{stats.scanned:,}")
    return {"matched": stats.matched}


def _count_each_value(core: DynamoDBAnalyzer, asked: ReadAsked, job: Job, stats: ReadStats) -> dict[str, Any]:
    counted = count_values(_items(core, asked, job, stats), asked.attribute)
    commonest = list(counted.counts.items())[:MOST_VALUES]
    values = [FoundValue(EMPTY_TEXT if value == "" else format_value(value, CELL_CHARS), stat.count, stat.size)
              for value, stat in commonest]
    return {"matched": counted.items, "missing": counted.missing.count, "distinct": len(counted.counts),
            "values": values}


def _find_largest(core: DynamoDBAnalyzer, asked: ReadAsked, job: Job, stats: ReadStats) -> dict[str, Any]:
    keys = core.table(asked.table).keys
    sized = ((item_size(item), at, item) for at, item in enumerate(_items(core, asked, job, stats)))
    found = []
    for size, _, item in heapq.nlargest(MOST_LARGEST, sized):
        key = {name: item[name] for name in keys}
        name = " / ".join(format_value(value, CELL_CHARS) for value in key.values())
        found.append(FoundItem(name, key_text({part: to_dynamo(value) for part, value in key.items()}), size))
    return {"matched": stats.matched, "largest": found}


_READS: dict[str, Callable[..., dict[str, Any]]] = {"count": _count_items, "values": _count_each_value, "largest": _find_largest}


def read_table(core: DynamoDBAnalyzer, asked: ReadAsked, job: Job) -> ReadFound:
    """
    One read from start to end (or to Stop), its progress told to the job.
    """
    stats = ReadStats()
    info = core.table(asked.table)
    found = _READS[asked.kind](core, asked, job, stats)
    is_stopped = job.stop.is_set()
    cost = request_cost(stats.read_units, 0.0, core.prices) if info.on_demand else None
    return ReadFound(asked.kind, stats.scanned, stats.read_units, cost, not is_stopped and not stats.truncated,
                     is_stopped, **found)


def _refused_words(exc: Exception) -> str:
    if isinstance(exc, ClientError):
        message = exc.response.get("Error", {}).get("Message", "")
        return f"AWS refused it ({_error_code(exc)}): {message}".rstrip(": ")
    if isinstance(exc, BotoCoreError):
        return f"AWS couldn't be reached ({type(exc).__name__})."
    return str(exc)


class TableReads:
    """
    The page's long reads, each a job of its own that the page follows and stops (GET /api/jobs doesn't list it).
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner

    def start(self, asked: ReadAsked) -> Job:
        """
        Starts the read and returns its job at once. ValueError first for a kind there isn't, a missing attribute or a
        filter that can't be read.
        """
        if asked.kind not in READ_KINDS:
            raise ValueError(f"kind is one of {', '.join(READ_KINDS)}; got {asked.kind!r}")
        if asked.kind == "values" and not asked.attribute:
            raise ValueError("Say which attribute's values to count.")
        filter_of(asked.where)
        job = Job(SERVICE, asked.kind, f"{asked.kind} {asked.table}", {"table": asked.table}, shown=False)
        return self.runner.jobs.start(job, lambda started: self._run(started, asked))

    def _run(self, job: Job, asked: ReadAsked) -> None:
        """
        The read's work, on a job's thread: what it found, or why it couldn't, then done.
        """
        state = DONE
        try:
            job.add("found", page_json(read_table(self.runner.core(SERVICE), asked, job)))
            if job.stop.is_set():
                state = STOPPED
        except (ClientError, BotoCoreError, ValueError) as exc:
            state = FAILED
            job.add("note", {"text": _refused_words(exc), "level": "warn"})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            state = FAILED
            log.error("Reading %s failed:\n%s", asked.table, traceback.format_exc())
            job.add("note", {"text": f"The read stopped with {type(exc).__name__}: {exc}. The details are in the "
                                     "terminal running aws-analyzer serve.", "level": "warn"})
        finally:
            job.finish(state)
