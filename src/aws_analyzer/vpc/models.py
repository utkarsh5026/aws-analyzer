"""
What VPCAnalyzer returns: a VPC and what's in it (subnets, route tables, NAT and internet gateways, endpoints,
security groups, network interfaces and flow logs), all of it read once into VpcFacts, and a line per VPC for the
region's list (VpcSummary). Plain dataclasses: nothing here reads AWS.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime


@dataclass
class Vpc:
    """
    A VPC: its ID, its Name tag ('' when it has none), its address ranges (the first is its main one), whether it's the
    region's default VPC, its state and its tags.
    """

    id: str
    name: str
    cidrs: list[str]
    is_default: bool = False
    state: str = "available"
    tags: dict[str, str] = field(default_factory=dict)

    @property
    def cidr(self) -> str:
        """
        The VPC's main address range.
        """
        return self.cidrs[0] if self.cidrs else ""

    @property
    def label(self) -> str:
        """
        Its name when it has one, else its ID.
        """
        return self.name or self.id


@dataclass
class Subnet:
    """
    A subnet: its ID and Name tag, its zone, its address range, how many addresses are free and how many it has
    (AWS keeps five of each range), and whether instances started in it get a public address by default.
    """

    id: str
    name: str
    zone: str
    cidr: str
    free_ips: int
    size: int
    maps_public_ip: bool = False

    @property
    def label(self) -> str:
        """
        Its name when it has one, else its ID.
        """
        return self.name or self.id


@dataclass
class Route:
    """
    One route of a route table: where it sends traffic (`destination`, a CIDR block or a prefix list ID such as
    S3's), what takes it (`target`: 'local', igw-..., nat-..., vpce-..., tgw-..., pcx-..., eni-...) and its state
    ('active', or 'blackhole' when the target is gone).
    """

    destination: str
    target: str
    state: str = "active"


@dataclass
class RouteTable:
    """
    A route table: its Name tag, the subnets it's associated with, whether it's the VPC's main one (what a subnet with
    no table of its own uses), its routes, and the ID of each subnet's association with it (`associations`, subnet ID ->
    association ID), which moving the subnet to another table needs.
    """

    id: str
    name: str
    subnets: list[str]
    is_main: bool
    routes: list[Route]
    associations: dict[str, str] = field(default_factory=dict)


@dataclass
class NatGateway:
    """
    A NAT gateway: its Name tag, the subnet it sits in, its state ('available', 'pending', 'failed', ...), whether it's
    public (a private one reaches other networks, never the internet), its public address and its own network
    interfaces.
    """

    id: str
    name: str
    subnet: str
    state: str
    is_public: bool = True
    public_ip: str = ""
    interfaces: list[str] = field(default_factory=list)


@dataclass
class InternetGateway:
    """
    The VPC's internet gateway: its ID and Name tag.
    """

    id: str
    name: str = ""


@dataclass
class Endpoint:
    """
    A VPC endpoint: the AWS service it reaches ('s3', 'secretsmanager'), its kind ('Gateway' routes through route
    tables, 'Interface' is an address in subnets), its state, the route tables or subnets it serves, and whether it
    answers the service's usual name (private DNS), and an interface endpoint's own network interfaces.
    """

    id: str
    service: str
    kind: str
    state: str
    route_tables: list[str] = field(default_factory=list)
    subnets: list[str] = field(default_factory=list)
    private_dns: bool = False
    interfaces: list[str] = field(default_factory=list)


@dataclass
class Rule:
    """
    One rule of a security group, in or out: its protocol ('-1' for all, 'tcp', ...), its ports (None for all), and
    where from or to (IPv4 and IPv6 ranges, prefix lists, other security groups).
    """

    protocol: str
    from_port: int | None
    to_port: int | None
    cidrs: list[str] = field(default_factory=list)
    ipv6_cidrs: list[str] = field(default_factory=list)
    prefix_lists: list[str] = field(default_factory=list)
    groups: list[str] = field(default_factory=list)


@dataclass
class SecurityGroup:
    """
    A security group: its name and description, and its inbound and outbound rules.
    """

    id: str
    name: str
    description: str
    inbound: list[Rule]
    outbound: list[Rule]


@dataclass
class Interface:
    """
    A network interface, and what it belongs to, worked out from what AWS wrote on it: `kind` ('lambda',
    'opensearch', 'sagemaker', 'instance', 'load_balancer', 'rds', 'ecs', 'efs', 'nat', 'endpoint', 'other'), `owner`
    (the function's, domain's or load balancer's name, the instance's ID, ...), its subnet, security groups and
    addresses.
    """

    id: str
    subnet: str
    kind: str
    owner: str
    description: str = ""
    groups: list[str] = field(default_factory=list)
    private_ip: str = ""
    public_ip: str = ""


@dataclass
class FlowLog:
    """
    A flow log: what it records (the VPC's ID, a subnet's or an interface's), where it goes and whether it's on.
    """

    id: str
    resource: str
    destination: str
    status: str


@dataclass
class DayBytes:
    """
    One UTC day and how many bytes the VPC's NAT gateways carried that day.
    """

    day: datetime
    bytes: float


@dataclass
class VpcFacts:
    """
    Everything VPCAnalyzer.read() read about one VPC, in its region: the parts of it, how many bytes each NAT gateway
    carried in the last `days` days (up to the day `until` when it is given) and a day at a time (`nat_daily`, every
    NAT added up), and the sections that couldn't be read (section -> error code: 'subnets', 'routes', 'nat',
    'gateways', 'endpoints', 'groups', 'interfaces', 'flow_logs', 'metrics').
    """

    region: str
    vpc: Vpc
    subnets: list[Subnet] = field(default_factory=list)
    route_tables: list[RouteTable] = field(default_factory=list)
    nat_gateways: list[NatGateway] = field(default_factory=list)
    internet_gateways: list[InternetGateway] = field(default_factory=list)
    endpoints: list[Endpoint] = field(default_factory=list)
    security_groups: list[SecurityGroup] = field(default_factory=list)
    interfaces: list[Interface] = field(default_factory=list)
    flow_logs: list[FlowLog] = field(default_factory=list)
    days: int = 30
    until: date | None = None
    nat_bytes: dict[str, float] = field(default_factory=dict)
    nat_daily: list[DayBytes] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class VpcSummary:
    """
    One VPC in the region's list: the VPC, how many subnets and zones it has, its NAT and internet gateways, and what
    runs in it (`things`: kind -> how many owners, NAT gateways' and endpoints' own interfaces left out).
    """

    vpc: Vpc
    subnets: int
    zones: int
    nat_gateways: int
    has_internet_gateway: bool
    interfaces: int
    things: dict[str, int] = field(default_factory=dict)


@dataclass
class VpcList:
    """
    Every VPC in the region (a VpcSummary each) and the sections that couldn't be read.
    """

    region: str
    vpcs: list[VpcSummary]
    errors: dict[str, str] = field(default_factory=dict)
