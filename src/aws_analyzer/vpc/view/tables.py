"""
The tables VPCView's reports show: the region's VPCs, each subnet's way out, the route tables and their routes, the
security groups, the endpoints, what runs inside and the cost, each cell in words people read.
"""

from __future__ import annotations

from typing import Any

from ..._kit.blocks import _Table, _Tone
from ..._kit.fmt import human_money

from ..analysis import (
    STATE_WORDS, CostPart, OpenDoor, SubnetWay, Thing, kind_counts, monthly_total, table_for, things_in,
)
from ..helpers import count_words, kind_words
from ..models import Interface, Rule, VpcFacts, VpcList

ROUTE_STATES = {"active": "", "blackhole": "bad"}


def _things_words(counts: dict[str, int]) -> str:
    return ", ".join(count_words(kind, count) for kind, count in counts.items()) or "nothing"


def vpcs_table(listed: VpcList) -> _Table:
    """
    A line per VPC: its name, ID, range, subnets and zones, gateways and what runs in it.
    """
    rows = []
    for summary in listed.vpcs:
        vpc = summary.vpc
        name = f"{vpc.name or '(no name)'}{' (default)' if vpc.is_default else ''}"
        gateways = ", ".join(part for part in (
            f"{summary.nat_gateways} NAT" if summary.nat_gateways else "",
            "internet" if summary.has_internet_gateway else "") if part) or "none"
        rows.append([name, vpc.id, vpc.cidr, f"{summary.subnets} in {summary.zones} zones", gateways,
                     _things_words(summary.things)])
    return _Table(["VPC", "ID", "Range", "Subnets", "Gateways", "What runs in it"], rows)


def _residents_words(residents: list[Interface]) -> str:
    return ", ".join(thing.label for thing in things_in(residents)) or "-"


def _state_cell(way: SubnetWay) -> Any:
    words = STATE_WORDS.get(way.state, way.state)
    return _Tone(words, way.tone) if way.tone else words


def ways_table(ways: list[SubnetWay], *, title: str = "Where each subnet's internet traffic goes") -> _Table:
    """
    A line per subnet: its zone, its way out and whether it gets out, what runs there and what that means.
    """
    rows = [[way.subnet.zone, way.subnet.label, way.way or "-", _state_cell(way), _residents_words(way.residents),
             way.says] for way in ways]
    return _Table(["Zone", "Subnet", "Goes to", "Gets out?", "What runs there", "What it means"], rows, title=title,
                  prose_cols=(5,))


def _free_cell(way: SubnetWay) -> Any:
    subnet = way.subnet
    text = f"{subnet.free_ips:,} of {subnet.size:,}"
    tight = way.residents and (subnet.free_ips < 16 or (subnet.size and subnet.free_ips / subnet.size < 0.05))
    return _Tone(text, "warn") if tight else text


def subnets_table(ways: list[SubnetWay]) -> _Table:
    """
    A line per subnet: zone, name, ID, range, free addresses, route table, way out and what runs there.
    """
    rows = [[way.subnet.zone, way.subnet.name or "-", way.subnet.id, way.subnet.cidr, _free_cell(way),
             way.table or "-", _state_cell(way), _residents_words(way.residents)] for way in ways]
    bars = [1 - way.subnet.free_ips / way.subnet.size if way.subnet.size else 0.0 for way in ways]
    return _Table(["Zone", "Name", "Subnet", "Range", "Free addresses", "Route table", "Gets out?", "What runs there"],
                  rows, bars=bars, bar_label="Used")


def route_tables_table(facts: VpcFacts) -> _Table:
    """
    A line per route table: its name, whether it's the main one, the subnets that use it and its way out.
    """
    rows = []
    for table in facts.route_tables:
        users = [s.label for s in facts.subnets if table_for(s.id, facts.route_tables) is table]
        out = next((r for r in table.routes if r.destination == "0.0.0.0/0"), None)
        way = _Tone(f"{out.target} (gone)", "bad") if out and out.state == "blackhole" else (out.target if out else "none")
        rows.append([table.name or "-", table.id, "yes" if table.is_main else "", ", ".join(users) or "-", way])
    return _Table(["Name", "Route table", "Main", "Used by", "Internet traffic to"], rows, title="Route tables")


def routes_table(facts: VpcFacts) -> _Table:
    """
    Every route of every route table: where it sends what, and whether its target is still there.
    """
    rows = []
    for table in facts.route_tables:
        for route in table.routes:
            tone = ROUTE_STATES.get(route.state, "")
            state = _Tone("gone (blackhole)", tone) if tone else (route.state or "active")
            rows.append([table.name or table.id, route.destination, route.target or "-", state])
    return _Table(["Route table", "Destination", "Target", "State"], rows, title="Routes", collapsed=True)


def _rule_words(rule: Rule) -> str:
    protocol = "every protocol" if rule.protocol == "-1" else rule.protocol
    ports = "" if rule.protocol == "-1" else (
        f" {rule.from_port}" if rule.from_port == rule.to_port else f" {rule.from_port}-{rule.to_port}")
    sources = rule.cidrs + rule.ipv6_cidrs + rule.prefix_lists + rule.groups
    return f"{protocol}{ports} from {', '.join(sources) or 'nowhere'}"


def groups_table(facts: VpcFacts, doors: list[OpenDoor]) -> _Table:
    """
    A line per security group: what it lets in and out, and what uses it.
    """
    open_groups = {door.group.id for door in doors}
    rows = []
    for group in facts.security_groups:
        users = [i for i in facts.interfaces if group.id in i.groups]
        inbound = "; ".join(_rule_words(rule) for rule in group.inbound) or "nothing"
        cell = _Tone(inbound, "bad" if users else "warn") if group.id in open_groups else inbound
        outbound = "; ".join(_rule_words(rule) for rule in group.outbound) or "nothing"
        rows.append([group.name, group.id, cell, outbound, _residents_words(users) if users else "unused"])
    return _Table(["Name", "Group", "Lets in", "Lets out", "Used by"], rows, prose_cols=())


def endpoints_table(facts: VpcFacts) -> _Table:
    """
    A line per endpoint: its service, kind, state, where it is and whether it answers the service's usual name.
    """
    rows = []
    for endpoint in facts.endpoints:
        where = (f"{len(endpoint.route_tables)} route tables" if endpoint.kind == "Gateway"
                 else f"{len(endpoint.subnets)} subnets")
        dns = "-" if endpoint.kind == "Gateway" else ("on" if endpoint.private_dns else _Tone("off", "warn"))
        rows.append([endpoint.service, endpoint.kind, endpoint.state, where, dns, endpoint.id])
    return _Table(["Service", "Kind", "State", "Where", "Private DNS", "Endpoint"], rows)


def things_table(found: list[Thing], subnets: dict[str, str]) -> _Table:
    """
    A line per thing running in the VPC: its kind, name, interfaces, subnets and public addresses.
    """
    rows = [[kind_words(thing.kind), thing.label, f"{thing.interfaces:,}",
             ", ".join(subnets.get(s, s) for s in thing.subnets) or "-", ", ".join(thing.public_ips) or "-"]
            for thing in found]
    return _Table(["Kind", "Name", "Interfaces", "Subnets", "Public addresses"], rows)


def cost_table(parts: list[CostPart]) -> _Table:
    """
    The monthly cost by part, the dearest first, and how each was worked out.
    """
    whole = monthly_total(parts)
    rows = [[part.label, human_money(part.monthly), part.basis] for part in parts]
    bars = [part.monthly / whole if whole else 0.0 for part in parts]
    return _Table(["Part", "A month", "How"], rows, title="What it costs", bars=bars, sortable=False)


def kinds_words(found: list[Thing]) -> str:
    """
    '2 Lambda functions, 1 OpenSearch domain'.
    """
    return _things_words(kind_counts(found))

