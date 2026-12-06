"""
The blocks of VPCView's reports about one part of a VPC (subnets, routes, security groups, endpoints, what runs
inside) and the notes every report ends with, built from facts already read, so the web page's tabs draw the same.
"""

from __future__ import annotations

from typing import Any

from ..._kit.blocks import _Findings, _Note, _Title
from ..._kit.fmt import _plural

from ..analysis import open_doors, subnet_ways, things
from ..analysis.routing import BROKEN
from ..analyzer import permission_for
from ..models import VpcFacts
from .tables import (
    endpoints_table, groups_table, kinds_words, route_tables_table, routes_table, subnets_table, things_table,
    ways_table,
)

FEW_FREE_IPS = 16
_ABOUT_ENDPOINTS = ("gateway endpoint for", "private DNS off")
_ABOUT_GROUPS = ("lets anyone on the internet",)


def error_notes(facts: VpcFacts) -> list[Any]:
    """
    A note for each part of the VPC that couldn't be read, naming the permission it needs.
    """
    notes: list[Any] = []
    for section, code in facts.errors.items():
        notes.append(_Note(f"Its {section.replace('_', ' ')} couldn't be read ({code}): it needs "
                           f"{permission_for(section)}, and README lists every read-only permission.", "warn"))
    return notes


def _findings_about(findings: list[tuple[str, str]], words: tuple[str, ...]) -> list[tuple[str, str]]:
    return [pair for pair in findings if any(word in pair[1] for word in words)]


def subnets_blocks(facts: VpcFacts) -> list[Any]:
    """
    The subnets report: a line per subnet, those almost out of addresses named first.
    """
    ways = subnet_ways(facts)
    tight = [w for w in ways if w.residents and w.subnet.free_ips < FEW_FREE_IPS]
    blocks: list[Any] = [_Title(f"Subnets of {facts.vpc.label}",
                                f"{_plural(len(ways), 'subnet')} in {len({w.subnet.zone for w in ways})} zones")]
    if tight:
        blocks.append(_Note(f"{', '.join(w.subnet.label for w in tight)} {'is' if len(tight) == 1 else 'are'} almost "
                            "out of addresses: vpc_info() says how to add room.", "warn"))
    return blocks + [subnets_table(ways)] + error_notes(facts)


def routes_blocks(facts: VpcFacts) -> list[Any]:
    """
    The routes report: the route tables, each subnet's way out and every route.
    """
    blocks: list[Any] = [_Title(f"Routes of {facts.vpc.label}", _plural(len(facts.route_tables), "route table")),
                         route_tables_table(facts), ways_table(subnet_ways(facts)), routes_table(facts)]
    return blocks + error_notes(facts)


def groups_blocks(facts: VpcFacts, findings: list[tuple[str, str]]) -> list[Any]:
    """
    The security groups report: the rules open to the internet first, then a line per group.
    """
    doors = open_doors(facts.security_groups, facts.interfaces)
    blocks: list[Any] = [_Title(f"Security groups of {facts.vpc.label}", _plural(len(facts.security_groups), "group")),
                         _Findings(_findings_about(findings, _ABOUT_GROUPS),
                                   empty="No group lets the internet reach SSH, RDP or a database."),
                         groups_table(facts, doors)]
    return blocks + error_notes(facts)


def endpoints_blocks(facts: VpcFacts, findings: list[tuple[str, str]]) -> list[Any]:
    """
    The endpoints report: what's missing or half set up first, then a line per endpoint.
    """
    blocks: list[Any] = [_Title(f"Endpoints of {facts.vpc.label}", _plural(len(facts.endpoints), "endpoint")),
                         _Findings(_findings_about(findings, _ABOUT_ENDPOINTS),
                                   empty="Every endpoint is in use and answers its service's name.")]
    if facts.endpoints:
        blocks.append(endpoints_table(facts))
    return blocks + error_notes(facts)


def inside_blocks(facts: VpcFacts) -> list[Any]:
    """
    The report of what runs in the VPC, the subnets that can't get out named first.
    """
    found = things(facts)
    names = {subnet.id: subnet.label for subnet in facts.subnets}
    stuck = [w for w in subnet_ways(facts) if w.state == BROKEN and w.residents]
    blocks: list[Any] = [_Title(f"What runs in {facts.vpc.label}", kinds_words(found))]
    if stuck:
        blocks.append(_Note(f"{', '.join(w.subnet.label for w in stuck)} can't get out: vpc_info() says why and how "
                            "to fix it.", "warn"))
    blocks.append(things_table(found, names) if found else
                  _Note("Nothing runs here: no network interface but the VPC's own."))
    return blocks + error_notes(facts)
