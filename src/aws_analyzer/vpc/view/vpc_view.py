"""
VPCView: the notebook UI, which renders what VPCAnalyzer returns as a verdict, cards and tables.
"""

from __future__ import annotations

from typing import Any

from ..._kit.blocks import _Cards, _Findings, _Next, _Note, _Title, _Verdict
from ..._kit.fmt import _plural, human_money
from ..._kit.render import _call
from ..._kit.view import _BaseView, _friendly_errors

from ..analysis import VpcOverview, vpc_overview
from ..analyzer import DEFAULT_DAYS, VPCAnalyzer
from ..models import VpcFacts, VpcSummary
from ..style import _render_html
from .reports import endpoints_blocks, error_notes, groups_blocks, inside_blocks, routes_blocks, subnets_blocks
from .tables import cost_table, vpcs_table, ways_table

_COST_NOTE = ("Costs are estimates at us-east-1 list prices: NAT gateways $0.045 an hour and $0.045 a GB, interface "
              "endpoints $0.01 an hour in each zone, public IPv4 addresses $0.005 an hour.")


class VPCView(_BaseView):
    """
    Notebook UI for VPCs. Every public method renders a report and returns None; the data is on self.core (a
    VPCAnalyzer).
    """

    _render_html = staticmethod(_render_html)
    _GROUPS = {
        "🛜 The region's VPCs": ("vpcs",),
        "🔎 One VPC": ("vpc_info", "subnets", "routes", "security_groups", "endpoints", "inside"),
        "❓ Help": ("help", "next"),
    }
    _START = (
        ("vpcs()", "every VPC in the region and what runs in each"),
        ("vpc_info('vpc-name-or-id')", "whether what runs there can get out, what to fix, and what it costs"),
        ("subnets('vpc-name-or-id')", "each subnet's free addresses and its way out"),
    )
    _PROGRESS = ("Reading", "parts")

    def __init__(
        self,
        core: VPCAnalyzer | None = None,
        *,
        mode: str = "auto",
        max_rows: int = 50,
        progress: str = "auto",
    ):
        super().__init__(mode=mode, max_rows=max_rows, progress=progress)
        self.core: VPCAnalyzer = core or VPCAnalyzer()

    def _explain(self, code: str, message: str) -> str:
        """
        The AWS error message plus what to do about it.
        """
        text = message.rstrip() + ("" if message.rstrip().endswith((".", "!", "?")) else ".")
        if code in ("InvalidVpcID.NotFound", "InvalidVpcID.Malformed"):
            return f"{text} VPCs are regional (this is {self.core.region}): vpcs() lists them."
        if code in ("UnauthorizedOperation", "AccessDenied", "AccessDeniedException"):
            return f"{text} README lists the read-only IAM permissions each command needs."
        if code in ("RequestLimitExceeded", "Throttling", "ThrottlingException"):
            return f"{text} AWS throttled the call: wait a few seconds and retry."
        return message

    def _region_warnings(self, lived_in: list[VpcSummary]) -> list[tuple[str, str]]:
        """
        The warnings about each VPC where something runs, each sentence naming its VPC.
        """
        refs = [summary.vpc.id for summary in lived_in]
        with self._progress("Checking each VPC", unit="VPCs"):
            read = self.core._map(lambda ref: self.core.read(ref, traffic=False), refs)
        warnings = []
        for facts in read:
            for level, message in vpc_overview(facts, self.core.prices).findings:
                if level == "warn":
                    warnings.append((level, f"In {facts.vpc.label}, {message}"))
        return warnings

    @_friendly_errors
    def vpcs(self, *, check: bool = True) -> None:
        """
        Every VPC in the region: its range, subnets and zones, gateways, and what runs in it (Lambda functions,
        OpenSearch domains, instances...), the ones where something runs first, with what's wrong in each.

        check=False lists them without reading each VPC where something runs for its warnings.
        """
        with self._progress("Reading the region's VPCs", unit="parts"):
            listed = self.core.vpcs()
        lived_in = [s for s in listed.vpcs if s.interfaces]
        cards = [("VPCs", f"{len(listed.vpcs):,}"), ("With something running", f"{len(lived_in):,}"),
                 ("NAT gateways", f"{sum(s.nat_gateways for s in listed.vpcs):,}")]
        blocks: list[Any] = [_Title(f"VPCs in {listed.region}", "what runs in each, and how it gets out"),
                             _Cards(cards)]
        if check and lived_in:
            blocks.append(_Findings(self._region_warnings(lived_in),
                                    empty="Every VPC where something runs gets out, with nothing open to the internet."))
        blocks.append(vpcs_table(listed))
        blocks += [_Note(f"Its {part} couldn't be read ({code}): README lists the read-only permissions.", "warn")
                   for part, code in listed.errors.items()]
        first = lived_in[0].vpc if lived_in else (listed.vpcs[0].vpc if listed.vpcs else None)
        if first is not None:
            ref = first.name or first.id
            blocks.append(_Next([(_call("vpc_info", ref), "whether what runs there can get out, and what to fix"),
                                 (_call("subnets", ref), "each subnet's free addresses and way out")]))
        self._show(blocks)

    def _overview(self, vpc: str, days: int) -> VpcOverview:
        with self._progress(f"Reading {vpc}", unit="parts"):
            facts = self.core.read(vpc, days=days)
        return vpc_overview(facts, self.core.prices)

    def _info_cards(self, overview: VpcOverview) -> list[tuple[str, ...]]:
        numbers = overview.numbers
        broken = numbers.private_subnets - numbers.getting_out
        cards: list[tuple[str, ...]] = [("Private subnets that get out", f"{numbers.getting_out} of "
                                         f"{numbers.private_subnets}", "bad" if broken else "ok")]
        if numbers.fewest_free is not None:
            cards.append(("Fewest free addresses", f"{numbers.fewest_free:,}"))
        if numbers.nat_gb is not None and overview.facts.nat_gateways:
            cards.append((f"Through the NAT ({overview.facts.days}d)", f"{numbers.nat_gb:,.1f} GB"))
        cards += [("Running inside", f"{numbers.things:,}"), ("Cost a month", human_money(numbers.monthly))]
        return cards

    def _info_blocks(self, overview: VpcOverview) -> list[Any]:
        facts = overview.facts
        verdict = overview.verdict
        ref = facts.vpc.name or facts.vpc.id
        blocks: list[Any] = [
            _Title(f"{facts.vpc.label} in {facts.region}", f"{facts.vpc.id} · {facts.vpc.cidr} · "
                                                           f"{_plural(len(facts.subnets), 'subnet')}"),
            _Verdict(verdict.headline, verdict.detail, verdict.tone or "ok"),
            _Cards(self._info_cards(overview)),
            _Findings(overview.findings, empty="Nothing to fix: every subnet where something runs gets out."),
            ways_table(overview.ways),
        ]
        if overview.cost:
            blocks += [cost_table(overview.cost), _Note(_COST_NOTE)]
        blocks += error_notes(facts)
        blocks.append(_Next([(_call("subnets", ref), "each subnet's free addresses and route table"),
                             (_call("security_groups", ref), "what each security group lets in and out"),
                             (_call("inside", ref), "everything running in it, by subnet")]))
        return blocks

    @_friendly_errors
    def vpc_info(self, vpc: str, *, days: int = DEFAULT_DAYS) -> None:
        """
        One VPC at a glance: whether what runs in it can get out (a subnet routed to nowhere, or to an internet gateway
        where Lambda functions have no public address, makes calls hang), the fixes as commands to copy, where each
        subnet's traffic goes, and what it costs a month.

        days=7 reads the NAT gateways' traffic over a shorter window.
        """
        self._show(self._info_blocks(self._overview(vpc, days)))

    def _facts(self, vpc: str) -> VpcFacts:
        with self._progress(f"Reading {vpc}", unit="parts"):
            return self.core.read(vpc, traffic=False)

    @_friendly_errors
    def subnets(self, vpc: str) -> None:
        """
        A VPC's subnets: zone, range, how many free addresses each has left, its route table and whether it gets out,
        and what runs there.
        """
        blocks = subnets_blocks(self._facts(vpc))
        self._show(blocks + [_Next([(_call("vpc_info", vpc), "whether each subnet gets out, and what to fix")])])

    @_friendly_errors
    def routes(self, vpc: str) -> None:
        """
        A VPC's route tables: which subnets use each (a subnet without one uses the main table), where each sends
        internet traffic, and every route, a route to something that's gone marked.
        """
        self._show(routes_blocks(self._facts(vpc)))

    @_friendly_errors
    def security_groups(self, vpc: str) -> None:
        """
        A VPC's security groups: what each lets in and out, in words, and what uses it, with the rules that let the
        whole internet reach SSH, RDP or a database marked and the command that takes each away.
        """
        facts = self._facts(vpc)
        self._show(groups_blocks(facts, vpc_overview(facts, self.core.prices).findings))

    @_friendly_errors
    def endpoints(self, vpc: str) -> None:
        """
        A VPC's endpoints: the gateway endpoints that carry S3 and DynamoDB traffic free, and the interface endpoints
        (each billed by the hour in every zone) with whether they answer the service's usual name.
        """
        facts = self._facts(vpc)
        self._show(endpoints_blocks(facts, vpc_overview(facts, self.core.prices).findings))

    @_friendly_errors
    def inside(self, vpc: str) -> None:
        """
        What runs in a VPC, from its network interfaces: Lambda functions, OpenSearch domains, SageMaker notebooks,
        instances, load balancers and databases, each with its subnets and public addresses.
        """
        self._show(inside_blocks(self._facts(vpc)))
