"""
EC2's answers turned into the dataclasses in models.py, pure: a DescribeVpcs, DescribeSubnets, DescribeRouteTables,
DescribeNatGateways, DescribeInternetGateways, DescribeVpcEndpoints, DescribeSecurityGroups, DescribeNetworkInterfaces
or DescribeFlowLogs entry each. A network interface is told apart by what AWS writes on it (its type, description and
requester), since that's the only place it says what it belongs to.
"""

from __future__ import annotations

import re
from typing import Any

from ..helpers import name_tag, subnet_size, tags_of
from ..models import (
    Endpoint, FlowLog, Interface, InternetGateway, NatGateway, Route, RouteTable, Rule, SecurityGroup, Subnet, Vpc,
)

_TARGET_KEYS = ("NatGatewayId", "GatewayId", "TransitGatewayId", "VpcPeeringConnectionId", "NetworkInterfaceId",
                "InstanceId", "EgressOnlyInternetGatewayId", "LocalGatewayId", "CarrierGatewayId", "CoreNetworkArn")

LAMBDA_PREFIX = "AWS Lambda VPC ENI-"
_UUID_TAIL = re.compile(r"-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_ELB = re.compile(r"^ELB (?:(?:app|net|gwy)/)?(?P<name>[^/\s]+)")
_ECS_TASK = re.compile(r"arn:aws[\w-]*:ecs:[\w-]+:\d+:attachment/")
_EFS = re.compile(r"EFS mount target for (?P<fs>fs-[0-9a-f]+)")
_NAT = re.compile(r"Interface for NAT Gateway (?P<nat>nat-[0-9a-f]+)")
_ENDPOINT = re.compile(r"VPC Endpoint Interface (?P<endpoint>vpce-[0-9a-f]+)")
_SAGEMAKER = re.compile(r"sagemaker", re.IGNORECASE)
_TYPE_KINDS = {"lambda": "lambda", "nat_gateway": "nat", "vpc_endpoint": "endpoint", "network_load_balancer":
               "load_balancer", "gateway_load_balancer": "load_balancer", "efs": "efs"}


def parse_vpc(item: dict[str, Any]) -> Vpc:
    """
    A DescribeVpcs entry as a Vpc, its main range first.
    """
    main = item.get("CidrBlock") or ""
    others = [assoc.get("CidrBlock", "") for assoc in item.get("CidrBlockAssociationSet") or []]
    cidrs = [main] + [cidr for cidr in others if cidr and cidr != main]
    return Vpc(id=item.get("VpcId", ""), name=name_tag(item), cidrs=[c for c in cidrs if c],
               is_default=bool(item.get("IsDefault")), state=item.get("State") or "available", tags=tags_of(item))


def parse_subnet(item: dict[str, Any]) -> Subnet:
    """
    A DescribeSubnets entry as a Subnet.
    """
    cidr = item.get("CidrBlock") or ""
    return Subnet(id=item.get("SubnetId", ""), name=name_tag(item), zone=item.get("AvailabilityZone") or "",
                  cidr=cidr, free_ips=int(item.get("AvailableIpAddressCount") or 0), size=subnet_size(cidr),
                  maps_public_ip=bool(item.get("MapPublicIpOnLaunch")))


def _route_target(route: dict[str, Any]) -> str:
    for key in _TARGET_KEYS:
        if route.get(key):
            return str(route[key])
    return ""


def parse_route_table(item: dict[str, Any]) -> RouteTable:
    """
    A DescribeRouteTables entry as a RouteTable.
    """
    associations = item.get("Associations") or []
    subnets = [assoc["SubnetId"] for assoc in associations if assoc.get("SubnetId")]
    own = {assoc["SubnetId"]: assoc["RouteTableAssociationId"] for assoc in associations
           if assoc.get("SubnetId") and assoc.get("RouteTableAssociationId")}
    is_main = any(assoc.get("Main") for assoc in associations)
    routes = []
    for route in item.get("Routes") or []:
        destination = (route.get("DestinationCidrBlock") or route.get("DestinationIpv6CidrBlock")
                       or route.get("DestinationPrefixListId") or "")
        routes.append(Route(destination, _route_target(route), route.get("State") or "active"))
    return RouteTable(item.get("RouteTableId", ""), name_tag(item), subnets, is_main, routes, own)


def parse_nat_gateway(item: dict[str, Any]) -> NatGateway:
    """
    A DescribeNatGateways entry as a NatGateway.
    """
    addresses = item.get("NatGatewayAddresses") or []
    public_ip = next((a.get("PublicIp") for a in addresses if a.get("PublicIp")), "")
    return NatGateway(id=item.get("NatGatewayId", ""), name=name_tag(item), subnet=item.get("SubnetId") or "",
                      state=item.get("State") or "", is_public=(item.get("ConnectivityType") or "public") == "public",
                      public_ip=public_ip or "",
                      interfaces=[a["NetworkInterfaceId"] for a in addresses if a.get("NetworkInterfaceId")])


def mark_own_interfaces(interfaces: list[Interface], nats: list[NatGateway],
                        endpoints: list[Endpoint] | None = None) -> None:
    """
    Marks the NAT gateways' and interface endpoints' own interfaces as theirs, whatever their description says.
    """
    owners = {eni: ("nat", nat.id) for nat in nats for eni in nat.interfaces}
    owners.update({eni: ("endpoint", endpoint.id) for endpoint in endpoints or [] for eni in endpoint.interfaces})
    for interface in interfaces:
        if interface.id in owners:
            interface.kind, interface.owner = owners[interface.id]


def parse_internet_gateway(item: dict[str, Any]) -> InternetGateway:
    """
    A DescribeInternetGateways entry as an InternetGateway.
    """
    return InternetGateway(item.get("InternetGatewayId", ""), name_tag(item))


def parse_endpoint(item: dict[str, Any]) -> Endpoint:
    """
    A DescribeVpcEndpoints entry as an Endpoint, its service by its last part ('com.amazonaws.us-east-1.s3' -> 's3').
    """
    service = (item.get("ServiceName") or "").rsplit(".", 1)[-1]
    return Endpoint(id=item.get("VpcEndpointId", ""), service=service, kind=item.get("VpcEndpointType") or "Gateway",
                    state=(item.get("State") or "").lower(), route_tables=list(item.get("RouteTableIds") or []),
                    subnets=list(item.get("SubnetIds") or []), private_dns=bool(item.get("PrivateDnsEnabled")),
                    interfaces=list(item.get("NetworkInterfaceIds") or []))


def parse_rule(item: dict[str, Any]) -> Rule:
    """
    One IpPermissions entry of a security group as a Rule.
    """
    return Rule(
        protocol=str(item.get("IpProtocol", "-1")), from_port=item.get("FromPort"), to_port=item.get("ToPort"),
        cidrs=[r["CidrIp"] for r in item.get("IpRanges") or [] if r.get("CidrIp")],
        ipv6_cidrs=[r["CidrIpv6"] for r in item.get("Ipv6Ranges") or [] if r.get("CidrIpv6")],
        prefix_lists=[p["PrefixListId"] for p in item.get("PrefixListIds") or [] if p.get("PrefixListId")],
        groups=[g["GroupId"] for g in item.get("UserIdGroupPairs") or [] if g.get("GroupId")],
    )


def parse_security_group(item: dict[str, Any]) -> SecurityGroup:
    """
    A DescribeSecurityGroups entry as a SecurityGroup.
    """
    return SecurityGroup(
        id=item.get("GroupId", ""), name=item.get("GroupName") or "", description=item.get("Description") or "",
        inbound=[parse_rule(rule) for rule in item.get("IpPermissions") or []],
        outbound=[parse_rule(rule) for rule in item.get("IpPermissionsEgress") or []],
    )


def lambda_function_of(description: str) -> str:
    """
    The function an interface Lambda made is for: 'AWS Lambda VPC ENI-orders-etl-<uuid>' -> 'orders-etl'.
    """
    name = description[len(LAMBDA_PREFIX):] if description.startswith(LAMBDA_PREFIX) else description
    return _UUID_TAIL.sub("", name)


def _owner_by_description(description: str) -> tuple[str, str] | None:
    """
    What an interface belongs to, from its description alone, or None when it doesn't say.
    """
    patterns: list[tuple[re.Pattern[str], str, str]] = [
        (_NAT, "nat", "nat"), (_ENDPOINT, "endpoint", "endpoint"), (_ELB, "load_balancer", "name"),
        (_EFS, "efs", "fs"),
    ]
    for pattern, kind, group in patterns:
        found = pattern.search(description)
        if found:
            return kind, found[group]
    if description.startswith(LAMBDA_PREFIX):
        return "lambda", lambda_function_of(description)
    if description.startswith("ES "):
        return "opensearch", description[3:].strip()
    if description.startswith("RDSNetworkInterface"):
        return "rds", ""
    if _ECS_TASK.search(description):
        return "ecs", ""
    if _SAGEMAKER.search(description):
        return "sagemaker", ""
    return None


def interface_owner(item: dict[str, Any]) -> tuple[str, str]:
    """
    What a DescribeNetworkInterfaces entry belongs to, as (kind, owner): its description first (AWS writes the
    function's, domain's or load balancer's name there), then its type, then the instance it's attached to.
    """
    description = item.get("Description") or ""
    by_description = _owner_by_description(description)
    if by_description:
        return by_description
    kind = _TYPE_KINDS.get(item.get("InterfaceType") or "")
    if kind:
        return kind, ""
    instance = (item.get("Attachment") or {}).get("InstanceId") or ""
    if instance:
        return "instance", instance
    if (item.get("RequesterId") or "").startswith("amazon-rds"):
        return "rds", ""
    return "other", description


def parse_interface(item: dict[str, Any]) -> Interface:
    """
    A DescribeNetworkInterfaces entry as an Interface, with what it belongs to.
    """
    kind, owner = interface_owner(item)
    association = item.get("Association") or {}
    return Interface(
        id=item.get("NetworkInterfaceId", ""), subnet=item.get("SubnetId") or "", kind=kind, owner=owner,
        description=item.get("Description") or "", groups=[g.get("GroupId", "") for g in item.get("Groups") or []],
        private_ip=item.get("PrivateIpAddress") or "", public_ip=association.get("PublicIp") or "",
    )


def parse_flow_log(item: dict[str, Any]) -> FlowLog:
    """
    A DescribeFlowLogs entry as a FlowLog.
    """
    destination = item.get("LogDestination") or item.get("LogGroupName") or ""
    return FlowLog(item.get("FlowLogId", ""), item.get("ResourceId") or "", destination,
                   (item.get("FlowLogStatus") or "").upper())
