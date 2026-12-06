"""
What LambdaAnalyzer reads about a function's VPC for the network check (analysis/network.py): its subnets, the VPC's
route tables, NAT gateways and endpoints, and the function's security groups (DescribeSubnets, DescribeRouteTables,
DescribeNatGateways, DescribeVpcEndpoints, DescribeSecurityGroups), side by side. Nothing here changes them; a section
that can't be read is recorded in NetworkFacts.errors.
"""

from __future__ import annotations

from typing import Any, Callable

from botocore.exceptions import ClientError

from .._kit.errors import _error_code

from .helpers import _pages
from .models import (
    Egress,
    Function,
    NatGateway,
    NetworkFacts,
    Route,
    RouteTable,
    SecurityGroupInfo,
    SubnetInfo,
    VpcEndpoint,
)

_GONE_NATS = ("deleted", "deleting")
_FIELDS = {"routes": "route_tables", "nat": "nat_gateways", "endpoints": "endpoints",
           "groups": "security_groups"}


def _route_target(route: dict[str, Any]) -> str:
    for key in ("NatGatewayId", "GatewayId", "TransitGatewayId", "VpcPeeringConnectionId", "NetworkInterfaceId",
                "InstanceId", "EgressOnlyInternetGatewayId", "LocalGatewayId", "CarrierGatewayId"):
        if route.get(key):
            return route[key]
    return ""


def parse_route_table(table: dict[str, Any]) -> RouteTable:
    """
    A DescribeRouteTables entry as a RouteTable.
    """
    associations = table.get("Associations") or []
    subnets = [assoc["SubnetId"] for assoc in associations if assoc.get("SubnetId")]
    is_main = any(assoc.get("Main") for assoc in associations)
    routes = []
    for route in table.get("Routes") or []:
        destination = route.get("DestinationCidrBlock") or route.get("DestinationPrefixListId") or ""
        routes.append(Route(destination, _route_target(route), route.get("State") or "active"))
    return RouteTable(table.get("RouteTableId", ""), subnets, is_main, routes)


def parse_endpoint(endpoint: dict[str, Any]) -> VpcEndpoint:
    """
    A DescribeVpcEndpoints entry as a VpcEndpoint, its service by its last part ('com.amazonaws.us-east-1.s3' -> 's3').
    """
    service = (endpoint.get("ServiceName") or "").rsplit(".", 1)[-1]
    return VpcEndpoint(
        id=endpoint.get("VpcEndpointId", ""), service=service, kind=endpoint.get("VpcEndpointType") or "Gateway",
        state=(endpoint.get("State") or "").lower(), route_tables=list(endpoint.get("RouteTableIds") or []),
        subnets=list(endpoint.get("SubnetIds") or []), private_dns=bool(endpoint.get("PrivateDnsEnabled")),
    )


def parse_security_group(group: dict[str, Any]) -> SecurityGroupInfo:
    """
    A DescribeSecurityGroups entry as a SecurityGroupInfo, its outbound rules only.
    """
    rules = []
    for rule in group.get("IpPermissionsEgress") or []:
        rules.append(Egress(
            protocol=str(rule.get("IpProtocol", "-1")), from_port=rule.get("FromPort"), to_port=rule.get("ToPort"),
            cidrs=[r["CidrIp"] for r in rule.get("IpRanges") or [] if r.get("CidrIp")],
            prefix_lists=[p["PrefixListId"] for p in rule.get("PrefixListIds") or [] if p.get("PrefixListId")],
            groups=[g["GroupId"] for g in rule.get("UserIdGroupPairs") or [] if g.get("GroupId")],
        ))
    return SecurityGroupInfo(group.get("GroupId", ""), group.get("GroupName", ""), rules)


def _nat(nat: dict[str, Any]) -> NatGateway:
    return NatGateway(nat.get("NatGatewayId", ""), nat.get("SubnetId", ""), nat.get("State") or "",
                      (nat.get("ConnectivityType") or "public") == "public")


def _subnet(subnet: dict[str, Any]) -> SubnetInfo:
    return SubnetInfo(subnet.get("SubnetId", ""), subnet.get("AvailabilityZone", ""), subnet.get("CidrBlock", ""),
                      int(subnet.get("AvailableIpAddressCount") or 0))


def _safely_read(read: tuple[str, Callable[[], Any]]) -> tuple[Any, str]:
    """
    One section's read: what it found and '', or None and the error code AWS refused it with.
    """
    try:
        return read[1](), ""
    except ClientError as exc:
        return None, _error_code(exc)


class _NetworkReads:
    """
    network()'s reads; a mixin of LambdaAnalyzer, which gives it function, _service and _map.
    """

    function: Callable[..., Function]
    _service: Callable[..., Any]
    _map: Callable[..., list[Any]]

    def network(self, ref: str | Function, *, region: str | None = None) -> NetworkFacts:
        """
        What a function's VPC holds for its way out: its subnets first (they name the VPC), then side by side the
        VPC's route tables, NAT gateways and endpoints, and its security groups. A function outside a VPC reads nothing but itself. Sections that can't be read go in
        .errors.
        """
        fn = ref if isinstance(ref, Function) else self.function(ref, region=region)
        facts = NetworkFacts(fn, [], [], [], [], [])
        if not fn.vpc_id:
            return facts
        ec2 = self._service("ec2", fn.region or region)
        found, code = _safely_read(("subnets", lambda: _pages(ec2, "describe_subnets", "Subnets",
                                                              SubnetIds=fn.subnets)))
        if code:
            facts.errors["subnets"] = code
        facts.subnets = [_subnet(subnet) for subnet in found or []]
        named = [subnet.get("VpcId") for subnet in found or [] if subnet.get("VpcId")]
        facts.vpc_id = named[0] if named else fn.vpc_id
        in_vpc = [{"Name": "vpc-id", "Values": [facts.vpc_id]}]
        reads: list[tuple[str, Callable[[], Any]]] = [
            ("routes", lambda: [parse_route_table(t) for t in _pages(ec2, "describe_route_tables", "RouteTables",
                                                                     Filters=in_vpc)]),
            ("nat", lambda: [_nat(n) for n in _pages(ec2, "describe_nat_gateways", "NatGateways", Filter=in_vpc)
                             if n.get("State") not in _GONE_NATS]),
            ("endpoints", lambda: [parse_endpoint(e) for e in _pages(ec2, "describe_vpc_endpoints", "VpcEndpoints",
                                                                     Filters=in_vpc)]),
            ("groups", lambda: [parse_security_group(g) for g in _pages(ec2, "describe_security_groups",
                                                                        "SecurityGroups",
                                                                        GroupIds=fn.security_groups)]),
        ]
        results = self._map(_safely_read, reads)
        for (section, _read), (found, code) in zip(reads, results):
            if code:
                facts.errors[section] = code
            else:
                setattr(facts, _FIELDS[section], found)
        return facts


