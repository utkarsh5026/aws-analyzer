"""
Which security groups let the whole internet in, pure: an inbound rule from 0.0.0.0/0 or ::/0 to a port that should
never face it (SSH, RDP, databases, search clusters) or to every port, and what in the VPC uses each group.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..helpers import region_flag
from ..models import Interface, Rule, SecurityGroup

WORLD = ("0.0.0.0/0", "::/0")
ALL_PROTOCOLS = "-1"
SENSITIVE_PORTS = {22: "SSH", 3389: "RDP", 3306: "MySQL", 5432: "PostgreSQL", 1433: "SQL Server", 6379: "Redis",
                   27017: "MongoDB", 9200: "OpenSearch", 11211: "Memcached"}


@dataclass
class OpenDoor:
    """
    A security group rule that lets anyone on the internet in: the group, what it opens in words ('SSH (port 22)',
    'every port'), the rule, and the interfaces using the group.
    """

    group: SecurityGroup
    opens: str
    rule: Rule
    used_by: list[Interface] = field(default_factory=list)


def rule_words(rule: Rule, way: str) -> str:
    """
    A rule in words, `way` being 'from' for one that lets traffic in and 'to' for one that lets it out: 'tcp 22 from
    0.0.0.0/0', 'every protocol to 0.0.0.0/0'.
    """
    protocol = "every protocol" if rule.protocol == ALL_PROTOCOLS else rule.protocol
    ports = f" {rule.from_port}" if rule.from_port == rule.to_port else f" {rule.from_port}-{rule.to_port}"
    if rule.protocol == ALL_PROTOCOLS:
        ports = ""
    ends = rule.cidrs + rule.ipv6_cidrs + rule.prefix_lists + rule.groups
    return f"{protocol}{ports} {way} {', '.join(ends) or 'nowhere'}"


def _from_world(rule: Rule) -> list[str]:
    return [cidr for cidr in rule.cidrs + rule.ipv6_cidrs if cidr in WORLD]


def _what_it_opens(rule: Rule) -> str:
    """
    The sensitive ports a rule opens, in words, '' when it opens none of them.
    """
    if rule.protocol == ALL_PROTOCOLS or (rule.from_port in (None, 0, -1) and rule.to_port in (None, 65535, -1)):
        return "every port"
    if rule.protocol not in ("tcp", "6"):
        return ""
    low, high = rule.from_port or 0, rule.to_port or 0
    named = [f"{name} (port {port})" for port, name in SENSITIVE_PORTS.items() if low <= port <= high]
    return ", ".join(named)


def open_doors(groups: list[SecurityGroup], interfaces: list[Interface]) -> list[OpenDoor]:
    """
    Every inbound rule that lets the internet reach a sensitive port or every port, with what uses its group.
    """
    found = []
    for group in groups:
        users = [i for i in interfaces if group.id in i.groups]
        for rule in group.inbound:
            opens = _what_it_opens(rule)
            if opens and _from_world(rule):
                found.append(OpenDoor(group, opens, rule, users))
    return found


def revoke_command(door: OpenDoor, region: str) -> str:
    """
    The command that takes the rule away (shown, never run).
    """
    rule = door.rule
    world = _from_world(rule)[0]
    ranges = "Ipv6Ranges=[{CidrIpv6=::/0}]" if world == "::/0" else "IpRanges=[{CidrIp=0.0.0.0/0}]"
    ports = "" if rule.protocol == ALL_PROTOCOLS else f",FromPort={rule.from_port},ToPort={rule.to_port}"
    return (f"aws ec2 revoke-security-group-ingress --group-id {door.group.id} "
            f"--ip-permissions 'IpProtocol={rule.protocol}{ports},{ranges}'{region_flag(region)}")


def egress_https(group: SecurityGroup) -> bool:
    """
    Whether a group lets HTTPS out to anywhere.
    """
    for rule in group.outbound:
        covers = rule.protocol == ALL_PROTOCOLS or (
            rule.protocol in ("tcp", "6") and (rule.from_port is None or (rule.from_port <= 443 <= (rule.to_port or 0))))
        if covers and any(cidr in WORLD for cidr in rule.cidrs):
            return True
    return False
