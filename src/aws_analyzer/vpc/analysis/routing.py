"""
Which route a route table picks for a destination: the most specific one that covers it, where a gateway endpoint's
prefix list counts for S3 and DynamoDB. Pure.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..helpers import covers, prefix_length
from ..models import Network, Route, RouteTable


def route_for(table: RouteTable, cidr: str, *, prefix_list: str = "") -> Route | None:
    """
    The route traffic to `cidr` takes (or to the service of `prefix_list`, when its gateway endpoint is in the
    table): the longest prefix that covers it, a prefix list's route beating the default route. None: no way out.
    """
    if prefix_list:
        by_list = next((r for r in table.routes if r.destination == prefix_list), None)
        if by_list is not None:
            return by_list
    matching = [r for r in table.routes if covers(r.destination, cidr)]
    return max(matching, key=lambda r: prefix_length(r.destination), default=None)


def default_route(table: RouteTable) -> Route | None:
    """
    The route to the internet (0.0.0.0/0), or None.
    """
    return next((r for r in table.routes if r.destination == "0.0.0.0/0"), None)


@dataclass(frozen=True)
class SubnetExit:
    """
    How a subnet reaches the internet: its role ('public', 'private', 'isolated', or the kind of target it routes
    to), the target's ID, and the route table.
    """

    role: str
    target: str
    table_id: str


def subnet_exit(network: Network, subnet_id: str) -> SubnetExit:
    """
    A subnet's way out: 'public' (an internet gateway), 'private' (a NAT gateway), 'isolated' (none), or another kind
    of target (a transit gateway, a peering connection, ...).
    """
    table = network.route_table_for(subnet_id)
    route = default_route(table) if table else None
    table_id = table.id if table else ""
    if route is None or route.state == "blackhole":
        return SubnetExit("isolated", "", table_id)
    roles = {"internet gateway": "public", "nat": "private"}
    return SubnetExit(roles.get(route.target_kind, route.target_kind), route.target, table_id)
