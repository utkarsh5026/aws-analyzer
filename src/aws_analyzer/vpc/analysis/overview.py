"""
A VPC's answer in one place, pure: whether what runs in it can get out (the verdict, worst first), the few numbers
that matter, the checks it passed, and everything the reports and the web page draw, worked out once from a VpcFacts
by `vpc_overview`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _plural
from ..models import VpcFacts
from .cost import CostPart, monthly_total, vpc_cost
from .findings import names_of, vpc_findings
from .inside import Thing, things
from .routing import BROKEN, OUT, PUBLIC, SubnetWay, nats_in_use, subnet_ways
from .security import egress_https, open_doors


@dataclass
class VpcVerdict:
    """
    The VPC's answer in one sentence, the facts behind it under it, and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


@dataclass
class VpcNumbers:
    """
    The strip of numbers: private subnets where something runs and how many of them get out, the fewest free
    addresses in a subnet where something runs, the GB through the NAT gateways in the window (None when CloudWatch
    couldn't be read), how many things run inside, and the cost a month.
    """

    private_subnets: int
    getting_out: int
    fewest_free: int | None
    fewest_free_subnet: str
    nat_gb: float | None
    things: int
    monthly: float


@dataclass
class VpcOverview:
    """
    Everything worked out about one VPC: each subnet's way out, the findings (warnings first), what runs in it, the
    cost by part, the verdict, the numbers and the checks it passed.
    """

    facts: VpcFacts
    ways: list[SubnetWay]
    findings: list[tuple[str, str]]
    things: list[Thing]
    cost: list[CostPart]
    verdict: VpcVerdict
    numbers: VpcNumbers
    passing: list[str] = field(default_factory=list)


def _is_private(way: SubnetWay) -> bool:
    return way.state != PUBLIC


def _lived_in(ways: list[SubnetWay]) -> list[SubnetWay]:
    return [way for way in ways if way.residents]


def vpc_numbers(facts: VpcFacts, ways: list[SubnetWay], found: list[Thing], cost: list[CostPart]) -> VpcNumbers:
    """
    The strip of numbers (see VpcNumbers).
    """
    private = [way for way in _lived_in(ways) if _is_private(way)]
    tightest = min(_lived_in(ways), key=lambda way: way.subnet.free_ips, default=None)
    carried = sum(facts.nat_bytes.values()) / 1024**3 if "metrics" not in facts.errors else None
    return VpcNumbers(len(private), sum(way.state == OUT for way in private),
                      tightest.subnet.free_ips if tightest else None, tightest.subnet.label if tightest else "",
                      carried, len(found), monthly_total(cost))


def _stranded_verdict(broken: list[SubnetWay], lived_in: list[SubnetWay]) -> VpcVerdict:
    stranded = [i for way in broken for i in way.stranded or way.residents]
    who = names_of(stranded)
    of = f"{len(broken)} subnet{'s' if len(broken) != 1 else ''} of {len(lived_in)}"
    headline = (f"{of[0].upper()}{of[1:]} where things run {'has' if len(broken) == 1 else 'have'} no way out, "
                f"so {who} can hang")
    return VpcVerdict(headline, "Calls to the internet and AWS's public endpoints from there wait until they time out. "
                                "The first fix below routes them through a NAT gateway.", "bad")


def vpc_verdict(facts: VpcFacts, ways: list[SubnetWay], found: list[Thing],
                findings: list[tuple[str, str]]) -> VpcVerdict:
    """
    One sentence on whether what runs in the VPC can get out, worst first: subnets where something runs with no way
    out (bad), then other warnings (warn), then a VPC nothing runs in, else that everything gets out.
    """
    lived_in = _lived_in(ways)
    broken = [way for way in lived_in if way.state == BROKEN]
    if broken:
        return _stranded_verdict(broken, [way for way in lived_in if _is_private(way)])
    warnings = sum(level == "warn" for level, _ in findings)
    if warnings:
        return VpcVerdict(f"What runs here gets out, with {_plural(warnings, 'thing')} worth fixing",
                          "Every subnet where something runs has a way out. The fixes below are about cost, room and "
                          "who can get in.", "warn")
    if not found:
        return VpcVerdict(f"Nothing runs in {facts.vpc.label}",
                          f"{_plural(len(facts.subnets), 'subnet')} and no network interface but the VPC's own.", "")
    return VpcVerdict("Every subnet where something runs gets out",
                      f"{_plural(len(found), 'thing')} in {_plural(len(lived_in), 'subnet')}, nothing open to the "
                      "internet and nothing worth fixing.", "ok")


def _route_checks(facts: VpcFacts, ways: list[SubnetWay]) -> list[str]:
    passed = []
    if "routes" in facts.errors:
        return passed
    blackholes = [r for table in facts.route_tables for r in table.routes if r.state == "blackhole"]
    if not blackholes:
        passed.append("No route points at something that's gone")
    lived_in = _lived_in(ways)
    if lived_in and not any(way.state == BROKEN for way in lived_in):
        passed.append("Every subnet where something runs has a way out")
    running = [nat for nat in facts.nat_gateways if nat.state == "available"]
    if running and all(nat.id in nats_in_use(facts) for nat in running):
        passed.append("Every NAT gateway carries traffic")
    return passed


def _other_checks(facts: VpcFacts) -> list[str]:
    passed = []
    if "groups" not in facts.errors and facts.security_groups and not open_doors(facts.security_groups, []):
        passed.append("No security group lets the internet reach SSH, RDP or a database")
    used = {group for i in facts.interfaces for group in i.groups}
    groups = [g for g in facts.security_groups if g.id in used]
    if groups and all(egress_https(g) for g in groups):
        passed.append("Every security group in use lets HTTPS out")
    if any(log.status in ("ACTIVE", "") for log in facts.flow_logs):
        passed.append("Flow logs record its traffic")
    interface_endpoints = [e for e in facts.endpoints if e.kind == "Interface"]
    if interface_endpoints and all(e.private_dns for e in interface_endpoints):
        passed.append("Every interface endpoint answers its service's usual name")
    return passed


def passing_checks(facts: VpcFacts, ways: list[SubnetWay]) -> list[str]:
    """
    The checks the VPC passed, as short labels, only for what was read.
    """
    return _route_checks(facts, ways) + _other_checks(facts)


def vpc_overview(facts: VpcFacts, prices: dict[str, float]) -> VpcOverview:
    """
    Everything worked out about one VPC at these prices (see VpcOverview).
    """
    ways = subnet_ways(facts)
    found = things(facts)
    findings = vpc_findings(facts, ways, prices)
    cost = vpc_cost(facts, prices)
    verdict = vpc_verdict(facts, ways, found, findings)
    numbers = vpc_numbers(facts, ways, found, cost)
    return VpcOverview(facts, ways, findings, found, cost, verdict, numbers, passing_checks(facts, ways))

