"""
Where each subnet's traffic to the internet goes, pure: its route table (its own, else the VPC's main one), that
table's 0.0.0.0/0 route and what's behind it. A route to a working public NAT gateway gets out. A route to an internet
gateway gets out only for what has a public address of its own: Lambda never gives a function one, so a function there
can't get out, and nor can an instance without one. A subnet with no route out reaches AWS only through the VPC's
endpoints. A call that can't get out doesn't fail: it waits until it times out, so a subnet with no way out reads as
calls that hang now and then. The fixes are commands to copy; nothing here reads or changes AWS.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..helpers import INFRASTRUCTURE, NEEDS_A_WAY_OUT, region_flag
from ..models import Endpoint, Interface, NatGateway, Route, RouteTable, Subnet, VpcFacts

ANYWHERE = "0.0.0.0/0"
AVAILABLE = "available"
BLACKHOLE = "blackhole"
GATEWAY_SERVICES = ("s3", "dynamodb")
SERVICE_NAMES = {"s3": "S3", "dynamodb": "DynamoDB"}

OUT = "out"
PUBLIC = "public"
BROKEN = "broken"
PRIVATE = "private"
ELSEWHERE = "elsewhere"
UNKNOWN = "unknown"

STATE_WORDS = {OUT: "gets out", PUBLIC: "public", BROKEN: "can't get out", PRIVATE: "endpoints only",
               ELSEWHERE: "not followed", UNKNOWN: "not known"}


@dataclass
class SubnetWay:
    """
    One subnet and its way out: its route table, what its internet traffic goes to (`target`: a NAT gateway's or
    internet gateway's ID, '' for none) and that in words (`way`), its state (OUT, PUBLIC, BROKEN, PRIVATE, ELSEWHERE,
    UNKNOWN) and tone, what that means (`says`) and the commands that fix it (`fix`, '' when nothing needs fixing).
    `residents` are the interfaces of what runs in it (NAT gateways' and endpoints' own left out), `stranded` those of
    them that can't get out (no public address in a public subnet, or any in a broken one), and `pays_nat_for` the
    services (S3, DynamoDB) whose traffic goes through a NAT gateway because no gateway endpoint takes it.
    """

    subnet: Subnet
    table: str
    target: str
    way: str
    state: str
    tone: str
    says: str
    fix: str = ""
    residents: list[Interface] = field(default_factory=list)
    stranded: list[Interface] = field(default_factory=list)
    pays_nat_for: list[str] = field(default_factory=list)
    nat_zone: str = ""


@dataclass
class _Network:
    """
    What the rules look things up in.
    """

    facts: VpcFacts
    tables: list[RouteTable]
    nats: dict[str, NatGateway]
    subnets: dict[str, Subnet]
    endpoints: list[Endpoint]

    @property
    def vpc_id(self) -> str:
        return self.facts.vpc.id

    @property
    def region(self) -> str:
        return self.facts.region


def _network(facts: VpcFacts) -> _Network:
    return _Network(facts, facts.route_tables, {nat.id: nat for nat in facts.nat_gateways},
                    {subnet.id: subnet for subnet in facts.subnets}, facts.endpoints)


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


def gateway_services(table: RouteTable, endpoints: list[Endpoint]) -> list[str]:
    """
    The services a gateway endpoint carries for this route table ('s3', 'dynamodb').
    """
    found = []
    for endpoint in endpoints:
        serves = endpoint.kind == "Gateway" and endpoint.state == AVAILABLE and table.id in endpoint.route_tables
        if serves:
            found.append(endpoint.service)
    return found


def nat_problem(nat: NatGateway, network: _Network) -> str:
    """
    Why a NAT gateway doesn't get traffic out ('' when it does): its state, being private, or sitting in a subnet
    with no route to an internet gateway.
    """
    if nat.state != AVAILABLE:
        return f"{nat.id} is {nat.state}"
    if not nat.is_public:
        return f"{nat.id} is a private NAT gateway, which reaches other networks but never the internet"
    table = table_for(nat.subnet, network.tables)
    route = default_route(table) if table else None
    if route is None or not route.target.startswith("igw-"):
        return f"{nat.id} sits in {nat.subnet}, which has no route to an internet gateway, so nothing it carries gets out"
    return ""


def working_nats(network: _Network) -> list[NatGateway]:
    """
    The NAT gateways that get traffic out.
    """
    return [nat for nat in network.nats.values() if nat_problem(nat, network) == ""]


def _nat_for(zone: str, network: _Network) -> str:
    """
    The working NAT gateway to route a subnet in `zone` through: one in the same zone when there is one.
    """
    working = working_nats(network)
    for nat in working:
        subnet = network.subnets.get(nat.subnet)
        if subnet and subnet.zone == zone:
            return nat.id
    return working[0].id if working else "<nat-gateway-id>"


def _use_table_command(subnet: Subnet, table: RouteTable, flag: str) -> str:
    """
    The command that has a subnet use a new route table. A subnet already associated with one has that association
    replaced, since AWS refuses a second; one on the VPC's main table has none yet.
    """
    if subnet.id not in table.subnets:
        return f"aws ec2 associate-route-table --route-table-id <new-route-table-id> --subnet-id {subnet.id}{flag}"
    association = table.associations.get(subnet.id) or "<association-id>"
    return (f"aws ec2 replace-route-table-association --association-id {association} "
            f"--route-table-id <new-route-table-id>{flag}")


def _own_table_fix(table: RouteTable, subnet: Subnet, nat: str, network: _Network) -> str:
    """
    The commands that give a subnet a route table of its own routed through a NAT gateway: for a subnet whose table
    is shared with subnets that need it as it is.
    """
    flag = region_flag(network.region)
    return (f"aws ec2 create-route-table --vpc-id {network.vpc_id}{flag}, then "
            f"aws ec2 create-route --route-table-id <new-route-table-id> --destination-cidr-block {ANYWHERE} "
            f"--nat-gateway-id {nat}{flag}, then {_use_table_command(subnet, table, flag)}")


def _shared_with_public(table: RouteTable, subnet: Subnet, network: _Network, facts: VpcFacts) -> bool:
    """
    Whether the table also serves a subnet that needs its internet gateway: one a NAT gateway sits in, or where
    something has a public address.
    """
    others = [s for s in table.subnets if s != subnet.id] if table.subnets else [s for s in network.subnets
                                                                                 if s != subnet.id]
    nat_subnets = {nat.subnet for nat in network.nats.values()}
    public_subnets = {i.subnet for i in facts.interfaces if i.public_ip and i.kind not in INFRASTRUCTURE}
    return any(other in nat_subnets or other in public_subnets for other in others)


def _replace_route(table: RouteTable, subnet: Subnet, network: _Network) -> str:
    nat = _nat_for(subnet.zone, network)
    if _shared_with_public(table, subnet, network, network.facts):
        return _own_table_fix(table, subnet, nat, network)
    return (f"aws ec2 replace-route --route-table-id {table.id} --destination-cidr-block {ANYWHERE} "
            f"--nat-gateway-id {nat}{region_flag(network.region)}")


def _hangs(stranded: list[Interface]) -> str:
    if stranded:
        return "calls from there to the internet and AWS's public endpoints wait until they time out"
    return "anything started there won't reach the internet"


def _public_way(route: Route, table: RouteTable, subnet: Subnet, way: SubnetWay, network: _Network) -> SubnetWay:
    if not way.stranded:
        way.state, way.tone = PUBLIC, ""
        way.says = (f"It routes straight to the internet gateway {route.target}: what has a public address gets out, "
                    "and nothing without one runs here.")
        return way
    way.state, way.tone = BROKEN, "bad"
    way.says = (f"It routes straight to the internet gateway {route.target}, which carries only public addresses, "
                f"and {len(way.stranded):,} of what runs here {'has' if len(way.stranded) == 1 else 'have'} none (Lambda "
                f"never gives a function one): "
                f"{_hangs(way.stranded)}.")
    way.fix = _replace_route(table, subnet, network)
    return way


def _nat_way(route: Route, table: RouteTable, subnet: Subnet, way: SubnetWay, network: _Network) -> SubnetWay:
    nat = network.nats.get(route.target)
    if nat is None:
        way.state, way.tone = BROKEN, "bad" if way.residents else "warn"
        way.says = f"It routes to {route.target}, which isn't in the VPC any more, so {_hangs(way.residents)}."
        way.fix = _replace_route(table, subnet, network)
        return way
    nat_subnet = network.subnets.get(nat.subnet)
    way.nat_zone = nat_subnet.zone if nat_subnet else ""
    problem = nat_problem(nat, network)
    if problem:
        way.state, way.tone = BROKEN, "bad" if way.residents else "warn"
        way.says = f"It routes to {nat.id}, but {problem}: {_hangs(way.residents)}."
        way.fix = _replace_route(table, subnet, network)
        return way
    way.state, way.tone = OUT, "ok"
    way.pays_nat_for = [s for s in GATEWAY_SERVICES if s not in gateway_services(table, network.endpoints)]
    if "s3" in way.pays_nat_for:
        way.says = f"It gets out through {nat.id}, and so does what it sends to S3, at the NAT's price per GB."
    else:
        way.says = f"It gets out through {nat.id}, and reaches S3 through its gateway endpoint, free."
    return way


def _way_without_route(table: RouteTable, way: SubnetWay, network: _Network) -> SubnetWay:
    services = sorted(set(gateway_services(table, network.endpoints)) | {
        e.service for e in network.endpoints if e.kind == "Interface" and e.state == AVAILABLE})
    way.state, way.tone, way.way = PRIVATE, "", "no route out"
    if services:
        way.says = (f"No route out: it reaches AWS only through the VPC's endpoints ({', '.join(services)}), and "
                    "anything else times out.")
    else:
        way.says = "No route out and no endpoint: nothing sent from there leaves the VPC."
    return way


def subnet_way(subnet: Subnet, network: _Network) -> SubnetWay:
    """
    One subnet's way out (see SubnetWay).
    """
    facts = network.facts
    residents = [i for i in facts.interfaces if i.subnet == subnet.id and i.kind not in INFRASTRUCTURE]
    table = table_for(subnet.id, network.tables)
    way = SubnetWay(subnet, table.id if table else "", "", "", UNKNOWN, "", "", residents=residents)
    if "routes" in facts.errors or table is None:
        way.says = "Its route table couldn't be read, so where its traffic goes isn't known."
        return way
    route = default_route(table)
    if route is None:
        return _way_without_route(table, way, network)
    way.target = route.target
    needs_out = [i for i in residents if i.kind in NEEDS_A_WAY_OUT]
    if route.state == BLACKHOLE:
        way.way, way.state, way.tone = f"{route.target} (gone)", BROKEN, "bad" if residents else "warn"
        way.says = f"Its way out, {route.target}, is gone (the route is a blackhole), so {_hangs(needs_out)}."
        way.stranded, way.fix = needs_out, _replace_route(table, subnet, network)
        return way
    if route.target.startswith("igw-"):
        way.way = "internet gateway"
        way.stranded = [i for i in needs_out if not i.public_ip]
        return _public_way(route, table, subnet, way, network)
    if route.target.startswith("nat-"):
        way.way = "NAT gateway"
        way = _nat_way(route, table, subnet, way, network)
        way.stranded = needs_out if way.state == BROKEN else []
        return way
    way.way, way.state = route.target, ELSEWHERE
    way.says = (f"Its traffic out goes through {route.target}, which this page doesn't follow: the network behind it "
                "decides what gets out.")
    return way


def subnet_ways(facts: VpcFacts) -> list[SubnetWay]:
    """
    Every subnet of the VPC and its way out, by zone and then name.
    """
    network = _network(facts)
    ways = [subnet_way(subnet, network) for subnet in facts.subnets]
    return sorted(ways, key=lambda way: (way.subnet.zone, way.subnet.label))


def nat_problems(facts: VpcFacts) -> dict[str, str]:
    """
    Each NAT gateway's problem, '' for one that gets traffic out.
    """
    network = _network(facts)
    return {nat.id: nat_problem(nat, network) for nat in facts.nat_gateways}


def nats_in_use(facts: VpcFacts) -> set[str]:
    """
    The NAT gateways some route table sends traffic to.
    """
    return {route.target for table in facts.route_tables for route in table.routes if route.target.startswith("nat-")}


def nat_zones(facts: VpcFacts) -> dict[str, str]:
    """
    Each NAT gateway's zone, from the subnet it sits in.
    """
    zones = {subnet.id: subnet.zone for subnet in facts.subnets}
    return {nat.id: zones.get(nat.subnet, "") for nat in facts.nat_gateways}
