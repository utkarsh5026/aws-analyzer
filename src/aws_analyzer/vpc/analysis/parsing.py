"""
EC2's answers (DescribeVpcs, DescribeSubnets, DescribeRouteTables, ...) turned into the dataclasses in models.
"""

from __future__ import annotations

from typing import Any

from ..helpers import ALL_PROTOCOLS, name_of, short_service
from ..models import (
    AclEntry, Address, Endpoint, FlowLog, Interface, InternetGateway, NatGateway, NetworkAcl, Route, RouteTable,
    SecurityGroup, SgRule, Subnet, Vpc,
)

_TARGET_KEYS = (("NatGatewayId", "nat"), ("TransitGatewayId", "transit gateway"),
                ("VpcPeeringConnectionId", "peering"), ("EgressOnlyInternetGatewayId", "egress-only gateway"),
                ("NetworkInterfaceId", "interface"), ("InstanceId", "instance"), ("LocalGatewayId", "local gateway"),
                ("CarrierGatewayId", "carrier gateway"), ("CoreNetworkArn", "core network"))
_GATEWAY_KINDS = (("igw-", "internet gateway"), ("vpce-", "endpoint"), ("vgw-", "VPN gateway"))


def parse_vpc(raw: dict[str, Any]) -> Vpc:
    cidrs = [a["CidrBlock"] for a in raw.get("CidrBlockAssociationSet", [])
             if a.get("CidrBlockState", {}).get("State", "associated") == "associated" and a.get("CidrBlock")]
    return Vpc(id=raw["VpcId"], name=name_of(raw.get("Tags")), cidrs=cidrs or [raw.get("CidrBlock", "")],
               is_default=bool(raw.get("IsDefault")), state=raw.get("State", ""))


def parse_subnet(raw: dict[str, Any]) -> Subnet:
    return Subnet(id=raw["SubnetId"], vpc_id=raw.get("VpcId", ""), name=name_of(raw.get("Tags")),
                  cidr=raw.get("CidrBlock", ""), zone=raw.get("AvailabilityZone", ""),
                  free_ips=int(raw.get("AvailableIpAddressCount") or 0),
                  public_on_launch=bool(raw.get("MapPublicIpOnLaunch")))


def _target(raw: dict[str, Any]) -> tuple[str, str]:
    """
    A route's target and its kind: 'local', 'internet gateway', 'nat', 'endpoint', 'transit gateway', ...
    """
    gateway = raw.get("GatewayId", "")
    if gateway == "local":
        return "local", "local"
    for prefix, kind in _GATEWAY_KINDS:
        if gateway.startswith(prefix):
            return gateway, kind
    for key, kind in _TARGET_KEYS:
        if raw.get(key):
            return raw[key], kind
    return gateway or "?", "other"


def parse_route(raw: dict[str, Any]) -> Route:
    destination = (raw.get("DestinationCidrBlock") or raw.get("DestinationIpv6CidrBlock")
                   or raw.get("DestinationPrefixListId") or "")
    target, kind = _target(raw)
    return Route(destination=destination, target=target, target_kind=kind, state=raw.get("State", "active"))


def parse_route_table(raw: dict[str, Any]) -> RouteTable:
    associations = raw.get("Associations", [])
    return RouteTable(
        id=raw["RouteTableId"], vpc_id=raw.get("VpcId", ""), name=name_of(raw.get("Tags")),
        routes=[parse_route(r) for r in raw.get("Routes", [])],
        subnet_ids=[a["SubnetId"] for a in associations if a.get("SubnetId")],
        is_main=any(a.get("Main") for a in associations))


def parse_internet_gateway(raw: dict[str, Any]) -> InternetGateway:
    return InternetGateway(id=raw["InternetGatewayId"], name=name_of(raw.get("Tags")),
                           vpc_ids=[a["VpcId"] for a in raw.get("Attachments", []) if a.get("VpcId")])


def parse_nat_gateway(raw: dict[str, Any]) -> NatGateway:
    addresses = raw.get("NatGatewayAddresses", [])
    public_ip = next((a.get("PublicIp", "") for a in addresses if a.get("PublicIp")), "")
    interface_id = next((a.get("NetworkInterfaceId", "") for a in addresses if a.get("NetworkInterfaceId")), "")
    return NatGateway(id=raw["NatGatewayId"], vpc_id=raw.get("VpcId", ""), subnet_id=raw.get("SubnetId", ""),
                      name=name_of(raw.get("Tags")), state=raw.get("State", ""), public_ip=public_ip,
                      connectivity=raw.get("ConnectivityType", "public"), interface_id=interface_id)


def parse_endpoint(raw: dict[str, Any]) -> Endpoint:
    return Endpoint(
        id=raw["VpcEndpointId"], vpc_id=raw.get("VpcId", ""), service=short_service(raw.get("ServiceName", "")),
        service_name=raw.get("ServiceName", ""), kind=raw.get("VpcEndpointType", ""), state=raw.get("State", ""),
        route_table_ids=list(raw.get("RouteTableIds", [])), subnet_ids=list(raw.get("SubnetIds", [])),
        group_ids=[g["GroupId"] for g in raw.get("Groups", []) if g.get("GroupId")],
        private_dns=bool(raw.get("PrivateDnsEnabled")), interface_ids=list(raw.get("NetworkInterfaceIds", [])))


def _ports(raw: dict[str, Any]) -> tuple[int | None, int | None]:
    if raw.get("IpProtocol", ALL_PROTOCOLS) == ALL_PROTOCOLS:
        return None, None
    return raw.get("FromPort"), raw.get("ToPort")


def parse_permission(raw: dict[str, Any]) -> list[SgRule]:
    """
    One IpPermissions entry -> an SgRule per peer it names (ranges, IPv6 ranges, prefix lists, security groups).
    """
    protocol = str(raw.get("IpProtocol", ALL_PROTOCOLS))
    from_port, to_port = _ports(raw)
    peers = [(r.get("CidrIp", ""), "cidr", r.get("Description", "")) for r in raw.get("IpRanges", [])]
    peers += [(r.get("CidrIpv6", ""), "cidr", r.get("Description", "")) for r in raw.get("Ipv6Ranges", [])]
    peers += [(r.get("PrefixListId", ""), "prefix list", r.get("Description", "")) for r in raw.get("PrefixListIds", [])]
    peers += [(r.get("GroupId", ""), "group", r.get("Description", "")) for r in raw.get("UserIdGroupPairs", [])]
    return [SgRule(protocol, from_port, to_port, peer, kind, description) for peer, kind, description in peers if peer]


def parse_security_group(raw: dict[str, Any]) -> SecurityGroup:
    inbound = [rule for p in raw.get("IpPermissions", []) for rule in parse_permission(p)]
    outbound = [rule for p in raw.get("IpPermissionsEgress", []) for rule in parse_permission(p)]
    return SecurityGroup(id=raw["GroupId"], vpc_id=raw.get("VpcId", ""), name=raw.get("GroupName", ""),
                         description=raw.get("Description", ""), inbound=inbound, outbound=outbound)


def parse_acl_entry(raw: dict[str, Any]) -> AclEntry:
    ports = raw.get("PortRange") or {}
    return AclEntry(number=int(raw.get("RuleNumber", 32767)), egress=bool(raw.get("Egress")),
                    protocol=str(raw.get("Protocol", ALL_PROTOCOLS)), from_port=ports.get("From"),
                    to_port=ports.get("To"), cidr=raw.get("CidrBlock") or raw.get("Ipv6CidrBlock", ""),
                    allow=raw.get("RuleAction") == "allow")


def parse_acl(raw: dict[str, Any]) -> NetworkAcl:
    return NetworkAcl(id=raw["NetworkAclId"], vpc_id=raw.get("VpcId", ""), is_default=bool(raw.get("IsDefault")),
                      entries=sorted((parse_acl_entry(e) for e in raw.get("Entries", [])), key=lambda e: e.number),
                      subnet_ids=[a["SubnetId"] for a in raw.get("Associations", []) if a.get("SubnetId")])


def parse_interface(raw: dict[str, Any]) -> Interface:
    association = raw.get("Association") or {}
    attachment = raw.get("Attachment") or {}
    return Interface(id=raw["NetworkInterfaceId"], vpc_id=raw.get("VpcId", ""), subnet_id=raw.get("SubnetId", ""),
                     status=raw.get("Status", ""), kind=raw.get("InterfaceType", ""),
                     description=raw.get("Description", ""),
                     group_ids=[g["GroupId"] for g in raw.get("Groups", []) if g.get("GroupId")],
                     private_ip=raw.get("PrivateIpAddress", ""), public_ip=association.get("PublicIp", ""),
                     instance_id=attachment.get("InstanceId", ""))


def parse_address(raw: dict[str, Any]) -> Address:
    return Address(allocation_id=raw.get("AllocationId", ""), public_ip=raw.get("PublicIp", ""),
                   name=name_of(raw.get("Tags")), interface_id=raw.get("NetworkInterfaceId", ""),
                   instance_id=raw.get("InstanceId", ""))


def parse_flow_log(raw: dict[str, Any]) -> FlowLog:
    return FlowLog(id=raw.get("FlowLogId", ""), resource_id=raw.get("ResourceId", ""),
                   destination=raw.get("LogDestination") or raw.get("LogGroupName", ""))
