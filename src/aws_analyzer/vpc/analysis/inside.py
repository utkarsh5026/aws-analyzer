"""
What runs in a VPC, pure: its network interfaces grouped by what they belong to (a Lambda function, an OpenSearch
domain, an instance...), each thing with the subnets it's in. NAT gateways' and endpoints' own interfaces are the
VPC's plumbing, not something running in it, so they're left out.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..helpers import INFRASTRUCTURE, KIND_WORDS
from ..models import Interface, VpcFacts

KIND_ORDER = list(KIND_WORDS)


@dataclass
class Thing:
    """
    One thing running in the VPC: its kind, its name ('' when AWS didn't say), how many interfaces it has and in which
    subnets, and its public addresses.
    """

    kind: str
    name: str
    interfaces: int
    subnets: list[str] = field(default_factory=list)
    public_ips: list[str] = field(default_factory=list)

    @property
    def label(self) -> str:
        """
        Its name, else what kind of thing it is.
        """
        return self.name or KIND_WORDS.get(self.kind, KIND_WORDS["other"])[0]


def _key(interface: Interface) -> tuple[str, str]:
    """
    What groups interfaces into one thing: its kind and owner, or the interface itself when no owner is known.
    """
    return interface.kind, interface.owner or interface.id


def things_in(interfaces: list[Interface]) -> list[Thing]:
    """
    The things these interfaces belong to, by kind (KIND_ORDER) and then name.
    """
    grouped: dict[tuple[str, str], Thing] = {}
    for interface in interfaces:
        if interface.kind in INFRASTRUCTURE:
            continue
        key = _key(interface)
        thing = grouped.setdefault(key, Thing(interface.kind, interface.owner, 0))
        thing.interfaces += 1
        if interface.subnet and interface.subnet not in thing.subnets:
            thing.subnets.append(interface.subnet)
        if interface.public_ip:
            thing.public_ips.append(interface.public_ip)
    order = {kind: index for index, kind in enumerate(KIND_ORDER)}
    return sorted(grouped.values(), key=lambda thing: (order.get(thing.kind, len(order)), thing.label))


def things(facts: VpcFacts) -> list[Thing]:
    """
    What runs in the VPC (see things_in).
    """
    return things_in(facts.interfaces)


def kind_counts(found: list[Thing]) -> dict[str, int]:
    """
    How many things of each kind, in KIND_ORDER.
    """
    counts: dict[str, int] = {}
    for thing in found:
        counts[thing.kind] = counts.get(thing.kind, 0) + 1
    return counts
