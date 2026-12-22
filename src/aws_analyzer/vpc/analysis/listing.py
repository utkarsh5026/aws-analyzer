"""
What a list of VPCs says about each one, from everything worked out about it (a VpcOverview): its status in a word or
two with why, the warning it leads with, a note on what its bill is made of, and where it goes in a "problems first"
order. Pure: the web page's VPC list draws from it, as API Gateway's API list draws from apigateway/analysis/listing.py.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.fmt import _plural
from .cost import nat_share
from .findings import is_tight
from .overview import VpcOverview
from .routing import BROKEN, nats_in_use
from .security import open_doors

_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}
_MOST_OF_THE_BILL = 0.5
_NEEDED_TO_JUDGE = {"subnets": "subnets", "routes": "route tables", "interfaces": "network interfaces"}


@dataclass
class VpcStatus:
    """
    A VPC's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok' or 'idle') and why, in
    a few words.
    """

    label: str
    tone: str
    why: str


def _unread_words(overview: VpcOverview) -> str:
    unread = [words for section, words in _NEEDED_TO_JUDGE.items() if section in overview.facts.errors]
    return f"its {unread[0]} couldn't be read" if unread else ""


def _way_out_status(overview: VpcOverview) -> VpcStatus | None:
    broken = [way for way in overview.ways if way.state == BROKEN and way.residents]
    if not broken:
        return None
    of = overview.numbers.private_subnets
    return VpcStatus("Can't get out", "bad", f"from {len(broken)} of {_plural(of, 'private subnet')}")


def _open_status(overview: VpcOverview) -> VpcStatus | None:
    facts = overview.facts
    doors = [door for door in open_doors(facts.security_groups, facts.interfaces) if door.used_by]
    return VpcStatus("Open to the internet", "bad", f"{doors[0].opens} from anywhere") if doors else None


def _addresses_status(overview: VpcOverview) -> VpcStatus | None:
    tight = [way.subnet for way in overview.ways if is_tight(way)]
    if not tight:
        return None
    fewest = min(tight, key=lambda subnet: subnet.free_ips)
    return VpcStatus("Low on addresses", "warn", f"{fewest.free_ips:,} free in {fewest.label}")


def _idle_nat_status(overview: VpcOverview) -> VpcStatus | None:
    facts = overview.facts
    if "routes" in facts.errors:
        return None
    used = nats_in_use(facts)
    idle = [nat for nat in facts.nat_gateways if nat.state == "available" and nat.id not in used]
    return VpcStatus("Idle NAT gateway", "warn", "billed by the hour, carries nothing") if idle else None


def vpc_status(overview: VpcOverview) -> VpcStatus:
    """
    What a VPC's line says about it, the worst first: couldn't be read, something in it can't get out, open to the
    internet, low on addresses, an idle NAT gateway, another warning, nothing in it, else healthy.
    """
    unread = _unread_words(overview)
    if unread:
        return VpcStatus("Not known", "warn", unread)
    for check in (_way_out_status, _open_status, _addresses_status, _idle_nat_status):
        status = check(overview)
        if status is not None:
            return status
    warnings = sum(level == "warn" for level, _ in overview.findings)
    if warnings:
        return VpcStatus("Worth fixing", "warn", _plural(warnings, "thing"))
    if not overview.things:
        return VpcStatus("Empty", "idle", "nothing runs in it")
    return VpcStatus("Healthy", "ok", "")


def leading_warning(found: list[tuple[str, str]]) -> str:
    """
    The warning a VPC's line leads with: its first, or '' when it has none.
    """
    return next((message for level, message in found if level == "warn"), "")


def list_cost_note(overview: VpcOverview) -> str:
    """
    'mostly NAT' when the NAT gateways are over half of what the VPC costs, '' otherwise.
    """
    return "mostly NAT" if nat_share(overview.cost) > _MOST_OF_THE_BILL else ""


def problem_rank(status: VpcStatus, overview: VpcOverview) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a VPC: by its status's tone, then the most subnets that can't get out,
    warnings and things running in it, the region's default VPC last among equals.
    """
    numbers = overview.numbers
    broken = sum(way.state == BROKEN and bool(way.residents) for way in overview.ways)
    warnings = sum(level == "warn" for level, _ in overview.findings)
    return (_TONE_RANKS.get(status.tone, 0), broken, warnings, numbers.things, int(not overview.facts.vpc.is_default))
