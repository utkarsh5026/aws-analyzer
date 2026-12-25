"""
A warehouse's answer in one place, pure: how it stands, the few numbers that matter, what to fix, the checks it passed
and what it costs, worked out once from a WarehouseFacts by `warehouse_overview`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..models import WarehouseFacts
from .cost import CostPart, monthly_cost, warehouse_cost
from .findings import DISK_HIGH, WAITING_HIGH, Finding, unhealthy_hours, warehouse_findings
from .standing import Standing, standing
from .usage import average, highest, idle_share, newest, readings, rpu_hours, stored_gb, waiting_share


@dataclass
class WarehouseNumbers:
    """
    The strip of numbers over the window: CPU on average and its busiest hour, how full the disk is (percent), the
    share of queries' time spent waiting and of hours nobody was connected (0 to 1), the most connections at once, the
    data stored, Serverless's RPU-hours and most RPUs, how many queries failed, and the cost a month. None is a number
    this kind of warehouse has not, or CloudWatch couldn't give.
    """

    cpu_average: float | None
    cpu_peak: float | None
    disk: float | None
    waiting: float | None
    idle: float | None
    connections: float | None
    stored_gb: float | None
    rpu_hours: float | None
    most_rpus: float | None
    failed: float | None
    monthly: float | None


@dataclass
class WarehouseOverview:
    """
    Everything worked out about one warehouse.
    """

    facts: WarehouseFacts
    findings: list[Finding]
    standing: Standing
    numbers: WarehouseNumbers
    cost: list[CostPart]
    passing: list[str] = field(default_factory=list)


def _numbers(facts: WarehouseFacts, prices: dict[str, float]) -> WarehouseNumbers:
    return WarehouseNumbers(
        cpu_average=average(facts, "cpu"), cpu_peak=highest(facts, "cpu"), disk=newest(facts, "disk"),
        waiting=waiting_share(facts), idle=idle_share(facts), connections=highest(facts, "connections"),
        stored_gb=stored_gb(facts), rpu_hours=rpu_hours(facts), most_rpus=highest(facts, "capacity"),
        failed=facts.queries.failed, monthly=monthly_cost(facts, prices),
    )


def _working_checks(facts: WarehouseFacts) -> list[str]:
    passed, disk, waiting = [], newest(facts, "disk"), waiting_share(facts)
    if readings(facts, "health") and not unhealthy_hours(facts):
        passed.append("It answered every health check")
    if disk is not None and disk < DISK_HIGH:
        passed.append("Its disk has room")
    if waiting is not None and waiting < WAITING_HIGH:
        passed.append("Queries hardly wait in line")
    return passed


def passing_checks(facts: WarehouseFacts) -> list[str]:
    """
    The checks the warehouse passed, leaving out any that couldn't be read.
    """
    warehouse, passed = facts.warehouse, _working_checks(facts)
    if warehouse.is_encrypted:
        passed.append("Its data is encrypted")
    if not warehouse.is_public:
        passed.append("It has no public address")
    if warehouse.snapshot_days:
        passed.append(f"It keeps {warehouse.snapshot_days} days of automatic snapshots"
                      if warehouse.snapshot_days > 1 else "It keeps a day of automatic snapshots")
    if warehouse.log_exports:
        passed.append("It keeps an audit log")
    if (warehouse.max_rpus or 0) > 0 or any(limit.stops_queries for limit in warehouse.limits):
        passed.append("What it can spend is capped")
    return passed


def warehouse_overview(facts: WarehouseFacts, prices: dict[str, float]) -> WarehouseOverview:
    """
    Everything the page draws about a warehouse, worked out once (see WarehouseOverview).
    """
    found = warehouse_findings(facts, prices)
    return WarehouseOverview(facts=facts, findings=found, standing=standing(facts, found, prices),
                             numbers=_numbers(facts, prices), cost=warehouse_cost(facts, prices),
                             passing=passing_checks(facts))
