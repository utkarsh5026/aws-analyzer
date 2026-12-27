"""
A VPC's page as data (GET /api/vpc/vpcs/<vpc>?days=), read once with VPCAnalyzer.read() and turned into what the page
draws with the pure analysis in vpc/analysis/:

    verdict   one sentence on whether what runs in it can get out, the facts behind it and its tone (vpc_verdict)
    numbers   the strip: private subnets that get out, the fewest free addresses, GB through the NAT gateways in the
              window, how many things run inside, the cost a month
    map       the zones and their subnets (each with what runs there, its way out, what that means and the fix), and
              the ways out (NAT and internet gateways, endpoints, and an S3 endpoint that's missing) the subnets go to
    findings  vpc_findings, worst first; `passing`, the checks it passed
    things    what runs in it, a line per Lambda function, domain, instance...
    nat_daily the GB the NAT gateways carried a day
    cost      what it costs a month by part, and how each part was worked out
    tables    the Subnets, Routes, Security groups, Endpoints and Inside tabs, as report blocks the page draws

What it read is kept for PAGE_KEPT seconds per VPC and window, so moving between the page's tabs reads nothing. Nothing
here writes to AWS: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _report_json
from .._kit.fmt import _utcnow
from .._kit.themes import _theme_name
from ..vpc.analysis.answers import vpc_answers
from ..vpc.analysis import CostPart, SubnetWay, VpcNumbers, VpcOverview, VpcVerdict, vpc_overview
from ..vpc.analysis.cost import LEFT_OUT
from ..vpc.analysis.routing import BROKEN, OUT, PUBLIC, gateway_services, nat_problems, nat_zones
from ..vpc.helpers import kind_words
from ..vpc.models import VpcFacts
from ..vpc.prices import GB
from ..vpc.style import _LOOK
from ..vpc.view.reports import endpoints_blocks, groups_blocks, inside_blocks, routes_blocks, subnets_blocks
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "vpc"
PAGE_KEPT = 120
MOST_DAYS = 90
TABLE_ROWS = 500


@dataclass
class PageVpc:
    """
    Which VPC the page is about.
    """

    id: str
    name: str
    label: str
    cidr: str
    region: str
    is_default: bool


@dataclass
class Resident:
    """
    One thing running in a subnet: its kind (in words too), its name and how many interfaces it has there, and
    whether it's stranded there (can't get out).
    """

    kind: str
    kind_words: str
    name: str
    interfaces: int
    stranded: bool


@dataclass
class PageSubnet:
    """
    One subnet on the map: where it is, its free addresses, its way out (`exit`, the id of the box it goes to, '' for
    none) and state, what that means and the fix, what runs there, and the services whose traffic pays the NAT.
    """

    id: str
    label: str
    zone: str
    cidr: str
    free_ips: int
    size: int
    route_table: str
    state: str
    tone: str
    way: str
    exit: str
    says: str
    fix: str
    is_public: bool
    residents: list[Resident] = field(default_factory=list)
    endpoints: list[str] = field(default_factory=list)
    pays_nat_for: list[str] = field(default_factory=list)


@dataclass
class Exit:
    """
    One way out on the map: a NAT gateway, the internet gateway, an endpoint, or a missing S3 endpoint ('missing'),
    with its words, its tone ('bad' for one that's broken) and, for a NAT gateway, the GB it carried in the window.
    """

    id: str
    kind: str
    label: str
    detail: str
    tone: str = ""
    zone: str = ""
    gb: float | None = None
    problem: str = ""


@dataclass
class ZoneRow:
    """
    One availability zone and its subnets, private first.
    """

    zone: str
    subnets: list[PageSubnet]


@dataclass
class VpcMap:
    """
    The map: each zone's subnets on the left, the ways out they go to beside them.
    """

    zones: list[ZoneRow]
    exits: list[Exit]


@dataclass
class PageThing:
    """
    One thing running in the VPC, for the side column and the Inside tab.
    """

    kind: str
    kind_words: str
    label: str
    interfaces: int
    subnets: list[str]
    public_ips: list[str]
    stuck: bool


@dataclass
class DayGb:
    """
    One UTC day and the GB the NAT gateways carried.
    """

    day: datetime
    gb: float


@dataclass
class VpcPage:
    """
    The page (see the module's docstring).
    """

    vpc: PageVpc
    days: int
    until: date | None
    read_at: datetime
    verdict: VpcVerdict
    numbers: VpcNumbers
    map: VpcMap
    findings: list[PageFinding]
    answers: list[PageAnswer]
    passing: list[str]
    things: list[PageThing]
    nat_daily: list[DayGb]
    cost: list[CostPart]
    monthly: float
    notes: list[str]
    errors: dict[str, str]
    tables: dict[str, dict[str, Any]]


def _residents(way: SubnetWay) -> list[Resident]:
    stranded = {i.id for i in way.stranded}
    counted: dict[tuple[str, str], Resident] = {}
    for interface in way.residents:
        key = (interface.kind, interface.owner or interface.id)
        resident = counted.setdefault(key, Resident(interface.kind, kind_words(interface.kind), key[1], 0, False))
        resident.interfaces += 1
        resident.stranded = resident.stranded or interface.id in stranded
    return list(counted.values())


def _subnet_endpoints(way: SubnetWay, facts: VpcFacts) -> list[str]:
    """
    The endpoints a subnet reaches: the gateway endpoints on its route table and every interface endpoint.
    """
    tables = [t for t in facts.route_tables if t.id == way.table]
    gateway = {service for table in tables for service in gateway_services(table, facts.endpoints)}
    reached = [e.id for e in facts.endpoints if e.kind == "Gateway" and e.service in gateway]
    return reached + [e.id for e in facts.endpoints if e.kind == "Interface" and e.state == "available"]


def _page_subnet(way: SubnetWay, facts: VpcFacts) -> PageSubnet:
    subnet = way.subnet
    exit_id = way.target if way.target.startswith(("nat-", "igw-")) else ""
    return PageSubnet(subnet.id, subnet.label, subnet.zone, subnet.cidr, subnet.free_ips, subnet.size, way.table,
                      way.state, way.tone, way.way, exit_id, way.says, way.fix, way.state == PUBLIC,
                      _residents(way), _subnet_endpoints(way, facts), list(way.pays_nat_for))


def _nat_exits(facts: VpcFacts) -> list[Exit]:
    problems = nat_problems(facts)
    zones = nat_zones(facts)
    exits = []
    for nat in facts.nat_gateways:
        carried = facts.nat_bytes.get(nat.id)
        gb = carried / GB if carried is not None and "metrics" not in facts.errors else None
        problem = problems.get(nat.id, "")
        exits.append(Exit(nat.id, "nat", "NAT gateway", nat.name or nat.id, "bad" if problem else "",
                          zones.get(nat.id, ""), gb, problem))
    return exits


def _endpoint_exits(facts: VpcFacts, ways: list[SubnetWay]) -> list[Exit]:
    exits = [Exit(e.id, "gateway_endpoint" if e.kind == "Gateway" else "interface_endpoint",
                  f"{e.service} endpoint", "gateway, free" if e.kind == "Gateway" else
                  f"interface, {len(e.subnets)} zones", "" if e.private_dns or e.kind == "Gateway" else "warn")
             for e in facts.endpoints]
    pays = sorted({service for way in ways if way.state == OUT for service in way.pays_nat_for})
    if "s3" in pays:
        exits.append(Exit("missing-s3", "missing", "No S3 endpoint", "S3 traffic pays the NAT", "warn"))
    return exits


def vpc_map(overview: VpcOverview) -> VpcMap:
    """
    The map: each zone's subnets (private first, then by name) and the ways out (see VpcMap).
    """
    facts = overview.facts
    rows: dict[str, list[PageSubnet]] = {}
    for way in overview.ways:
        rows.setdefault(way.subnet.zone, []).append(_page_subnet(way, facts))
    zones = [ZoneRow(zone, sorted(subnets, key=lambda s: (s.is_public, s.label))) for zone, subnets in
             sorted(rows.items())]
    gateways = [Exit(g.id, "igw", "Internet gateway", g.name or g.id) for g in facts.internet_gateways]
    return VpcMap(zones, _nat_exits(facts) + gateways + _endpoint_exits(facts, overview.ways))


def _things(overview: VpcOverview) -> list[PageThing]:
    names = {subnet.id: subnet.label for subnet in overview.facts.subnets}
    stuck_subnets = {way.subnet.id for way in overview.ways if way.state == BROKEN}
    return [PageThing(thing.kind, kind_words(thing.kind), thing.label, thing.interfaces,
                      [names.get(s, s) for s in thing.subnets], thing.public_ips,
                      any(s in stuck_subnets for s in thing.subnets))
            for thing in overview.things]


def _notes(core: Any) -> list[str]:
    notes = [LEFT_OUT]
    if core.metrics_read:
        notes.append(f"Read {core.metrics_read:,} CloudWatch metrics for the NAT gateways' traffic.")
    return notes


def _tables(overview: VpcOverview) -> dict[str, dict[str, Any]]:
    """
    The Subnets, Routes, Security groups, Endpoints and Inside tabs, each as report blocks.
    """
    def report(blocks: list[Any]) -> dict[str, Any]:
        return _report_json(blocks, TABLE_ROWS, _LOOK, theme=_theme_name())

    facts, findings = overview.facts, overview.findings
    return {"subnets": report(subnets_blocks(facts)), "routes": report(routes_blocks(facts)),
            "groups": report(groups_blocks(facts, findings)), "endpoints": report(endpoints_blocks(facts, findings)),
            "inside": report(inside_blocks(facts))}


def vpc_page(facts: VpcFacts, core: Any, read_at: datetime) -> VpcPage:
    """
    The page, from facts already read (pure but for the prices and the count of metrics read `core` holds).
    """
    overview = vpc_overview(facts, core.prices)
    vpc = facts.vpc
    return VpcPage(
        vpc=PageVpc(vpc.id, vpc.name, vpc.label, vpc.cidr, facts.region, vpc.is_default),
        days=facts.days, until=facts.until,
        read_at=read_at, verdict=overview.verdict, numbers=overview.numbers, map=vpc_map(overview),
        findings=page_findings(overview.findings), answers=page_answers(vpc_answers(overview, core.prices)),
        passing=overview.passing, things=_things(overview),
        nat_daily=[DayGb(d.day, d.bytes / GB) for d in facts.nat_daily], cost=overview.cost,
        monthly=overview.numbers.monthly, notes=_notes(core), errors=dict(facts.errors),
        tables=_tables(overview),
    )


@dataclass
class _Kept:
    page: VpcPage
    read_at: float


class VpcPages:
    """
    The page's reads, on the service's analyzer (ReportRunner.core): each VPC's page kept for PAGE_KEPT seconds, one
    read at a time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[str, int, date | None], _Kept] = {}
        self._lock = threading.Lock()

    def page(self, vpc: str, *, days: int = 30, until: date | None = None, refresh: bool = False) -> VpcPage:
        """
        One VPC's page over the last `days` days (1 to MOST_DAYS), or those up to the day `until`, from what's kept
        unless it's older than PAGE_KEPT or `refresh`.
        """
        if not 1 <= days <= MOST_DAYS:
            raise ValueError(f"days must be from 1 to {MOST_DAYS}, not {days}.")
        with self._lock:
            kept = self._kept.get((vpc, days, until))
            if kept is not None and not refresh and time.monotonic() - kept.read_at < PAGE_KEPT:
                return kept.page
            core = self.runner.core(SERVICE)
            page = vpc_page(core.read(vpc, days=days, until=until), core, _utcnow())
            self._kept[(vpc, days, until)] = _Kept(page, time.monotonic())
            return page
