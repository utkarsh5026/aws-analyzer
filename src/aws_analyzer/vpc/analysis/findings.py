"""
What needs attention in a network, as ("warn" | "info", message) pairs, each saying what's wrong, what it costs or
risks, and the command that fixes it: NAT gateways that carry nothing or carry S3 traffic a free endpoint would,
Elastic IPs on nothing, subnets running out of addresses, ports open to the whole internet, routes to nothing,
and a path that doesn't connect.
"""

from __future__ import annotations

from ..._kit.fmt import HOURS_PER_MONTH, _plural, human_money, human_size
from ..helpers import EVERYWHERE, EVERYWHERE_V6, GATEWAY_SERVICES, RISKY_PORTS, label, port_words
from ..models import Exposure, Network, Path, Reach, SecurityGroup, SgRule, Vpc
from .commands import (
    delete_interface_command, delete_nat_command, flow_logs_command, gateway_endpoint_command, private_dns_command,
    release_address_command, revoke_ingress_command,
)
from .cost import nat_data_monthly
from .routing import default_route

IDLE_NAT_BYTES = 1024 ** 2
FULL_SUBNET_SHARE = 0.9
FEW_FREE_ADDRESSES = 8
MOST_EXPOSURES = 5

Finding = tuple[str, str]


def _nat_idle(network: Network, prices: dict[str, float]) -> list[Finding]:
    findings: list[Finding] = []
    monthly = human_money(prices["nat_hour"] * HOURS_PER_MONTH)
    for nat in network.nat_gateways:
        traffic = network.nat_traffic.get(nat.id)
        if nat.state != "available" or traffic is None or traffic.processed >= IDLE_NAT_BYTES:
            continue
        findings.append(("warn", f"NAT gateway {label(nat.id, nat.name)} carried almost nothing in "
                                 f"{_plural(traffic.days, 'day')} ({human_size(traffic.processed)}): it costs "
                                 f"{monthly}/month just to exist. If nothing needs it, delete it "
                                 f"({delete_nat_command(nat.id)})."))
    return findings


def _tables_through_nat(network: Network, vpc: Vpc) -> list[str]:
    tables = []
    for table in network.route_tables:
        route = default_route(table)
        if table.vpc_id == vpc.id and route is not None and route.target_kind == "nat":
            tables.append(table.id)
    return tables


def _missing_gateway_endpoints(network: Network, vpc: Vpc, tables: list[str]) -> list[str]:
    covered = {e.service for e in network.endpoints if e.vpc_id == vpc.id and e.kind == "Gateway"
               and set(tables) <= set(e.route_table_ids)}
    return [service for service in sorted(GATEWAY_SERVICES) if service not in covered]


def _nat_without_endpoints(network: Network, prices: dict[str, float]) -> list[Finding]:
    """
    VPCs whose traffic to S3 or DynamoDB goes through a NAT gateway, paying per GB, where a gateway endpoint is free.
    """
    findings: list[Finding] = []
    for vpc in network.vpcs:
        tables = _tables_through_nat(network, vpc)
        missing = _missing_gateway_endpoints(network, vpc, tables) if tables else []
        if not missing:
            continue
        nats = [n for n in network.nat_gateways if n.vpc_id == vpc.id and n.id in network.nat_traffic]
        spent = sum(nat_data_monthly(network.nat_traffic[n.id], prices) for n in nats)
        cost = f" (its NAT gateways process {human_money(spent)}/month of data)" if spent >= 1 else ""
        names = " and ".join(s.upper() if s == "s3" else "DynamoDB" for s in missing)
        command = gateway_endpoint_command(vpc.id, network.region, missing[0], tables)
        findings.append(("warn", f"{names} traffic from {label(vpc.id, vpc.name)} goes through a NAT gateway at "
                                 f"${prices['nat_gb']} per GB{cost}: a gateway endpoint is free and takes it off the "
                                 f"NAT gateway ({command})."))
    return findings


def _nat_broken(network: Network) -> list[Finding]:
    findings: list[Finding] = []
    for nat in network.nat_gateways:
        if nat.state == "failed":
            findings.append(("warn", f"NAT gateway {label(nat.id, nat.name)} failed: subnets whose route points at it "
                                     "can't reach the internet. Make a new one and point the routes at it."))
            continue
        table = network.route_table_for(nat.subnet_id)
        route = default_route(table) if table else None
        is_stranded = nat.state == "available" and nat.connectivity == "public" and (
            route is None or route.target_kind != "internet gateway")
        if is_stranded:
            findings.append(("warn", f"NAT gateway {label(nat.id, nat.name)} sits in {nat.subnet_id}, which has no "
                                     "route to an internet gateway: nothing that goes through it reaches the "
                                     "internet. Put NAT gateways in public subnets (see reach)."))
    return findings


def _idle_addresses(network: Network, prices: dict[str, float]) -> list[Finding]:
    idle = [a for a in network.addresses if a.is_idle]
    if not idle:
        return []
    monthly = human_money(len(idle) * prices["public_ipv4_hour"] * HOURS_PER_MONTH)
    addresses = ", ".join(a.public_ip for a in idle[:3]) + (" ..." if len(idle) > 3 else "")
    return [("warn", f"{_plural(len(idle), 'Elastic IP')} on nothing ({addresses}), costing {monthly}/month: "
                     f"release the ones nothing needs ({release_address_command(idle[0].allocation_id)}).")]


def _leftover_interfaces(network: Network) -> list[Finding]:
    gateways = {n.interface_id for n in network.nat_gateways}
    gateways |= {i for e in network.endpoints for i in e.interface_ids}
    left = [i for i in network.interfaces if i.status == "available" and i.kind in ("interface", "lambda", "")
            and i.id not in gateways]
    if not left:
        return []
    first = left[0]
    what = f" ('{first.description}')" if first.description else ""
    return [("info", f"{_plural(len(left), 'network interface')} attached to nothing{what}: they hold addresses in "
                     f"their subnets. Delete those nothing uses ({delete_interface_command(first.id)}).")]


def _full_subnets(network: Network) -> list[Finding]:
    findings: list[Finding] = []
    for subnet in network.subnets:
        is_nearly_full = subnet.size and (subnet.used_share >= FULL_SUBNET_SHARE
                                          or subnet.free_ips < FEW_FREE_ADDRESSES)
        if is_nearly_full:
            findings.append(("warn", f"Subnet {label(subnet.id, subnet.name)} has {subnet.free_ips:,} of "
                                     f"{subnet.size:,} addresses free: Lambda functions, notebooks and endpoints each "
                                     "need one, and fail to start once it runs out. A subnet's range can't grow: add a "
                                     "bigger subnet and move them to it."))
    return findings


def _blackholes(network: Network) -> list[Finding]:
    findings: list[Finding] = []
    for table in network.route_tables:
        for route in table.routes:
            if route.state == "blackhole":
                findings.append(("warn", f"Route table {table.id} sends {route.destination} to {route.target}, which "
                                         "no longer exists: that traffic is dropped (aws ec2 delete-route "
                                         f"--route-table-id {table.id} --destination-cidr-block {route.destination})."))
    return findings


def _endpoint_notes(network: Network) -> list[Finding]:
    findings: list[Finding] = []
    for endpoint in network.endpoints:
        if endpoint.state.lower() not in ("available", "pending"):
            findings.append(("warn", f"Endpoint {endpoint.id} for {endpoint.service} is {endpoint.state}: calls that "
                                     "should go through it fail or go the long way."))
        elif endpoint.kind == "Interface" and not endpoint.private_dns:
            findings.append(("info", f"Endpoint {endpoint.id} for {endpoint.service} has private DNS off, so the SDK "
                                     "still calls the public address unless you pass endpoint_url "
                                     f"({private_dns_command(endpoint.id)})."))
    return findings


def _flow_logs(network: Network) -> list[Finding]:
    logged = {f.resource_id for f in network.flow_logs}
    bare = [v for v in network.vpcs if v.id not in logged and not v.is_default
            and any(s.vpc_id == v.id for s in network.subnets)]
    if not bare or "flow logs" in network.errors:
        return []
    names = ", ".join(v.id for v in bare[:3])
    return [("info", f"No flow logs on {names}: a refused connection leaves no trace to look at. Logging only "
                     f"rejected traffic costs little ({flow_logs_command(bare[0].id)}).")]


def _is_open_to_all(rule: SgRule) -> bool:
    return rule.peer_kind == "cidr" and rule.peer in (EVERYWHERE, EVERYWHERE_V6)


def _is_risky(rule: SgRule) -> bool:
    if rule.from_port is None:
        return True
    return any(rule.from_port <= port <= (rule.to_port or rule.from_port) for port in RISKY_PORTS)


def exposures(network: Network) -> list[Exposure]:
    """
    Every inbound rule open to the whole internet, risky ports (SSH, databases, Jupyter, every port) first, then the
    groups most in use.
    """
    in_use: dict[str, int] = {}
    for interface in network.interfaces:
        for group_id in interface.group_ids:
            in_use[group_id] = in_use.get(group_id, 0) + 1
    found = [Exposure(group, rule, port_words(rule.protocol, rule.from_port, rule.to_port), _is_risky(rule),
                      in_use.get(group.id, 0))
             for group in network.security_groups for rule in group.inbound if _is_open_to_all(rule)]
    return sorted(found, key=lambda e: (not e.risky, -e.in_use, e.group.id))


def _exposure_message(group: SecurityGroup, exposure: Exposure) -> str:
    rule = exposure.rule
    used = f", on {_plural(exposure.in_use, 'interface')}" if exposure.in_use else " (on nothing yet)"
    command = revoke_ingress_command(group.id, protocol=rule.protocol, from_port=rule.from_port,
                                     to_port=rule.to_port, cidr=rule.peer)
    return (f"Security group {label(group.id, group.name)} lets {exposure.ports} in from anywhere ({rule.peer}){used}: "
            f"anyone on the internet can try it. Narrow it to the addresses that need it ({command}).")


def exposure_findings(found: list[Exposure]) -> list[Finding]:
    risky = [e for e in found if e.risky]
    findings: list[Finding] = [("warn", _exposure_message(e.group, e)) for e in risky[:MOST_EXPOSURES]]
    if len(risky) > MOST_EXPOSURES:
        findings.append(("warn", f"{_plural(len(risky) - MOST_EXPOSURES, 'more risky rule')} open to the internet "
                                 "(see open_ports)."))
    return findings


def network_findings(network: Network, prices: dict[str, float]) -> list[Finding]:
    """
    Everything in the network worth acting on, warnings first.
    """
    findings = (_nat_broken(network) + _nat_idle(network, prices) + _nat_without_endpoints(network, prices)
                + _idle_addresses(network, prices) + _full_subnets(network) + _blackholes(network)
                + exposure_findings(exposures(network)) + _endpoint_notes(network) + _leftover_interfaces(network)
                + _flow_logs(network))
    return sorted(findings, key=lambda f: f[0] != "warn")


def _one_line(fix: str) -> str:
    return fix.splitlines()[0] if fix else ""


def _path_message(path: Path) -> str:
    stopped = path.stopped_at
    if stopped is None:
        return ""
    fix = _one_line(stopped.fix)
    return stopped.says.rstrip(".") + (f" ({fix})." if fix else ".")


def reach_findings(reach: Reach, prices: dict[str, float]) -> list[Finding]:
    """
    What stops the connection (once per cause, with its fix), a source that connects from some subnets only, and a
    path to S3 or DynamoDB that pays NAT prices.
    """
    findings: list[Finding] = []
    seen: set[str] = set()
    for path in reach.paths:
        message = _path_message(path)
        if message and message not in seen:
            seen.add(message)
            findings.append(("warn", message))
    if reach.answer == "partly":
        good = [p.subnet_id for p in reach.paths if p.verdict == "ok"]
        bad = [p.subnet_id for p in reach.paths if p.verdict != "ok"]
        findings.insert(0, ("warn", f"It connects from {', '.join(good)} but not from {', '.join(bad)}: a Lambda "
                                    "function or notebook uses one of its subnets at a time, so it works some of the "
                                    "time and times out the rest. Fix the path from the failing subnets."))
    via_nat = any(p.verdict == "ok" and p.via.startswith("NAT") for p in reach.paths)
    if via_nat and reach.destination.service in GATEWAY_SERVICES:
        findings.append(("info", f"It reaches {reach.destination.service} through a NAT gateway, at "
                                 f"${prices['nat_gb']} per GB: a gateway endpoint is free (see vpc_info)."))
    return findings
