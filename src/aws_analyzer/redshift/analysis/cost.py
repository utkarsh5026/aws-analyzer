"""
What a warehouse costs a month, pure. A cluster is billed for every compute node every hour it isn't paused, whether or
not anyone queries it; a Serverless workgroup for the RPU-hours its queries used. Both pay for the data they store,
unless the nodes keep it on disks of their own (DC2).
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.days import days_covered, last_days
from ..._kit.fmt import HOURS_PER_MONTH, _plural
from ..models import WarehouseFacts
from ..prices import NODE_TYPES, SAME_SIZE_NEWER
from .usage import rpu_hours, stored_gb

_DAYS_PER_MONTH = HOURS_PER_MONTH / 24


@dataclass
class CostPart:
    """
    One part of the bill a month in USD, and how it was worked out.
    """

    label: str
    monthly: float
    basis: str


def nodes_cost(facts: WarehouseFacts, prices: dict[str, float], node_type: str = "") -> float | None:
    """
    A cluster's nodes for a month of never being paused, as if they were of `node_type` when it's given; None for a
    type with no price. A cluster in two zones runs its nodes in each.
    """
    warehouse = facts.warehouse
    hourly = prices.get(node_type or warehouse.node_type)
    if not warehouse.is_cluster or hourly is None:
        return None
    return hourly * warehouse.nodes * (2 if warehouse.is_multi_az else 1) * HOURS_PER_MONTH


def newer_node_saving(facts: WarehouseFacts, prices: dict[str, float]) -> float | None:
    """
    What the same size in the newer RG nodes saves a month, None when there's no such size.
    """
    newer = SAME_SIZE_NEWER.get(facts.warehouse.node_type)
    now = nodes_cost(facts, prices)
    then = nodes_cost(facts, prices, newer) if newer else None
    return now - then if now is not None and then is not None and then < now else None


def monthly_rpu_hours(facts: WarehouseFacts) -> float | None:
    """
    The RPU-hours of a month like the window.
    """
    used = rpu_hours(facts)
    return None if used is None else used * _DAYS_PER_MONTH / days_covered(facts.days, facts.until)


def _compute_part(facts: WarehouseFacts, prices: dict[str, float]) -> CostPart | None:
    warehouse = facts.warehouse
    if warehouse.is_cluster:
        cost = 0.0 if warehouse.is_paused else nodes_cost(facts, prices)
        zones = " in each of two zones" if warehouse.is_multi_az else ""
        basis = ("Nothing while it's paused" if warehouse.is_paused else
                 f"{_plural(warehouse.nodes, warehouse.node_type + ' node')}{zones}, every hour of the month")
        return None if cost is None else CostPart("Nodes", cost, basis)
    monthly = monthly_rpu_hours(facts)
    if monthly is None:
        return None
    basis = f"{monthly:,.0f} RPU-hours a month, at the rate of {last_days(facts.days, facts.until)}"
    return CostPart("Compute", monthly * prices["rpu_hour"], basis)


def _storage_part(facts: WarehouseFacts, prices: dict[str, float]) -> CostPart | None:
    node = NODE_TYPES.get(facts.warehouse.node_type)
    stored = stored_gb(facts)
    is_billed = facts.warehouse.is_serverless or (node is not None and node.has_managed_storage)
    if stored is None or not is_billed:
        return None
    return CostPart("Storage", stored * prices["storage_gb_month"], f"{stored:,.0f} GB of data")


def warehouse_cost(facts: WarehouseFacts, prices: dict[str, float]) -> list[CostPart]:
    """
    The bill by part, largest first; empty when it can't be worked out.
    """
    compute = _compute_part(facts, prices)
    if compute is None:
        return []
    storage = _storage_part(facts, prices)
    return sorted([compute, *([storage] if storage else [])], key=lambda part: part.monthly, reverse=True)


def monthly_cost(facts: WarehouseFacts, prices: dict[str, float]) -> float | None:
    """
    The bill a month, None when it can't be worked out: a paused cluster is billed for its storage alone, and CloudWatch
    says how much that is only while it runs.
    """
    if facts.warehouse.is_paused and stored_gb(facts) is None:
        return None
    parts = warehouse_cost(facts, prices)
    return sum(part.monthly for part in parts) if parts else None


def is_reserved(facts: WarehouseFacts) -> bool:
    """
    Whether the account has reserved enough nodes of its type to cover it, so its real price is lower than the list's.
    """
    return facts.warehouse.is_cluster and facts.reserved_nodes >= max(facts.warehouse.nodes, 1)


def pause_saving(facts: WarehouseFacts, prices: dict[str, float], share: float) -> float | None:
    """
    What pausing the cluster for `share` of the time (0 to 1) saves a month; None when it's reserved (those nodes are
    paid for either way) or has no price.
    """
    whole = nodes_cost(facts, prices)
    return None if whole is None or is_reserved(facts) else whole * share
