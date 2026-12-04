"""
The dataclasses VPCAnalyzer returns: a region's network (VPCs, subnets, route tables, gateways, endpoints, security
groups, network ACLs, interfaces and addresses), the traffic its NAT gateways carried, what a connection starts from,
and the path it takes (Reach).
"""

from __future__ import annotations

from dataclasses import dataclass, field

from .helpers import Destination, usable_addresses


@dataclass
class Vpc:
    """
    A VPC: its ID, Name tag, address ranges, and whether it's the region's default VPC.
    """

    id: str
    name: str = ""
    cidrs: list[str] = field(default_factory=list)
    is_default: bool = False
    state: str = ""


@dataclass
class Subnet:
    """
    A subnet: where it is, its address range, how many addresses are still free, and whether instances started in
    it get a public address by themselves.
    """

    id: str
    vpc_id: str
    name: str = ""
    cidr: str = ""
    zone: str = ""
    free_ips: int = 0
    public_on_launch: bool = False

    @property
    def size(self) -> int:
        """
        How many addresses it can hand out (its range less the five AWS keeps).
        """
        return usable_addresses(self.cidr)

    @property
    def used_share(self) -> float:
        """
        The share of its addresses in use, 0 to 1.
        """
        return 1 - self.free_ips / self.size if self.size else 0.0


@dataclass
class Route:
    """
    One line of a route table: where it sends traffic (a range, or a prefix list's ID for a gateway endpoint), to
    what (the target's ID, 'local' inside the VPC), what kind of target that is, and whether it's active or a
    blackhole (its target is gone).
    """

    destination: str
    target: str
    target_kind: str
    state: str = "active"


@dataclass
class RouteTable:
    """
    A route table, its routes, the subnets it's attached to, and whether it's the VPC's main table (the one every
    subnet without a table of its own uses).
    """

    id: str
    vpc_id: str
    name: str = ""
    routes: list[Route] = field(default_factory=list)
    subnet_ids: list[str] = field(default_factory=list)
    is_main: bool = False


@dataclass
class InternetGateway:
    """
    An internet gateway and the VPCs it's attached to.
    """

    id: str
    vpc_ids: list[str] = field(default_factory=list)
    name: str = ""


@dataclass
class NatGateway:
    """
    A NAT gateway: the subnet it sits in, its state ('available', 'failed', ...), its public address, and whether
    it's public (reaches the internet) or private (only other networks).
    """

    id: str
    vpc_id: str
    subnet_id: str
    name: str = ""
    state: str = ""
    public_ip: str = ""
    connectivity: str = "public"
    interface_id: str = ""


@dataclass
class NatTraffic:
    """
    What a NAT gateway carried over the days read: bytes in from the VPC and bytes back from the internet (what it
    bills by), and the most connections at once.
    """

    nat_id: str
    bytes_from_vpc: float = 0.0
    bytes_from_internet: float = 0.0
    days: int = 7

    @property
    def processed(self) -> float:
        """
        Bytes processed in both directions: what the per-GB price applies to.
        """
        return self.bytes_from_vpc + self.bytes_from_internet


@dataclass
class Endpoint:
    """
    A VPC endpoint: the AWS service it reaches ('s3', 'sqs', ...), its kind ('Gateway' routes through route tables,
    'Interface' puts an address in subnets), its state, where it is, its security groups, and whether the service's
    usual name resolves to it (private DNS).
    """

    id: str
    vpc_id: str
    service: str
    service_name: str
    kind: str
    state: str = ""
    route_table_ids: list[str] = field(default_factory=list)
    subnet_ids: list[str] = field(default_factory=list)
    group_ids: list[str] = field(default_factory=list)
    private_dns: bool = False
    interface_ids: list[str] = field(default_factory=list)


@dataclass
class SgRule:
    """
    One security group rule for one peer: the protocol ('-1' for all), the ports, the peer (a range, a prefix list
    or another security group) and its kind ('cidr', 'prefix list', 'group'), and its description.
    """

    protocol: str
    from_port: int | None
    to_port: int | None
    peer: str
    peer_kind: str
    description: str = ""


@dataclass
class SecurityGroup:
    """
    A security group: what it lets in and what it lets out. Traffic answering an allowed connection always gets
    back (security groups are stateful).
    """

    id: str
    vpc_id: str
    name: str = ""
    description: str = ""
    inbound: list[SgRule] = field(default_factory=list)
    outbound: list[SgRule] = field(default_factory=list)


@dataclass
class AclEntry:
    """
    One numbered line of a network ACL: outbound (egress) or inbound, the protocol and ports, the range, and allow
    or deny. Lines are read lowest number first, and the first that matches decides.
    """

    number: int
    egress: bool
    protocol: str
    from_port: int | None
    to_port: int | None
    cidr: str
    allow: bool


@dataclass
class NetworkAcl:
    """
    A network ACL, the subnets it guards and its lines. Unlike a security group it's stateless: answers need a line
    of their own on the way back in.
    """

    id: str
    vpc_id: str
    is_default: bool = False
    entries: list[AclEntry] = field(default_factory=list)
    subnet_ids: list[str] = field(default_factory=list)


@dataclass
class Interface:
    """
    A network interface (ENI): where it is, what made it (its type and description: 'AWS Lambda VPC ENI-orders-etl'),
    whether it's attached ('in-use') or left over ('available'), its security groups and addresses.
    """

    id: str
    vpc_id: str
    subnet_id: str
    status: str = ""
    kind: str = ""
    description: str = ""
    group_ids: list[str] = field(default_factory=list)
    private_ip: str = ""
    public_ip: str = ""
    instance_id: str = ""


@dataclass
class Address:
    """
    An Elastic IP address and what it's attached to (nothing, when its association is empty).
    """

    allocation_id: str
    public_ip: str
    name: str = ""
    interface_id: str = ""
    instance_id: str = ""

    @property
    def is_idle(self) -> bool:
        return not (self.interface_id or self.instance_id)


@dataclass
class FlowLog:
    """
    A flow log: what it records (a VPC, subnet or interface) and where it writes.
    """

    id: str
    resource_id: str
    destination: str = ""


@dataclass
class Network:
    """
    A region's network as read (or one VPC's): every part, the NAT gateways' traffic, the days it covers, the
    sections that couldn't be read (section -> error code), and the CloudWatch metrics read.
    """

    region: str
    vpcs: list[Vpc] = field(default_factory=list)
    subnets: list[Subnet] = field(default_factory=list)
    route_tables: list[RouteTable] = field(default_factory=list)
    internet_gateways: list[InternetGateway] = field(default_factory=list)
    nat_gateways: list[NatGateway] = field(default_factory=list)
    endpoints: list[Endpoint] = field(default_factory=list)
    security_groups: list[SecurityGroup] = field(default_factory=list)
    acls: list[NetworkAcl] = field(default_factory=list)
    interfaces: list[Interface] = field(default_factory=list)
    addresses: list[Address] = field(default_factory=list)
    flow_logs: list[FlowLog] = field(default_factory=list)
    prefix_lists: dict[str, str] = field(default_factory=dict)
    nat_traffic: dict[str, NatTraffic] = field(default_factory=dict)
    days: int = 7
    errors: dict[str, str] = field(default_factory=dict)
    metrics_read: int = 0

    def vpc(self, vpc_id: str) -> Vpc | None:
        return next((v for v in self.vpcs if v.id == vpc_id), None)

    def subnet(self, subnet_id: str) -> Subnet | None:
        return next((s for s in self.subnets if s.id == subnet_id), None)

    def group(self, group_id: str) -> SecurityGroup | None:
        return next((g for g in self.security_groups if g.id == group_id), None)

    def nat(self, nat_id: str) -> NatGateway | None:
        return next((n for n in self.nat_gateways if n.id == nat_id), None)

    def route_table_for(self, subnet_id: str) -> RouteTable | None:
        """
        The route table a subnet uses: the one attached to it, else its VPC's main table.
        """
        attached = next((t for t in self.route_tables if subnet_id in t.subnet_ids), None)
        if attached is not None:
            return attached
        subnet = self.subnet(subnet_id)
        vpc_id = subnet.vpc_id if subnet else ""
        return next((t for t in self.route_tables if t.vpc_id == vpc_id and t.is_main), None)

    def acl_for(self, subnet_id: str) -> NetworkAcl | None:
        """
        The network ACL guarding a subnet: the one it's associated with, else its VPC's default.
        """
        attached = next((a for a in self.acls if subnet_id in a.subnet_ids), None)
        if attached is not None:
            return attached
        subnet = self.subnet(subnet_id)
        return next((a for a in self.acls if subnet and a.vpc_id == subnet.vpc_id and a.is_default), None)

    def subnets_using(self, table: RouteTable) -> list[Subnet]:
        """
        The subnets that send their traffic by a route table: those attached to it, and for the main table every
        subnet with no table of its own.
        """
        attached = {s for t in self.route_tables for s in t.subnet_ids}
        return [s for s in self.subnets if s.id in table.subnet_ids
                or (table.is_main and s.vpc_id == table.vpc_id and s.id not in attached)]

    def in_vpc(self, vpc_id: str) -> Network:
        """
        The same network narrowed to one VPC (Elastic IPs kept when they're on its interfaces; one on nothing is in no
        VPC, so only the region's network holds it).
        """
        interfaces = [i for i in self.interfaces if i.vpc_id == vpc_id]
        ids = {i.id for i in interfaces}
        return Network(
            region=self.region, vpcs=[v for v in self.vpcs if v.id == vpc_id],
            subnets=[s for s in self.subnets if s.vpc_id == vpc_id],
            route_tables=[t for t in self.route_tables if t.vpc_id == vpc_id],
            internet_gateways=[g for g in self.internet_gateways if vpc_id in g.vpc_ids],
            nat_gateways=[n for n in self.nat_gateways if n.vpc_id == vpc_id],
            endpoints=[e for e in self.endpoints if e.vpc_id == vpc_id],
            security_groups=[g for g in self.security_groups if g.vpc_id == vpc_id],
            acls=[a for a in self.acls if a.vpc_id == vpc_id], interfaces=interfaces,
            addresses=[a for a in self.addresses if a.interface_id in ids],
            flow_logs=self.flow_logs, prefix_lists=self.prefix_lists,
            nat_traffic={k: v for k, v in self.nat_traffic.items() if any(n.id == k and n.vpc_id == vpc_id
                                                                          for n in self.nat_gateways)},
            days=self.days, errors=self.errors, metrics_read=self.metrics_read)


@dataclass
class Source:
    """
    What a connection starts from: its kind ('function', 'notebook', 'instance', 'interface', 'subnet'), its name, the
    VPC and subnets it can send from, its security groups, whether it has a public address, and for a SageMaker
    notebook whether SageMaker gives it internet access of its own (direct_internet).
    """

    kind: str
    name: str
    vpc_id: str = ""
    subnet_ids: list[str] = field(default_factory=list)
    group_ids: list[str] = field(default_factory=list)
    has_public_ip: bool = False
    direct_internet: bool = False

    @property
    def label(self) -> str:
        words = {"function": "Lambda function", "notebook": "notebook instance", "instance": "instance",
                 "interface": "interface", "subnet": "subnet"}
        return f"{words.get(self.kind, self.kind)} {self.name}"


@dataclass
class SourceChoice:
    """
    Something a connection can start from, as a list offers it: its kind ('function', 'notebook'), its name, and the
    VPC it's in ('' for none, or not known from the listing).
    """

    kind: str
    name: str
    vpc_id: str = ""

    @property
    def ref(self) -> str:
        """
        How reach() names it: 'lambda:orders-etl', 'notebook:research'.
        """
        return f"{'lambda' if self.kind == 'function' else self.kind}:{self.name}"


@dataclass
class Step:
    """
    One hop of a path: what it is ('Security group', 'Network ACL', 'Route', 'NAT gateway', ...), the resource,
    'ok', 'blocked' or 'unknown', what it does to the connection in a sentence, and the command that fixes it.
    """

    kind: str
    resource: str
    verdict: str
    says: str
    fix: str = ""


@dataclass
class Path:
    """
    The way out of one subnet: its steps in order, 'ok', 'blocked' or 'unknown' (the first step that isn't ok
    decides), and the way it goes ('NAT gateway nat-0abc', 'S3 gateway endpoint', ...).
    """

    subnet_id: str
    steps: list[Step] = field(default_factory=list)
    verdict: str = "ok"
    via: str = ""

    @property
    def stopped_at(self) -> Step | None:
        """
        The first step that isn't ok, or None when the whole path is.
        """
        return next((s for s in self.steps if s.verdict != "ok"), None)


@dataclass
class Reach:
    """
    Whether a source can connect to a destination: a path per subnet it sends from, and the answer, 'yes', 'no',
    'partly' (from some subnets only: a Lambda function picks one per container, so it fails some of the time) or
    'unknown' (a step this can't see past).
    """

    source: Source
    destination: Destination
    region: str
    paths: list[Path] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)

    @property
    def answer(self) -> str:
        verdicts = {p.verdict for p in self.paths}
        if not verdicts:
            return "unknown"
        if verdicts == {"ok"}:
            return "yes"
        if verdicts == {"blocked"}:
            return "no"
        if "ok" in verdicts:
            return "partly"
        return "no" if "blocked" in verdicts else "unknown"


@dataclass
class Exposure:
    """
    A security group rule that lets a port in from the whole internet: the group, the ports in words, whether the
    port is one attackers look for (SSH, databases, Jupyter), and how many interfaces the group is on.
    """

    group: SecurityGroup
    rule: SgRule
    ports: str
    risky: bool
    in_use: int = 0


@dataclass
class CostLine:
    """
    One part of what a VPC costs a month: what it is, the resource, the estimate, and how it was worked out.
    """

    part: str
    resource: str
    monthly: float
    basis: str
