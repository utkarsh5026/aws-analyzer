"""
What a VPC costs a month, from the price list: its NAT gateways (by the hour, and by the gigabyte when CloudWatch's
numbers were read), its public IPv4 addresses and its interface endpoints. Everything else in a VPC is free.
"""

from __future__ import annotations

from ..._kit.fmt import HOURS_PER_MONTH, human_size
from ..models import CostLine, NatGateway, Network, NatTraffic

DAYS_PER_MONTH = 30
GB = 1024 ** 3


def nat_data_monthly(traffic: NatTraffic, prices: dict[str, float]) -> float:
    """
    A NAT gateway's per-GB charge a month, scaled from the days read.
    """
    days = max(traffic.days, 1)
    return traffic.processed / GB * prices["nat_gb"] * DAYS_PER_MONTH / days


def _nat_lines(nat: NatGateway, traffic: NatTraffic | None, prices: dict[str, float]) -> list[CostLine]:
    hours = CostLine("NAT gateway hours", nat.id, prices["nat_hour"] * HOURS_PER_MONTH,
                     f"${prices['nat_hour']}/hour, whether or not anything goes through it")
    if traffic is None:
        return [hours]
    data = CostLine("NAT gateway data", nat.id, nat_data_monthly(traffic, prices),
                    f"{human_size(traffic.processed)} in {traffic.days} days, at ${prices['nat_gb']}/GB")
    return [hours, data]


def public_addresses(network: Network) -> int:
    """
    How many public IPv4 addresses the network pays for: those on its interfaces, and Elastic IPs on nothing.
    """
    on_interfaces = {i.public_ip for i in network.interfaces if i.public_ip}
    idle = {a.public_ip for a in network.addresses if a.is_idle}
    return len(on_interfaces | idle)


def network_costs(network: Network, prices: dict[str, float]) -> list[CostLine]:
    """
    Each part of what the network costs a month, largest first.
    """
    lines: list[CostLine] = []
    for nat in network.nat_gateways:
        if nat.state in ("available", "pending"):
            lines += _nat_lines(nat, network.nat_traffic.get(nat.id), prices)
    for endpoint in network.endpoints:
        if endpoint.kind == "Interface":
            zones = max(len(endpoint.subnet_ids), 1)
            lines.append(CostLine("Interface endpoint", endpoint.id,
                                  prices["endpoint_hour"] * HOURS_PER_MONTH * zones,
                                  f"{endpoint.service} in {zones} Availability Zone(s), at ${prices['endpoint_hour']}/hour each"))
    count = public_addresses(network)
    if count:
        lines.append(CostLine("Public IPv4 addresses", f"{count} address(es)",
                              count * prices["public_ipv4_hour"] * HOURS_PER_MONTH,
                              f"${prices['public_ipv4_hour']}/hour each, in use or idle"))
    return sorted(lines, key=lambda line: -line.monthly)


def monthly_total(lines: list[CostLine]) -> float:
    return sum(line.monthly for line in lines)
