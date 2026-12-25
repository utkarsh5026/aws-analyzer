"""
What a warehouse's hours add up to, pure: how full its disk is, the share of the time its queries waited, the share of
hours nobody was connected, and the RPU-hours Serverless used. Each answers None when CloudWatch has too little to say.
"""

from __future__ import annotations

from ..models import WAITING_STAGE, WarehouseFacts

FEWEST_HOURS = 24
PERCENT = 100
MB_PER_GB = 1024


def readings(facts: WarehouseFacts, name: str) -> list[float]:
    """
    One of HourUse's numbers over the window, oldest first, without the hours that have none.
    """
    values = (getattr(hour, name) for hour in facts.hours)
    return [value for value in values if value is not None]


def average(facts: WarehouseFacts, name: str) -> float | None:
    """
    One of HourUse's numbers on average.
    """
    values = readings(facts, name)
    return sum(values) / len(values) if values else None


def highest(facts: WarehouseFacts, name: str) -> float | None:
    """
    One of HourUse's numbers at its highest.
    """
    return max(readings(facts, name), default=None)


def newest(facts: WarehouseFacts, name: str) -> float | None:
    """
    One of HourUse's numbers in the last hour that has one.
    """
    return next(reversed(readings(facts, name)), None)


def stored_gb(facts: WarehouseFacts) -> float | None:
    """
    How much data it holds now: Serverless's own number, or a cluster's share of the storage it can have.
    """
    if facts.warehouse.is_serverless:
        megabytes = newest(facts, "storage_mb")
        return None if megabytes is None else megabytes / MB_PER_GB
    disk, capacity = newest(facts, "disk"), facts.warehouse.capacity_mb
    return None if disk is None or not capacity else disk / PERCENT * capacity / MB_PER_GB


def waiting_share(facts: WarehouseFacts) -> float | None:
    """
    The share of its queries' time (0 to 1) spent waiting in line rather than being planned or run.
    """
    total = sum(facts.queries.stages.values())
    return facts.queries.stages.get(WAITING_STAGE, 0.0) / total if total else None


def idle_share(facts: WarehouseFacts) -> float | None:
    """
    The share of the hours read (0 to 1) in which nobody was connected.
    """
    connections = readings(facts, "connections")
    if len(connections) < FEWEST_HOURS:
        return None
    return sum(value == 0 for value in connections) / len(connections)


def rpu_hours(facts: WarehouseFacts) -> float | None:
    """
    The RPU-hours a Serverless workgroup used in the window, None when CloudWatch couldn't be read or it's a cluster.
    """
    if facts.warehouse.is_cluster or not facts.hours:
        return None
    return sum(readings(facts, "rpu_hours"))


def failed_share(facts: WarehouseFacts) -> float | None:
    """
    The share of a Serverless workgroup's queries (0 to 1) that failed.
    """
    succeeded, failed = facts.queries.succeeded, facts.queries.failed
    if succeeded is None or failed is None or not succeeded + failed:
        return None
    return failed / (succeeded + failed)
