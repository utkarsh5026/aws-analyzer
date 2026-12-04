"""
What security groups and network ACLs let through, for one connection: a protocol and port to or from a range (or
a prefix list, or a security group). Pure: the rules come from the models.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..helpers import ALL_PROTOCOLS, EPHEMERAL_PORTS, EVERYWHERE, covers, port_words
from ..models import AclEntry, NetworkAcl, SecurityGroup, SgRule

_PROTOCOL_NUMBERS = {"tcp": "6", "udp": "17", "icmp": "1"}
_RETURN_PORTS = (EPHEMERAL_PORTS[0], 32768, EPHEMERAL_PORTS[1])
_IMPLICIT_DENY = AclEntry(number=32767, egress=True, protocol=ALL_PROTOCOLS, from_port=None, to_port=None,
                          cidr=EVERYWHERE, allow=False)


@dataclass(frozen=True)
class Peer:
    """
    The other end of a connection as rules see it: its address ranges, the prefix list it's in (S3 and DynamoDB's
    public ranges), and its security groups (an interface endpoint's).
    """

    cidrs: tuple[str, ...] = (EVERYWHERE,)
    prefix_list: str = ""
    group_ids: tuple[str, ...] = field(default_factory=tuple)


def _protocol_matches(rule_protocol: str, protocol: str) -> bool:
    if rule_protocol == ALL_PROTOCOLS:
        return True
    return _PROTOCOL_NUMBERS.get(rule_protocol, rule_protocol) == _PROTOCOL_NUMBERS.get(protocol, protocol)


def _port_matches(from_port: int | None, to_port: int | None, port: int) -> bool:
    if from_port is None or from_port == -1:
        return True
    return from_port <= port <= (to_port if to_port is not None else from_port)


def _peer_matches(rule: SgRule, peer: Peer) -> bool:
    if rule.peer_kind == "group":
        return rule.peer in peer.group_ids
    if rule.peer_kind == "prefix list":
        return bool(peer.prefix_list) and rule.peer == peer.prefix_list
    return all(covers(rule.peer, cidr) for cidr in peer.cidrs)


def rule_allows(rule: SgRule, peer: Peer, *, protocol: str, port: int) -> bool:
    """
    Whether one security group rule lets this protocol and port through to or from `peer`.
    """
    return (_protocol_matches(rule.protocol, protocol) and _port_matches(rule.from_port, rule.to_port, port)
            and _peer_matches(rule, peer))


def groups_allow(groups: list[SecurityGroup], peer: Peer, *, outbound: bool, protocol: str,
                 port: int) -> tuple[SecurityGroup, SgRule] | None:
    """
    The first group and rule that let the connection through (any of an interface's groups is enough), or None.
    """
    for group in groups:
        for rule in group.outbound if outbound else group.inbound:
            if rule_allows(rule, peer, protocol=protocol, port=port):
                return group, rule
    return None


def _entry_matches(entry: AclEntry, cidr: str, protocol: str, port: int) -> bool:
    return (_protocol_matches(entry.protocol, protocol) and _port_matches(entry.from_port, entry.to_port, port)
            and covers(entry.cidr, cidr))


def acl_decides(acl: NetworkAcl, *, egress: bool, cidr: str, protocol: str, port: int) -> AclEntry | None:
    """
    The line of a network ACL that decides a packet: the lowest-numbered one that matches it (None when nothing
    does, which AWS treats as a deny).
    """
    for entry in acl.entries:
        if entry.egress == egress and _entry_matches(entry, cidr, protocol, port):
            return entry
    return None


def acl_allows_out(acl: NetworkAcl, *, cidr: str, protocol: str, port: int) -> AclEntry | None:
    """
    The line that stops a connection leaving a subnet, or None when it gets out.
    """
    entry = acl_decides(acl, egress=True, cidr=cidr, protocol=protocol, port=port)
    return None if entry is not None and entry.allow else entry or _IMPLICIT_DENY


def acl_lets_answers_in(acl: NetworkAcl, *, cidr: str, protocol: str) -> AclEntry | None:
    """
    The line that stops the answers coming back in (they come to a port from 1024 to 65535), or None when they get
    in. Network ACLs are stateless, so this needs a line of its own.
    """
    for port in _RETURN_PORTS:
        entry = acl_decides(acl, egress=False, cidr=cidr, protocol=protocol, port=port)
        if entry is None or not entry.allow:
            return entry or _IMPLICIT_DENY
    return None


def rule_words(rule: SgRule, *, outbound: bool = False) -> str:
    """
    A security group rule in words: 'SSH (22) from 0.0.0.0/0', 'every port to sg-0abc'.
    """
    direction = "to" if outbound else "from"
    return f"{port_words(rule.protocol, rule.from_port, rule.to_port)} {direction} {rule.peer}"
