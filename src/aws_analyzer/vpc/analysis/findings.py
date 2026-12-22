"""
What's worth fixing in a VPC, pure: each finding a ("warn" | "info", message) pair, the message saying what's wrong,
why it matters (with its price when it has one) and the command that fixes it, to copy (nothing here runs one).
Warnings are what stops something working, wastes money or lets the internet in; notes are what's worth doing when
there's time.
"""

from __future__ import annotations

from ..._kit.fmt import HOURS_PER_MONTH, human_money
from ..helpers import region_flag
from ..models import Interface, VpcFacts
from .cost import nat_gb_a_month
from .inside import things_in
from .routing import BROKEN, OUT, SERVICE_NAMES, SubnetWay, nat_zones, nats_in_use
from .security import open_doors, revoke_command

FEW_FREE_IPS = 16
FEW_FREE_SHARE = 0.05
COSTLY_A_MONTH = 1.0
MOST_NAMED = 3


def names_of(interfaces: list[Interface]) -> str:
    """
    What these interfaces belong to, named: 'orders-etl and report-api', 'orders-etl, report-api and 3 more'.
    """
    labels = [thing.label for thing in things_in(interfaces)]
    if len(labels) > MOST_NAMED:
        labels = labels[:MOST_NAMED - 1] + [f"{len(labels) - MOST_NAMED + 1} more"]
    if len(labels) < 2:
        return "".join(labels)
    return f"{', '.join(labels[:-1])} and {labels[-1]}"


def lambda_shares(ways: list[SubnetWay]) -> dict[str, tuple[int, int]]:
    """
    For each Lambda function in the VPC: in how many of its subnets it can't get out, of how many it's in.
    """
    shares: dict[str, tuple[int, int]] = {}
    for way in ways:
        functions = {i.owner for i in way.residents if i.kind == "lambda" and i.owner}
        for function in functions:
            stuck, of = shares.get(function, (0, 0))
            shares[function] = (stuck + (way.state == BROKEN), of + 1)
    return shares


def _run_share_words(stuck: int, of: int) -> str:
    return "every run" if stuck == of else f"about {stuck} run{'s' if stuck > 1 else ''} in {of}"


def _lambda_words(way: SubnetWay, shares: dict[str, tuple[int, int]]) -> str:
    functions = sorted({i.owner for i in way.stranded if i.kind == "lambda" and i.owner})
    if not functions:
        return ""
    stuck, of = shares.get(functions[0], (1, 1))
    named = functions[0] if len(functions) == 1 else f"{functions[0]} and the others here"
    return (f" Lambda spreads a function's runs over its subnets, so {_run_share_words(stuck, of)} of {named} "
            "waits until its timeout.")


def stranded_findings(ways: list[SubnetWay]) -> list[tuple[str, str]]:
    """
    A warning for each subnet where something runs that can't get out, with what it means for Lambda's runs and
    the fix; a note for a broken subnet nothing runs in yet.
    """
    shares = lambda_shares(ways)
    found = []
    for way in ways:
        if way.state != BROKEN:
            continue
        if not way.residents:
            found.append(("info", f"{way.subnet.label} has no way out, though nothing runs there yet. {way.says} "
                                  f"Fix it before anything does: {way.fix}"))
            continue
        who = names_of(way.stranded or way.residents)
        found.append(("warn", f"{way.subnet.label} has no way out for {who}. {way.says}{_lambda_words(way, shares)} "
                              f"Route it through a NAT gateway: {way.fix}"))
    return found


def _gateway_endpoint_command(facts: VpcFacts, service: str, tables: list[str]) -> str:
    region = facts.region or "<region>"
    return (f"aws ec2 create-vpc-endpoint --vpc-id {facts.vpc.id} --service-name com.amazonaws.{region}.{service} "
            f"--route-table-ids {' '.join(tables)}{region_flag(facts.region)}")


def nat_data_monthly(facts: VpcFacts, prices: dict[str, float]) -> float | None:
    """
    What the NAT gateways' data costs a month, from the window read; None when CloudWatch couldn't be read.
    """
    gb = nat_gb_a_month(facts)
    return None if gb is None else gb * prices["nat_gb"]


def gateway_endpoint_findings(facts: VpcFacts, ways: list[SubnetWay], prices: dict[str, float]) -> list[tuple[str, str]]:
    """
    A finding when S3's or DynamoDB's traffic goes through a NAT gateway because no gateway endpoint takes it: free
    with one, at the NAT's price per GB without.
    """
    through_nat = [way for way in ways if way.state == OUT and way.pays_nat_for]
    used = [way for way in through_nat if way.residents] or through_nat
    if not used:
        return []
    services = [s for s in SERVICE_NAMES if any(s in way.pays_nat_for for way in used)]
    tables = sorted({way.table for way in used if way.table})
    monthly = nat_data_monthly(facts, prices)
    named = " and ".join(SERVICE_NAMES[s] for s in services)
    price = f"up to {human_money(monthly)}/month (all the NAT's data)" if monthly else \
        f"${prices['nat_gb']:.3f} a GB"
    commands = " and ".join(_gateway_endpoint_command(facts, s, tables) for s in services)
    level = "warn" if monthly is not None and monthly >= COSTLY_A_MONTH else "info"
    subnets = f"{len(used)} subnet{'s' if len(used) != 1 else ''}"
    return [(level, f"{named} traffic from {subnets} pays the NAT gateway, {price}: no gateway endpoint for {named} "
                    f"is on their route tables, and one carries it free. Add it: {commands}")]


def is_tight(way: SubnetWay) -> bool:
    """
    Whether something runs in the subnet and it's almost out of addresses.
    """
    subnet = way.subnet
    share = subnet.free_ips / subnet.size if subnet.size else 1.0
    return bool(way.residents) and (subnet.free_ips < FEW_FREE_IPS or share < FEW_FREE_SHARE)


def address_findings(facts: VpcFacts, ways: list[SubnetWay]) -> list[tuple[str, str]]:
    """
    A warning for each subnet where things run that's almost out of addresses.
    """
    found = []
    for way in ways:
        if not is_tight(way):
            continue
        subnet = way.subnet
        command = (f"aws ec2 create-subnet --vpc-id {facts.vpc.id} --availability-zone {subnet.zone} "
                   f"--cidr-block <a-free-range-of-{facts.vpc.cidr or 'the-vpc'}>{region_flag(facts.region)}")
        found.append(("warn", f"{subnet.label} has {subnet.free_ips:,} free addresses of {subnet.size:,}: "
                              f"{names_of(way.residents)} take one for each network interface they make, and a new one "
                              "fails once there are none (Lambda's runs then fail with EC2 ENI errors). Add a subnet "
                              f"in {subnet.zone or 'the same zone'} and give it to them: {command}"))
    return found


def nat_findings(facts: VpcFacts, ways: list[SubnetWay], prices: dict[str, float]) -> list[tuple[str, str]]:
    """
    A warning for a NAT gateway no route table uses (it costs by the hour all the same), and a note when subnets go
    out through a NAT gateway in another zone.
    """
    found = []
    used = nats_in_use(facts)
    hourly = human_money(HOURS_PER_MONTH * prices["nat_hour"])
    for nat in facts.nat_gateways:
        if nat.state == "available" and nat.id not in used:
            found.append(("warn", f"{nat.id} carries nothing and costs {hourly}/month: no route table sends traffic "
                                  "to it. Delete it once you're sure nothing needs it: aws ec2 delete-nat-gateway "
                                  f"--nat-gateway-id {nat.id}{region_flag(facts.region)}"))
    zones = nat_zones(facts)
    crossing = [w for w in ways if w.state == OUT and w.residents and w.nat_zone and w.nat_zone != w.subnet.zone]
    if crossing:
        far = sorted({w.subnet.zone for w in crossing})
        nat_zone = crossing[0].nat_zone
        nats = sorted(nat for nat, zone in zones.items() if zone == nat_zone)
        found.append(("info", f"Subnets in {', '.join(far)} go out through {nats[0] if nats else 'a NAT gateway'} in "
                              f"{nat_zone}: if {nat_zone} fails they lose their way out, and traffic between zones "
                              f"costs ${prices['cross_zone_gb']:.2f} a GB each way. A NAT gateway in each zone "
                              f"({hourly}/month each) keeps them apart: aws ec2 create-nat-gateway --subnet-id "
                              f"<a-public-subnet-in-{far[0]}> --allocation-id <elastic-ip-allocation-id>"
                              f"{region_flag(facts.region)}"))
    return found


def security_findings(facts: VpcFacts) -> list[tuple[str, str]]:
    """
    A warning for each security group rule that lets the internet reach a sensitive port, a note when nothing uses
    the group.
    """
    found = []
    for door in open_doors(facts.security_groups, facts.interfaces):
        group = door.group
        named = f"{group.id} ({group.name})" if group.name else group.id
        command = revoke_command(door, facts.region)
        if not door.used_by:
            found.append(("info", f"{named} lets anyone on the internet reach {door.opens}, though nothing uses it yet. "
                                  f"Take the rule away: {command}"))
            continue
        found.append(("warn", f"{named} lets anyone on the internet reach {door.opens}: {names_of(door.used_by)} "
                              f"use{'s' if len(things_in(door.used_by)) == 1 else ''} it. Take the rule away and let "
                              f"in only the addresses that need it: {command}"))
    return found


def endpoint_findings(facts: VpcFacts) -> list[tuple[str, str]]:
    """
    A note for each interface endpoint that doesn't answer its service's usual name, so calls still go round it.
    """
    found = []
    for endpoint in facts.endpoints:
        if endpoint.kind != "Interface" or endpoint.private_dns or endpoint.state != "available":
            continue
        host = f"{endpoint.service}.{facts.region or '<region>'}.amazonaws.com"
        found.append(("info", f"The {endpoint.service} endpoint {endpoint.id} has private DNS off: calls to {host} "
                              "don't use it and go out through the NAT gateway instead. Turn it on: aws ec2 "
                              f"modify-vpc-endpoint --vpc-endpoint-id {endpoint.id} --private-dns-enabled"
                              f"{region_flag(facts.region)}"))
    return found


def flow_log_findings(facts: VpcFacts) -> list[tuple[str, str]]:
    """
    A note when nothing records the VPC's traffic.
    """
    if "flow_logs" in facts.errors or any(log.status in ("ACTIVE", "") for log in facts.flow_logs):
        return []
    name = facts.vpc.name or facts.vpc.id
    return [("info", "No flow logs on the VPC: a call that timed out can't be traced to where it went. Record what's "
                     f"turned away at least: aws ec2 create-flow-logs --resource-type VPC --resource-ids {facts.vpc.id} "
                     f"--traffic-type REJECT --log-destination-type cloud-watch-logs --log-group-name /vpc/{name}/flow "
                     f"--deliver-logs-permission-arn <flow-logs-role-arn>{region_flag(facts.region)}")]


def vpc_findings(facts: VpcFacts, ways: list[SubnetWay], prices: dict[str, float]) -> list[tuple[str, str]]:
    """
    Every finding about the VPC, warnings first.
    """
    found = (stranded_findings(ways) + gateway_endpoint_findings(facts, ways, prices) + address_findings(facts, ways)
             + nat_findings(facts, ways, prices) + security_findings(facts) + endpoint_findings(facts)
             + flow_log_findings(facts))
    return sorted(found, key=lambda pair: pair[0] != "warn")
