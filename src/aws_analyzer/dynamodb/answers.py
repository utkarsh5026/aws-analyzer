"""
Answers to what someone asks next once a table's page says its requests were throttled, pure: why, from what it used
against what it may use, and whether that's serious (what a throttled request turns into for whoever sent it). Only
when something was throttled: any other table is asked nothing.
"""

from __future__ import annotations

from .._kit.answers import SERIOUS, QuickAnswer
from .._kit.fmt import _plural
from .models import IndexInfo, IndexMetrics, TableInfo, TableMetrics

WHY_THROTTLED = "Why is it throttled?"
PARTITION_READS, PARTITION_WRITES = 3_000, 1_000

_NEAR_CAPACITY = 0.8


def _limit_point() -> str:
    return (f"DynamoDB keeps all items with one partition key together, and one partition serves at most "
            f"{PARTITION_READS:,} read and {PARTITION_WRITES:,} write units a second, whatever the table is allowed.")


def _hot_key(info: TableInfo, key: str, points: list[str]) -> QuickAnswer:
    """
    The likely answer when the table as a whole had room: one key takes most of the traffic.
    """
    return QuickAnswer(WHY_THROTTLED, "Probably one partition key takes most of the traffic.",
                       [*points, _limit_point(),
                        f"value_counts('{info.name}', '{key}') shows whether a few keys hold most of the items."], "bad")


def _index_answer(info: TableInfo, index: IndexInfo, usage: IndexMetrics) -> QuickAnswer:
    """
    Why a global index was throttled: it has a throughput of its own, and slows the table's writes when it's short.
    """
    points = [f"{_plural(usage.throttles, 'request')} hit the limit of the index {index.name}, which has a throughput of "
              "its own, apart from the table's."]
    if usage.write_throttles:
        points.append("Every write to the table is written to its index too. When the index can't keep up, DynamoDB "
                      "rejects the write to the table.")
    if info.on_demand:
        return _hot_key(info, index.partition_key, points)
    points.append(f"It has {index.read_capacity or 0:,} read and {index.write_capacity or 0:,} write units a second. Raise "
                  "them, or turn on its auto scaling; if that doesn't help, one of its keys may be hot.")
    return QuickAnswer(WHY_THROTTLED, f"The index {index.name} ran out of room, not the table.", points, "bad")


def _table_answer(info: TableInfo, metrics: TableMetrics) -> QuickAnswer:
    """
    Why the table itself was throttled: over its capacity at its busiest, else most likely one key.
    """
    is_reading = metrics.read_throttles >= metrics.write_throttles
    kind = "read" if is_reading else "write"
    peak = (metrics.peak_reads if is_reading else metrics.peak_writes) or 0.0
    allowed = info.read_capacity if is_reading else info.write_capacity
    key = info.partition_key
    if info.on_demand or not allowed:
        return _hot_key(info, key, ["The table is on-demand, so it has no capacity to run out of. It can also be "
                                    "throttled for a short while when traffic more than doubles at once."])
    minutes = _plural(max(1, round(metrics.period / 60)), "minute")
    used = f"In its busiest {minutes} it used {peak:,.1f} {kind} units a second of the {allowed:,} it has"
    if peak >= _NEAR_CAPACITY * allowed:
        return QuickAnswer(WHY_THROTTLED, f"It's asked for more {kind}s than its capacity allows.",
                           [f"{used}, and that's an average: single seconds went higher.",
                            "Raise the capacity, turn on auto scaling, or switch it to on-demand, which has none to set."],
                           "bad")
    return _hot_key(info, key, [f"{used}, so the table as a whole had room, unless it came in short bursts."])


def why_answer(info: TableInfo, metrics: TableMetrics | None) -> QuickAnswer | None:
    """
    Why a table's requests were throttled, from the part that had the most of them: the table, or one of its global
    indexes. None when none were.
    """
    if metrics is None or not metrics.throttles:
        return None
    worst = max(metrics.indexes, key=lambda usage: usage.throttles, default=None)
    if worst is not None and worst.throttles > metrics.read_throttles + metrics.write_throttles:
        return _index_answer(info, info.index(worst.index), worst)
    return _table_answer(info, metrics)


def serious_answer(metrics: TableMetrics | None) -> QuickAnswer | None:
    """
    Whether the throttling was serious, from what the AWS SDKs do with a throttled request. None when there was none.
    """
    if metrics is None or not metrics.throttles:
        return None
    points = ["The AWS SDKs wait and send a throttled request again, a few times. Most get through, only later. One that "
              "runs out of tries fails in your code with a throttling error."]
    if metrics.all_write_throttles:
        points.append("Batch writes are the ones to check: they don't fail, they hand back what they couldn't write as "
                      "UnprocessedItems, and code that ignores that loses it. boto3's batch_writer() sends them again.")
    return QuickAnswer(SERIOUS, "Usually it's slower, not lost. CloudWatch can't say how many gave up.", points, "warn")
