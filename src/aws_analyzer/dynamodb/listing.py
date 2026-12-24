"""
What a list of tables says about each one, from its settings and, once they're read, its last day in CloudWatch: its
status in a word or two with why, the warning it leads with, and where it goes in a "problems first" order. Pure: the
web page's table list draws from it, as the VPC list draws from vpc/analysis/listing.py.
"""

from __future__ import annotations

from dataclasses import dataclass

from .._kit.fmt import _plural

from .models import TableInfo, TableMetrics, TableReport

NEAR_THE_LIMIT = 0.8
_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}


@dataclass
class TableStatus:
    """
    A table's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok', 'idle' or '' while
    its traffic isn't read yet) and why, in a few words.
    """

    label: str
    tone: str
    why: str


def throttled_requests(metrics: TableMetrics | None) -> int:
    """
    How many reads and writes were throttled over the metrics' hours; 0 when they weren't read.
    """
    return metrics.read_throttles + metrics.write_throttles if metrics else 0


def busiest_share(info: TableInfo, metrics: TableMetrics | None) -> float | None:
    """
    How much of the provisioned capacity the busiest period used, reads or writes, whichever is closer to its limit:
    0.8 is 80%. None on demand, or when CloudWatch wasn't read.
    """
    if metrics is None or info.on_demand or not info.read_capacity or not info.write_capacity:
        return None
    return max((metrics.peak_reads or 0.0) / info.read_capacity, (metrics.peak_writes or 0.0) / info.write_capacity)


def _trouble_status(info: TableInfo, metrics: TableMetrics | None) -> TableStatus | None:
    if "describe" in info.errors:
        return TableStatus("Not known", "warn", "its settings couldn't be read")
    throttled = throttled_requests(metrics)
    if metrics and throttled:
        return TableStatus("Throttled", "bad", f"{_plural(throttled, 'request')} in {metrics.hours}h")
    if info.status and info.status != "ACTIVE":
        return TableStatus(info.status.capitalize(), "warn", "not ready to use yet")
    share = busiest_share(info, metrics)
    if share is not None and share >= NEAR_THE_LIMIT:
        return TableStatus("Near its limit", "warn", f"{share:.0%} of its capacity at the busiest")
    return None


def table_status(info: TableInfo, metrics: TableMetrics | None, findings: list[tuple[str, str]]) -> TableStatus:
    """
    What a table's line says about it, the worst first: couldn't be read, throttled, not ready, near its capacity, no
    backups, another warning, unused, else healthy.
    """
    trouble = _trouble_status(info, metrics)
    if trouble is not None:
        return trouble
    warnings = sum(level == "warn" for level, _ in findings)
    if info.pitr is False and "pitr" not in info.errors:
        return TableStatus("No backups", "warn", "can't be rolled back")
    if warnings:
        return TableStatus("Worth fixing", "warn", _plural(warnings, "thing"))
    if metrics is None:
        return TableStatus("Active", "", "")
    if not metrics.has_data:
        return TableStatus("Unused", "idle", f"no reads or writes in {metrics.hours}h")
    return TableStatus("Healthy", "ok", "")


def leading_finding(findings: list[tuple[str, str]], metrics: TableMetrics | None) -> str:
    """
    The warning a table's line leads with: the one about throttled requests when there were any, else its first; ''
    when it has none.
    """
    warnings = [message for level, message in findings if level == "warn"]
    if throttled_requests(metrics):
        warnings.sort(key=lambda message: "throttle events" not in message)
    return warnings[0] if warnings else ""


def problem_rank(status: TableStatus, report: TableReport, findings: list[tuple[str, str]]) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a table: by its status's tone, then the most throttled requests, warnings
    and items.
    """
    warnings = sum(level == "warn" for level, _ in findings)
    throttled = throttled_requests(report.metrics)
    return (_TONE_RANKS.get(status.tone, 0), throttled, warnings, report.info.item_count or 0)
