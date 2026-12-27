"""
The region's VPC list for the web page (GET /api/vpc/vpcs), read in two steps as API Gateway's API list is
(apigw_list.py), so the list shows at once and fills in:

    list     every VPC with its subnets, route tables, gateways, endpoints, security groups, network interfaces and
             flow logs, from one EC2 Describe call per kind of part however many VPCs there are (read_all())
    traffic  what each VPC's NAT gateways carried over the last DAYS whole UTC days, from CloudWatch (add_traffic())

Each step answers the whole list as far as it's read, each VPC's line worked out by the same pure analysis its page
draws (vpc_overview) and by vpc/analysis/listing.py (vpc_status, problem_rank, list_cost_note), so a line and its page
say the same. What's read is kept for LIST_KEPT seconds; asking the traffic first lists the VPCs first.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from .._kit.render import _split_lead
from ..vpc.analysis import (
    SubnetWay, VpcOverview, kind_counts, leading_warning, list_cost_note, problem_rank, things_in, vpc_overview,
    vpc_status,
)
from ..vpc.analyzer import permission_for
from ..vpc.helpers import kind_words
from ..vpc.models import VpcFacts
from ..vpc.prices import GB
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "traffic")
DAYS = 30
LONGEST_DAYS = 90
LIST_KEPT = 300.0
_PART_WORDS = {"subnets": "subnets", "routes": "route tables", "nat": "NAT gateways", "gateways": "internet gateways",
               "endpoints": "VPC endpoints", "groups": "security groups", "interfaces": "network interfaces",
               "flow_logs": "flow logs", "metrics": "NAT gateways' traffic"}


@dataclass
class ListedSubnet:
    """
    One subnet as a square on its VPC's line: its zone, whether it gets out (`state`, as on the VPC's page, and that
    in words), how many things run in it and its free addresses.
    """

    label: str
    zone: str
    state: str
    way: str
    things: int
    free_ips: int


@dataclass
class ThingCount:
    """
    How many things of one kind run in a VPC, the kind in words for that many.
    """

    kind: str
    words: str
    count: int


@dataclass
class ListedVpc:
    """
    One VPC's line in the list. `ref` is what opens its page: its name, or its ID when it has none or shares it.
    `status` / `tone` / `why` are its pill and the few words under it, `headline` the lead of the warning it says first.
    `nat_gb`, `trend` (GB a UTC day, oldest first) and `monthly_cost` are None or [] until the traffic is read, and
    `rank` its place in a "problems first" order (higher first).
    """

    id: str
    name: str
    label: str
    ref: str
    cidr: str
    more_cidrs: int
    is_default: bool
    subnets: list[ListedSubnet]
    zones: int
    private_subnets: int
    getting_out: int
    nat_gateways: int
    has_internet_gateway: bool
    things: list[ThingCount]
    status: str
    tone: str
    why: str
    headline: str
    findings: list[PageFinding]
    nat_gb: float | None
    trend: list[float]
    monthly_cost: float | None
    cost_note: str
    rank: list[float]


@dataclass
class ListNote:
    """
    A note above the list (a part of the region's VPCs that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class VpcListing:
    """
    The VPCs in `region` as far as `steps` have read them, the notes above them, how many CloudWatch metrics the
    traffic took and what that cost (USD, at the analyzer's prices), and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    vpcs: list[ListedVpc]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime
    from_memory: bool = False


def _headline(warning: str) -> str:
    lead, _, _ = _split_lead(warning)
    return lead or warning


def _listed_subnet(way: SubnetWay) -> ListedSubnet:
    subnet = way.subnet
    return ListedSubnet(subnet.label, subnet.zone, way.state, way.way, len(things_in(way.residents)), subnet.free_ips)


def listed_vpc(overview: VpcOverview, *, has_traffic: bool, shared_names: set[str]) -> ListedVpc:
    """
    What the list says about one VPC, its traffic and cost left out until the traffic is read.
    """
    facts, vpc, numbers = overview.facts, overview.facts.vpc, overview.numbers
    status = vpc_status(overview)
    knows_traffic = has_traffic and "metrics" not in facts.errors
    ordered = sorted(overview.ways, key=lambda way: (way.subnet.zone, way.subnet.label))
    return ListedVpc(
        id=vpc.id, name=vpc.name, label=vpc.label,
        ref=vpc.id if not vpc.name or vpc.name.lower() in shared_names else vpc.name,
        cidr=vpc.cidr, more_cidrs=max(len(vpc.cidrs) - 1, 0), is_default=vpc.is_default,
        subnets=[_listed_subnet(way) for way in ordered], zones=len({way.subnet.zone for way in ordered}),
        private_subnets=numbers.private_subnets, getting_out=numbers.getting_out,
        nat_gateways=len(facts.nat_gateways), has_internet_gateway=bool(facts.internet_gateways),
        things=[ThingCount(kind, kind_words(kind, count), count)
                for kind, count in kind_counts(overview.things).items()],
        status=status.label, tone=status.tone, why=status.why,
        headline=_headline(leading_warning(overview.findings)), findings=page_findings(overview.findings),
        nat_gb=numbers.nat_gb if knows_traffic else None,
        trend=[day.bytes / GB for day in facts.nat_daily] if knows_traffic else [],
        monthly_cost=numbers.monthly if knows_traffic else None,
        cost_note=list_cost_note(overview) if knows_traffic else "", rank=list(problem_rank(status, overview)),
    )


def list_notes(region: str, vpcs: list[VpcFacts]) -> list[ListNote]:
    """
    A note above the list for each part that couldn't be read, with the permission it needs.
    """
    errors: dict[str, str] = {}
    for facts in vpcs:
        errors.update(facts.errors)
    notes = []
    for section, code in errors.items():
        message = (f"Couldn't read the {_PART_WORDS.get(section, section)} in {region} "
                   f"({_why(code, permission_for(section))}), so the list says less about each VPC.")
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's VPCs as far as they're read, the steps done, when the first was and the metrics the second took.
    """

    vpcs: list[VpcFacts]
    steps: list[str]
    seconds_at: float
    read_at: datetime
    metrics_read: int = 0


class VpcLister:
    """
    The VPC list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = DAYS,
             until: date | None = None) -> VpcListing:
        """
        The region's VPCs read up to `step` ('list' or 'traffic'), the list made first when it wasn't; refresh=True
        reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            is_stale = kept is None
            if kept is None:
                found = core.read_all(days=days, until=until)
                kept = self._reads.keep(window, _Kept(found, ["list"], time.monotonic(), _utcnow()))
            needs_traffic = step == "traffic" and step not in kept.steps
            if needs_traffic:
                self._add_traffic(core, kept)
            return self._answer(core, kept, window, from_memory=not is_stale and not needs_traffic)

    @staticmethod
    def _add_traffic(core: Any, kept: _Kept) -> None:
        before = core.metrics_read
        for facts in kept.vpcs:
            core.add_traffic(facts)
        kept.metrics_read = core.metrics_read - before
        kept.steps.append("traffic")

    @staticmethod
    def _answer(core: Any, kept: _Kept, window: ListWindow, *, from_memory: bool) -> VpcListing:
        names = Counter(facts.vpc.name.lower() for facts in kept.vpcs)
        shared_names = {name for name, count in names.items() if count > 1}
        has_traffic = "traffic" in kept.steps
        vpcs = [listed_vpc(vpc_overview(facts, core.prices), has_traffic=has_traffic, shared_names=shared_names)
                for facts in kept.vpcs]
        return VpcListing(
            region=core.region, steps=list(kept.steps), days=window.days, until=window.until, vpcs=vpcs,
            notes=list_notes(core.region, kept.vpcs), metrics_read=kept.metrics_read,
            read_cost=kept.metrics_read * core.prices["metric_read"], read_at=kept.read_at, from_memory=from_memory,
        )
