"""
How a DynamoDB table is watched: the read and write units it uses and the requests turned away for want of capacity
(throttled), its indexes' included, a minute at a time from CloudWatch, and its own state between those minutes
(DescribeTable, free), so "tell me when its index is built" shows within half a minute. None of its items are read.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

from botocore.exceptions import ClientError

from ..._kit.errors import _error_code
from ..._kit.fmt import _plural
from ...dynamodb import TableInfo
from .kinds import NotFound, WatchKind
from .model import BAD, CHART_MINUTES, MINUTE, OK, QUIET, WARN, Began, Chart, Found, Link, Metric, Reading, Seen
from .waits import Begun, Checked, WaitKind

RECENT_MINUTES = 10
THROTTLING_MINUTES = 3
NEAR_CAPACITY = 0.9
USE_MINUTES = 5
FEWEST_USED = 3
SECONDS = 60
READY = "ACTIVE"
READS = "throttled_reads"
WRITES = "throttled_writes"
UNUSABLE = {"INACCESSIBLE_ENCRYPTION_CREDENTIALS": "DynamoDB can't use its encryption key, so every request fails",
            "ARCHIVING": "It's being archived", "ARCHIVED": "It's archived: its encryption key couldn't be used",
            "DELETING": "It's being deleted"}
CHANGING = {"CREATING": "being created", "UPDATING": "being changed"}


def table_page(name: str) -> str:
    """
    The address of a table's page.
    """
    return f"#/dynamodb/@table/{quote(name, safe='')}"


def _read_table(core: Any, name: str) -> TableInfo:
    try:
        return core.table(name, refresh=True)
    except ClientError as exc:
        if _error_code(exc) == "ResourceNotFoundException":
            raise NotFound(f"There's no table {name} in {core.region}.") from exc
        raise


def _find(core: Any, name: str) -> Found:
    info = _read_table(core, name)
    return Found(info.name, core.region or "", info)


def _global_indexes(info: TableInfo) -> list[Any]:
    """
    Its global indexes, which have a capacity of their own; a local one uses the table's.
    """
    return [index for index in info.indexes if index.kind == "global"]


def _metrics(found: Found) -> list[Metric]:
    whose = {"TableName": found.name}
    metrics = [Metric("read", "AWS/DynamoDB", "ConsumedReadCapacityUnits", whose, label="Read units"),
               Metric("written", "AWS/DynamoDB", "ConsumedWriteCapacityUnits", whose, label="Write units"),
               Metric(READS, "AWS/DynamoDB", "ReadThrottleEvents", whose, label="Throttled reads", is_trouble=True),
               Metric(WRITES, "AWS/DynamoDB", "WriteThrottleEvents", whose, label="Throttled writes",
                      is_trouble=True)]
    for index in _global_indexes(found.thing):
        its = {**whose, "GlobalSecondaryIndexName": index.name}
        metrics += [Metric(f"{READS}:{index.name}", "AWS/DynamoDB", "ReadThrottleEvents", its,
                           label=f"Throttled reads on {index.name}", is_trouble=True),
                    Metric(f"{WRITES}:{index.name}", "AWS/DynamoDB", "WriteThrottleEvents", its,
                           label=f"Throttled writes on {index.name}", is_trouble=True)]
    return metrics


def _info(seen: Seen) -> TableInfo:
    """
    The table as the last look saw it.
    """
    return seen.looks[-1][1] if seen.looks else seen.found.thing


def _throttled_by_minute(seen: Seen) -> list[float]:
    """
    Every throttled request a minute, the table's and its indexes'.
    """
    lines = [seen.values(key) for key in seen.series if key.startswith((READS, WRITES))]
    return [sum(minute) for minute in zip(*lines)] or [0.0] * CHART_MINUTES


def _began(seen: Seen, throttled: list[float]) -> Began | None:
    """
    When this spell of throttling began: its first minute, no gap in it as long as RECENT_MINUTES.
    """
    if seen.series_from is None:
        return None
    first = last = max(place for place, count in enumerate(throttled) if count)
    for place in range(last, -1, -1):
        if throttled[place]:
            first = place
        elif first - place >= RECENT_MINUTES:
            break
    return Began(seen.series_from + first * MINUTE, is_older=first == 0)


@dataclass(frozen=True)
class _Squeezed:
    """
    Where most of the recent throttling happened: reads or writes, on the table itself or on an index ('').
    """

    is_write: bool
    index: str

    def words(self, info: TableInfo) -> str:
        """
        'Most were writes on its index by-status, set to 50 units a second', or what on-demand throttling means.
        """
        holder = info.index(self.index) if self.index else info
        what = "writes" if self.is_write else "reads"
        where = f" on its index {self.index}" if self.index else ""
        capacity = holder.write_capacity if self.is_write else holder.read_capacity
        if info.on_demand or not capacity:
            return f"Most were {what}{where}. It's on demand, so likely one busy key or a sudden jump in traffic"
        return f"Most were {what}{where}, set to {_plural(capacity, 'unit')} a second"


def _squeezed(seen: Seen, info: TableInfo) -> _Squeezed:
    names = {index.name for index in _global_indexes(info)}
    keys = [key for key in seen.series if key.startswith((READS, WRITES)) and
            (":" not in key or key.partition(":")[2] in names)]
    worst = max(keys or [WRITES], key=lambda key: seen.total(key, RECENT_MINUTES))
    kind, _, index = worst.partition(":")
    return _Squeezed(kind == WRITES, index)


def _judge_throttled(seen: Seen, throttled: list[float], links: list[Link]) -> Reading | None:
    """
    Requests turned away in the last minutes: failing when it goes on for THROTTLING_MINUTES of them, a warning for a
    short burst, which the AWS SDK's own retries get over.
    """
    recent = throttled[-RECENT_MINUTES:]
    if not sum(recent):
        return None
    chart = Chart("bars", list(throttled), "throttled requests a minute", throttled)
    count = _plural(round(sum(recent)), "request")
    more = _squeezed(seen, _info(seen)).words(_info(seen))
    if sum(1 for minute in recent if minute) < THROTTLING_MINUTES:
        return Reading(WARN, f"{count} throttled", more, chart, links)
    return Reading(BAD, f"Throttling: {count} in {RECENT_MINUTES} minutes", more, chart, links,
                   _began(seen, throttled))


def _use_a_second(seen: Seen, key: str) -> float:
    """
    The units used a second over the last USE_MINUTES whole minutes, 0 when too few of them say.
    """
    whole = [value for value in seen.series.get(key, [])[-USE_MINUTES - 1:-1] if value is not None]
    return sum(whole) / len(whole) / SECONDS if len(whole) >= FEWEST_USED else 0.0


def _judge_near_capacity(seen: Seen, info: TableInfo, chart: Chart, links: list[Link]) -> Reading | None:
    """
    A warning when a provisioned table uses nearly all it's set to, where the next request may be throttled.
    """
    if info.on_demand:
        return None
    for key, what, capacity in (("read", "read", info.read_capacity), ("written", "write", info.write_capacity)):
        used = _use_a_second(seen, key)
        if capacity and used >= NEAR_CAPACITY * capacity:
            more = f"It uses {used:,.0f} of the {capacity:,} {what} units a second it's set to"
            return Reading(WARN, "Close to its capacity", more, chart, links)
    return None


def _building(info: TableInfo) -> list[str]:
    """
    Its indexes that aren't ready yet, by name.
    """
    return [index.name for index in _global_indexes(info) if index.status not in (None, "", READY)]


def _changing_words(info: TableInfo) -> str:
    """
    'its index by-status is being built' or 'it's being changed', '' for a table that's ready.
    """
    building = _building(info)
    if building:
        verb = "index {} is" if len(building) == 1 else "indexes {} are"
        return f"Its {verb.format(' and '.join(building))} being built or changed"
    return f"It's {CHANGING[info.status]}" if info.status in CHANGING else ""


def _used_chart(seen: Seen) -> Chart:
    nothing: list[float | None] = [None] * CHART_MINUTES
    read, written = seen.series.get("read") or nothing, seen.series.get("written") or nothing
    used = [None if reads is None and writes is None else (reads or 0.0) + (writes or 0.0)
            for reads, writes in zip(read, written)]
    return Chart("line", used, "read and write units a minute")


def _calm(seen: Seen, info: TableInfo, throttled: list[float], chart: Chart) -> Reading:
    """
    A table with nothing wrong: being changed, or its hour in numbers.
    """
    read, written = seen.total("read"), seen.total("written")
    earlier = f"{_plural(round(sum(throttled)), 'request')} throttled earlier" if sum(throttled) else "none throttled"
    used = f"{read:,.0f} read and {written:,.0f} write units in the last hour, {earlier}"
    is_used = bool(read or written or sum(throttled))
    nothing = f"Nothing read or written in the last {CHART_MINUTES} minutes"
    changing = _changing_words(info)
    if changing:
        return Reading(OK, "Being changed", f"{changing}. {used if is_used else nothing}", chart)
    return Reading(OK, "Fine", used, chart) if is_used else Reading(QUIET, "Quiet", nothing, chart)


def judge(seen: Seen, name: str) -> Reading:
    """
    What a table's last minutes mean: unusable, throttling, close to its capacity, being changed, fine or quiet.
    """
    info, chart = _info(seen), _used_chart(seen)
    links = [Link("Open the table", table_page(name))]
    if info.status in UNUSABLE:
        return Reading(BAD, "Can't be used", UNUSABLE[info.status], chart, links)
    throttled = _throttled_by_minute(seen)
    trouble = _judge_throttled(seen, throttled, links) or _judge_near_capacity(seen, info, chart, links)
    return trouble or _calm(seen, info, throttled, chart)


def _begin_changing(core: Any, found: Found, _about: str) -> Begun:
    if not _changing_words(_read_table(core, found.name)):
        raise ValueError(f"{found.name} is ready already: neither it nor an index is being changed.")
    return Begun()


def check_ready(_core: Any, seen: Seen, state: dict[str, Any]) -> Checked:
    """
    Whether the table and each of its indexes are ready to use.
    """
    if not seen.looks:
        return Checked(state)
    info = _info(seen)
    if info.status in UNUSABLE:
        return Checked(state, UNUSABLE[info.status], is_done=True, is_bad=True)
    changing = _changing_words(info)
    if changing:
        return Checked(state, changing)
    return Checked(state, "The table and its indexes are ready", is_done=True)


def make_kind() -> WatchKind:
    """
    DynamoDB tables, as Watch reads them.
    """
    return WatchKind(key="table", service="dynamodb", title="DynamoDB table", find=_find, metrics=_metrics,
                     page=table_page, pages=("dynamodb/@table",), judge=judge,
                     look=lambda core, found: _read_table(core, found.name),
                     waits=(WaitKind("ready", "it and its indexes are ready", _begin_changing, check_ready),))
