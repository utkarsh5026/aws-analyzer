"""
What a VPC costs a month, pure, at the prices given (VPC_PRICES by default): its NAT gateways by the hour and by the
GB they carried in the window read (scaled to a month), its interface endpoints by the hour in each zone, and its
public IPv4 addresses by the hour. The VPC itself, its subnets, route tables, security groups and gateway endpoints
are free. Data between zones and through interface endpoints is billed too, but nothing here can count it, so it's
left out and said so.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.days import days_covered, last_days
from ..._kit.fmt import HOURS_PER_MONTH, _plural
from ..models import VpcFacts
from ..prices import DAYS_PER_MONTH, GB

LEFT_OUT = ("Data between zones ($0.01 a GB each way) and through interface endpoints ($0.01 a GB) is billed too, "
            "but can't be counted from here.")


@dataclass
class CostPart:
    """
    One part of the monthly cost: what it is, what it comes to a month and how that was worked out.
    """

    label: str
    monthly: float
    basis: str


def nat_gb_a_month(facts: VpcFacts) -> float | None:
    """
    How many GB the NAT gateways carry a month, from the window read; None when CloudWatch couldn't be read.
    """
    if "metrics" in facts.errors or not facts.nat_gateways:
        return None if "metrics" in facts.errors else 0.0
    carried = sum(facts.nat_bytes.values())
    return carried / GB * DAYS_PER_MONTH / days_covered(facts.days, facts.until)


def _nat_parts(facts: VpcFacts, prices: dict[str, float]) -> list[CostPart]:
    running = [nat for nat in facts.nat_gateways if nat.state in ("available", "pending")]
    if not running:
        return []
    hours = len(running) * HOURS_PER_MONTH * prices["nat_hour"]
    parts = [CostPart(f"NAT gateway hours ({len(running)})" if len(running) > 1 else "NAT gateway hours", hours,
                      f"{_plural(len(running), 'NAT gateway')} × {HOURS_PER_MONTH} hours × ${prices['nat_hour']:.3f}")]
    gb = nat_gb_a_month(facts)
    if gb is not None:
        parts.append(CostPart("NAT data", gb * prices["nat_gb"],
                              f"{gb:,.1f} GB a month (from {last_days(facts.days, facts.until)}) × ${prices['nat_gb']:.3f}"))
    return parts


def _endpoint_part(facts: VpcFacts, prices: dict[str, float]) -> list[CostPart]:
    interface_endpoints = [e for e in facts.endpoints if e.kind == "Interface" and e.state == "available"]
    zones = sum(max(len(e.subnets), 1) for e in interface_endpoints)
    if not zones:
        return []
    monthly = zones * HOURS_PER_MONTH * prices["endpoint_hour"]
    label = f"{_plural(len(interface_endpoints), 'interface endpoint')}"
    return [CostPart(label, monthly, f"{zones} endpoint-zone{'s' if zones != 1 else ''} × {HOURS_PER_MONTH} hours × "
                                     f"${prices['endpoint_hour']:.3f}")]


def _public_ip_part(facts: VpcFacts, prices: dict[str, float]) -> list[CostPart]:
    addresses = {i.public_ip for i in facts.interfaces if i.public_ip}
    if not addresses:
        return []
    monthly = len(addresses) * HOURS_PER_MONTH * prices["public_ipv4_hour"]
    label = "Public IPv4 addresses" if len(addresses) > 1 else "Public IPv4 address"
    return [CostPart(label, monthly, f"{len(addresses)} address{'es' if len(addresses) != 1 else ''} × {HOURS_PER_MONTH} hours × "
                                     f"${prices['public_ipv4_hour']:.3f}")]


def vpc_cost(facts: VpcFacts, prices: dict[str, float]) -> list[CostPart]:
    """
    What the VPC costs a month, by part, the dearest first.
    """
    parts = _nat_parts(facts, prices) + _endpoint_part(facts, prices) + _public_ip_part(facts, prices)
    return sorted(parts, key=lambda part: -part.monthly)


def monthly_total(parts: list[CostPart]) -> float:
    """
    The parts added up.
    """
    return sum(part.monthly for part in parts)


def nat_share(parts: list[CostPart]) -> float:
    """
    The NAT gateways' share of the whole (0 to 1).
    """
    whole = monthly_total(parts)
    nat = sum(part.monthly for part in parts if part.label.startswith("NAT"))
    return nat / whole if whole else 0.0

