"""
Whether a function in a VPC can get out, worked out from what network() read: for each of its subnets, the route its
traffic to the internet takes (the subnet's route table, else the VPC's main one) and where that leads. A route to a
NAT gateway that sits in a subnet routed to an internet gateway gets out; a route straight to an internet gateway
doesn't, because Lambda gives a function no public address; no route at all reaches AWS only through the VPC's
endpoints. A call that can't get out doesn't fail: it waits until the function times out, so a subnet with no way out
reads as runs that hang now and then (Lambda spreads runs over the subnets). It also says whether the function's
security groups let HTTPS out, and when S3 or DynamoDB traffic pays the NAT gateway because no gateway endpoint takes
it. Pure: nothing here reads AWS, and the fixes are commands to copy.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _plural

from ..models import Egress, Function, NatGateway, NetworkFacts, Route, RouteTable, SecurityGroupInfo, VpcEndpoint
from .causes import Verdict
from .text import _cli, _region_flag

ANYWHERE = "0.0.0.0/0"
HTTPS_PORT = 443
ALL_PROTOCOLS = "-1"
GATEWAY_SERVICES = ("s3", "dynamodb")
SERVICE_NAMES = {"s3": "S3", "dynamodb": "DynamoDB"}
AVAILABLE = "available"
BLACKHOLE = "blackhole"

OK = "ok"
BROKEN = "broken"
COSTLY = "costly"
PRIVATE = "private"
UNKNOWN = "unknown"
STATE_TONES = {OK: "ok", BROKEN: "bad", COSTLY: "warn", PRIVATE: "", UNKNOWN: ""}

HTTPS_ANYWHERE = "anywhere"
HTTPS_LIMITED = "limited"
HTTPS_NONE = "none"


@dataclass
class SubnetPath:
    """
    One of a function's subnets and its way out: its zone, free addresses, route table, what its traffic to the
    internet goes through (`way_out`, in words), its state (ok, broken, costly, private, unknown) and tone, what that
    means for the function's runs, and the command that fixes it.
    """

    subnet: str
    zone: str
    free_ips: int | None
    route_table: str
    way_out: str
    state: str
    tone: str
    says: str
    fix: str = ""


@dataclass
class NetworkCheck:
    """
    A function's network in one look: its VPC, the verdict, each subnet's way out, the AWS services it reaches
    privately (the VPC's endpoints), whether its security groups let HTTPS out (`https`: anywhere, limited or none,
    with `egress` saying it and `egress_fix` the command when nothing gets out), how many zones it runs in, and the
    sections that couldn't be read.
    """

    vpc_id: str
    verdict: Verdict
    subnets: list[SubnetPath]
    endpoints: list[str]
    https: str
    egress: str
    egress_tone: str
    egress_fix: str
    zones: int
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class _Vpc:
    """
    What the rules below look things up in: the function, the VPC's route tables, NAT gateways and endpoints.
    """

    function: Function
    tables: list[RouteTable]
    nats: dict[str, NatGateway]
    endpoints: list[VpcEndpoint]
    nat_price: float
    vpc_id: str


def table_for(subnet: str, tables: list[RouteTable]) -> RouteTable | None:
    """
    The route table a subnet uses: the one it's associated with, else the VPC's main one.
    """
    for table in tables:
        if subnet in table.subnets:
            return table
    for table in tables:
        if table.is_main:
            return table
    return None


def default_route(table: RouteTable) -> Route | None:
    """
    The table's route for traffic to the internet (0.0.0.0/0), if it has one.
    """
    for route in table.routes:
        if route.destination == ANYWHERE:
            return route
    return None


def gateway_services(table: RouteTable, endpoints: list[VpcEndpoint]) -> list[str]:
    """
    The services a gateway endpoint carries for this route table ('s3', 'dynamodb').
    """
    found = []
    for endpoint in endpoints:
        serves = endpoint.kind == "Gateway" and endpoint.state == AVAILABLE and table.id in endpoint.route_tables
        if serves:
            found.append(endpoint.service)
    return found


def private_services(table: RouteTable | None, endpoints: list[VpcEndpoint]) -> list[str]:
    """
    The AWS services reachable from a subnet without the internet: its table's gateway endpoints and the VPC's
    interface endpoints, A to Z.
    """
    found = set(gateway_services(table, endpoints)) if table else set()
    for endpoint in endpoints:
        if endpoint.kind == "Interface" and endpoint.state == AVAILABLE:
            found.add(endpoint.service)
    return sorted(found)


def https_out(groups: list[SecurityGroupInfo]) -> str:
    """
    How far the security groups let HTTPS out: 'anywhere' (port 443 to 0.0.0.0/0), 'limited' (only to some
    addresses, prefix lists or groups) or 'none'.
    """
    reach = HTTPS_NONE
    for group in groups:
        for rule in group.egress:
            if not _covers_https(rule):
                continue
            if ANYWHERE in rule.cidrs:
                return HTTPS_ANYWHERE
            if rule.cidrs or rule.prefix_lists or rule.groups:
                reach = HTTPS_LIMITED
    return reach


def _covers_https(rule: Egress) -> bool:
    if rule.protocol == ALL_PROTOCOLS:
        return True
    if rule.protocol not in ("tcp", "6"):
        return False
    if rule.from_port is None or rule.to_port is None:
        return True
    return rule.from_port <= HTTPS_PORT <= rule.to_port


def _working_nat(vpc: _Vpc) -> str:
    for nat in vpc.nats.values():
        if nat.state == AVAILABLE and nat.is_public and _nat_problem(nat, vpc) == "":
            return nat.id
    return "<nat-gateway-id>"


def _nat_problem(nat: NatGateway, vpc: _Vpc) -> str:
    """
    Why a NAT gateway doesn't get traffic out ('' when it does): its state, being private, or sitting in a subnet
    with no route to an internet gateway.
    """
    if nat.state != AVAILABLE:
        return f"{nat.id} is {nat.state}"
    if not nat.is_public:
        return f"{nat.id} is a private NAT gateway, which reaches other networks but never the internet"
    table = table_for(nat.subnet, vpc.tables)
    route = default_route(table) if table else None
    if route is None or not route.target.startswith("igw-"):
        return f"{nat.id} sits in {nat.subnet}, which has no route to an internet gateway, so nothing it carries gets out"
    return ""


def _hangs() -> str:
    return "calls to the internet and AWS's public endpoints from there hang until the function times out"


def _replace_route(table: RouteTable, vpc: _Vpc) -> str:
    return (f"aws ec2 replace-route --route-table-id {table.id} --destination-cidr-block {ANYWHERE} "
            f"--nat-gateway-id {_working_nat(vpc)}{_region_flag(vpc.function)}")


def _blackhole_path(table: RouteTable, route: Route, vpc: _Vpc) -> tuple[str, str, str]:
    says = f"Its way out, {route.target}, is gone (the route is a blackhole), so {_hangs()}."
    return BROKEN, says, _replace_route(table, vpc)


def _internet_gateway_path(route: Route, vpc: _Vpc, good_subnets: list[str]) -> tuple[str, str, str]:
    says = (f"It routes straight to the internet gateway {route.target}, but Lambda gives a function no public "
            f"address, so that way is closed: {_hangs()}. Use private subnets routed through a NAT gateway.")
    fn = vpc.function
    subnets = ",".join(good_subnets) if good_subnets else "<private-subnet-ids>"
    groups = ",".join(fn.security_groups) or "<security-group-ids>"
    fix = (f"aws lambda update-function-configuration {_cli(fn)} "
           f"--vpc-config SubnetIds={subnets},SecurityGroupIds={groups}")
    return BROKEN, says, fix


def _nat_path(table: RouteTable, route: Route, vpc: _Vpc) -> tuple[str, str, str]:
    nat = vpc.nats.get(route.target)
    if nat is None:
        says = f"It routes to {route.target}, which isn't in the VPC any more, so {_hangs()}."
        return BROKEN, says, _replace_route(table, vpc)
    problem = _nat_problem(nat, vpc)
    if problem:
        return BROKEN, f"It routes to {nat.id}, but {problem}: {_hangs()}.", _nat_fix(table, nat, vpc)
    missing = [service for service in GATEWAY_SERVICES if service not in gateway_services(table, vpc.endpoints)]
    if "s3" not in missing:
        return OK, f"It gets out through {nat.id}, and reaches S3 through its gateway endpoint, free.", ""
    named = " and ".join(SERVICE_NAMES[service] for service in missing)
    says = (f"It gets out through {nat.id}, and so does what it sends to {named}, at ${vpc.nat_price:.3f} a GB: a "
            "gateway endpoint carries it free.")
    fix = (f"aws ec2 create-vpc-endpoint --vpc-id {vpc.vpc_id} --service-name "
           f"com.amazonaws.{vpc.function.region or '<region>'}.s3 --route-table-ids {table.id}"
           f"{_region_flag(vpc.function)}")
    return COSTLY, says, fix


def _nat_fix(table: RouteTable, nat: NatGateway, vpc: _Vpc) -> str:
    """
    The fix for a NAT gateway that doesn't get out: a route to an internet gateway for the subnet it sits in, when
    it's a working public one; else this subnet's route moved to one that works.
    """
    if nat.state != AVAILABLE or not nat.is_public:
        return _replace_route(table, vpc)
    nat_table = table_for(nat.subnet, vpc.tables)
    table_id = nat_table.id if nat_table else "<route-table-id>"
    return (f"aws ec2 create-route --route-table-id {table_id} --destination-cidr-block {ANYWHERE} "
            f"--gateway-id <internet-gateway-id>{_region_flag(vpc.function)}")


def _private_path(table: RouteTable, vpc: _Vpc, subnet: str) -> tuple[str, str, str]:
    services = private_services(table, vpc.endpoints)
    fn = vpc.function
    fix = (f"aws ec2 create-vpc-endpoint --vpc-id {vpc.vpc_id} --vpc-endpoint-type Interface --service-name "
           f"com.amazonaws.{fn.region or '<region>'}.<service> --subnet-ids {subnet} --private-dns-enabled"
           f"{_region_flag(fn)}")
    if not services:
        says = ("No route out, and the VPC has no endpoints: it reaches only what's inside the VPC, and every call to "
                "an AWS service hangs until the function times out.")
        return BROKEN, says, fix
    says = (f"No route out: it reaches AWS only through the VPC's endpoints ({', '.join(services)}), and a call to "
            "any other service hangs until the function times out.")
    return PRIVATE, says, fix


def _subnet_state(subnet: str, vpc: _Vpc, good_subnets: list[str]) -> tuple[str, str, str, str]:
    """
    A subnet's way out in words, its state, what it means and its fix.
    """
    table = table_for(subnet, vpc.tables)
    if table is None:
        return "-", UNKNOWN, "Its route table couldn't be found, so where its traffic goes isn't known.", ""
    route = default_route(table)
    if route is None:
        return "no route out", *_private_path(table, vpc, subnet)
    if route.state == BLACKHOLE:
        return f"{route.target} (gone)", *_blackhole_path(table, route, vpc)
    if route.target.startswith("igw-"):
        return f"internet gateway {route.target}", *_internet_gateway_path(route, vpc, good_subnets)
    if route.target.startswith("nat-"):
        return f"NAT gateway {route.target}", *_nat_path(table, route, vpc)
    says = (f"Its traffic out goes through {route.target}, which this check doesn't follow: the network behind it "
            "decides whether calls get out.")
    return route.target, UNKNOWN, says, ""


def _reaches_out(subnet: str, vpc: _Vpc) -> bool:
    table = table_for(subnet, vpc.tables)
    route = default_route(table) if table else None
    if route is None or route.state == BLACKHOLE or not route.target.startswith("nat-"):
        return False
    nat = vpc.nats.get(route.target)
    return nat is not None and _nat_problem(nat, vpc) == ""


def subnet_paths(facts: NetworkFacts, *, nat_price: float) -> list[SubnetPath]:
    """
    Each of the function's subnets and its way out, in the order the function names them.
    """
    nats = {nat.id: nat for nat in facts.nat_gateways}
    vpc = _Vpc(facts.function, facts.route_tables, nats, facts.endpoints, nat_price,
               facts.vpc_id or facts.function.vpc_id or "")
    infos = {subnet.id: subnet for subnet in facts.subnets}
    good = [subnet for subnet in facts.function.subnets if _reaches_out(subnet, vpc)]
    paths = []
    for subnet in facts.function.subnets:
        info = infos.get(subnet)
        table = table_for(subnet, vpc.tables)
        way_out, state, says, fix = _subnet_state(subnet, vpc, good)
        if "routes" in facts.errors:
            way_out, state, says, fix = "-", UNKNOWN, "The route tables couldn't be read.", ""
        paths.append(SubnetPath(
            subnet=subnet, zone=info.zone if info else "", free_ips=info.free_ips if info else None,
            route_table=table.id if table else "", way_out=way_out, state=state, tone=STATE_TONES[state],
            says=says, fix=fix,
        ))
    return paths


def _egress_words(groups: list[SecurityGroupInfo], reach: str, fn: Function) -> tuple[str, str, str]:
    """
    What the security groups let out, its tone and the command that opens HTTPS when nothing gets out.
    """
    names = ", ".join(group.id for group in groups) or "its security groups"
    if reach == HTTPS_ANYWHERE:
        return f"Its security groups ({names}) let it out on port 443 to anywhere.", "ok", ""
    if reach == HTTPS_LIMITED:
        return (f"Its security groups ({names}) let it out on port 443 only to some addresses: enough for what's "
                "inside the VPC and its endpoints, not for the internet."), "", ""
    fix = (f"aws ec2 authorize-security-group-egress --group-id {groups[0].id if groups else '<security-group-id>'} "
           f"--ip-permissions 'IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{{CidrIp={ANYWHERE}}}]'"
           f"{_region_flag(fn)}")
    return (f"Its security groups ({names}) let nothing out on port 443, so every HTTPS call, AWS's APIs included, "
            "hangs until the function times out."), "bad", fix


def network_verdict(paths: list[SubnetPath], reach: str, fn: Function) -> Verdict:
    """
    The network in one sentence: what can't get out first (the subnets with no way out, and what share of runs
    lands in them, since Lambda spreads runs over its subnets), then HTTPS shut by the security groups, then NAT
    charges a gateway endpoint would save, else that every subnet gets out.
    """
    broken = [path for path in paths if path.state == BROKEN]
    timeout = f"{fn.timeout:,} s" if fn.timeout else "its"
    if broken and len(broken) < len(paths):
        names = ", ".join(path.subnet for path in broken)
        return Verdict(f"{len(broken)} of its {len(paths)} subnets can't get out",
                       f"Runs that land in {names} (about {len(broken) / len(paths):.0%} of them) hang on any call "
                       f"outside the VPC until the {timeout} timeout, so it fails now and then, not always.", "bad")
    if broken:
        return Verdict("None of its subnets can get out",
                       f"Every call outside the VPC hangs until the {timeout} timeout.", "bad")
    if reach == HTTPS_NONE:
        return Verdict("Its security groups let no HTTPS out",
                       f"Every call to the internet or AWS's APIs hangs until the {timeout} timeout.", "bad")
    costly = [path for path in paths if path.state == COSTLY]
    if costly:
        return Verdict("It gets out, and pays the NAT gateway for S3",
                       f"{_plural(len(costly), 'subnet')} send S3 traffic through the NAT gateway; a gateway "
                       "endpoint would carry it free.", "warn")
    if paths and all(path.state == PRIVATE for path in paths):
        return Verdict("It runs with no way to the internet",
                       "It reaches AWS only through the VPC's endpoints, which is fine while it calls nothing else.",
                       "")
    if paths and all(path.state == OK for path in paths):
        return Verdict("Every subnet gets out", "Calls to the internet and AWS's APIs have a way out from each one.",
                       "ok")
    return Verdict("Some of its way out isn't known", "Part of the network goes where this check can't follow.", "")


def network_check(facts: NetworkFacts, *, nat_price: float) -> NetworkCheck:
    """
    A function's network checked: each subnet's way out, the services it reaches privately, its security groups'
    HTTPS, the zones it runs in and the verdict. `nat_price` is what a NAT gateway charges per GB.
    """
    fn = facts.function
    paths = subnet_paths(facts, nat_price=nat_price)
    reach = https_out(facts.security_groups) if "groups" not in facts.errors else HTTPS_LIMITED
    egress, egress_tone, egress_fix = _egress_words(facts.security_groups, reach, fn)
    if "groups" in facts.errors:
        egress, egress_tone, egress_fix = "Its security groups couldn't be read.", "", ""
    tables = {table.id: table for table in facts.route_tables}
    services: set[str] = set()
    for path in paths:
        services.update(private_services(tables.get(path.route_table), facts.endpoints))
    zones = {path.zone for path in paths if path.zone}
    return NetworkCheck(
        vpc_id=facts.vpc_id or fn.vpc_id or "", verdict=network_verdict(paths, reach, fn), subnets=paths, endpoints=sorted(services),
        https=reach, egress=egress, egress_tone=egress_tone, egress_fix=egress_fix, zones=len(zones),
        errors=dict(facts.errors),
    )
