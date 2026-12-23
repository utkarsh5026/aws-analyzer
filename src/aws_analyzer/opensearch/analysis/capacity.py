"""
What OpenSearch Serverless bills, worked out for a region: the least it charges with no traffic at all (a minimum for
each group of collections that share OCUs), what it used, the most it may scale to, and what one collection's share of
that is. Pure: the notebook's overview() says the same in a table.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..models import Collection, Overview
from .cost import ocu_monthly_cost, serverless_minimum


@dataclass
class CapacityGroup:
    """
    Collections that share OCUs (same encryption key, kind and standby setting), and the OCUs they bill when idle.
    """

    label: str
    ocus: float
    names: list[str]
    monthly: float


@dataclass
class ServerlessCapacity:
    """
    A region's Serverless capacity in OCUs: the idle `minimum` by group, the average used in the last `hours`
    (`indexing` and `search`, None when CloudWatch says nothing), the account's `limit`, and USD a month at what's
    billed now (`monthly`, never under the minimum), at the minimum and at the limit.
    """

    minimum: float
    groups: list[CapacityGroup]
    indexing: float | None
    search: float | None
    hours: int
    limit: float | None
    monthly: float
    monthly_minimum: float
    monthly_limit: float | None

    @property
    def used(self) -> float | None:
        return None if self.indexing is None or self.search is None else self.indexing + self.search


def region_capacity(overview: Overview, prices: dict[str, float]) -> ServerlessCapacity | None:
    """
    The Serverless capacity of the region an Overview read; None when it has no collection.
    """
    if not overview.collections:
        return None
    groups = [CapacityGroup(label, ocus, names, ocu_monthly_cost(ocus, prices))
              for label, ocus, names in serverless_minimum(overview.collections)]
    minimum = sum(group.ocus for group in groups)
    ocus = overview.ocus or {}
    indexing, search = ocus.get("indexing"), ocus.get("search")
    limits = (overview.max_indexing_ocus, overview.max_search_ocus)
    limit = None if None in limits else sum(limits)
    billed = max(minimum, (indexing or 0.0) + (search or 0.0))
    return ServerlessCapacity(
        minimum=minimum, groups=groups, indexing=indexing, search=search, hours=overview.hours, limit=limit,
        monthly=ocu_monthly_cost(billed, prices), monthly_minimum=ocu_monthly_cost(minimum, prices),
        monthly_limit=None if limit is None else ocu_monthly_cost(limit, prices),
    )


def group_of(collection: Collection, capacity: ServerlessCapacity | None) -> CapacityGroup | None:
    """
    The group a collection shares its OCUs with; None for one that bills nothing (being deleted, failed to create).
    """
    if capacity is None:
        return None
    return next((group for group in capacity.groups if collection.name in group.names), None)


def shared_words(collection: Collection, group: CapacityGroup | None) -> str:
    """
    What the group's cost is, in words, for one of its collections: "the least Serverless bills, even with no
    traffic", and who it's shared with.
    """
    if group is None:
        return ""
    others = [name for name in group.names if name != collection.name]
    least = "the least Serverless bills, even with no traffic"
    if not others:
        return least
    named = others[0] if len(others) == 1 else f"{len(others)} other collections"
    return f"{least}, shared with {named}"
