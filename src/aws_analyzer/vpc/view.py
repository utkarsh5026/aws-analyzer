"""
VPCView: the notebook UI, which renders what VPCAnalyzer returns as cards, findings and tables. In the browser tab
(aws-analyzer serve) the same reports are drawn from their blocks.
"""

from __future__ import annotations

from typing import Any

from .._kit.blocks import _Cards, _Findings, _Next, _Note, _Table, _Text, _Title, _Tone, _Verdict
from .._kit.fmt import _plural, human_money
from .._kit.render import _call
from .._kit.view import _BaseView, _friendly_errors

from .analysis.cost import monthly_total, network_costs
from .analysis.findings import exposure_findings, exposures, network_findings, reach_findings
from .analysis.firewall import rule_words
from .analysis.reach import reach_summary
from .analysis.routing import subnet_exit
from .analyzer import VPCAnalyzer
from .helpers import label
from .models import CostLine, Network, Path, Reach, Vpc
from .style import _render_html

_ROLE_TONES = {"public": "ok", "private": "ok", "isolated": "warn"}
_VERDICT_TONES = {"ok": "ok", "blocked": "bad", "unknown": "warn"}
_TRY_WORDS = {"internet": "the internet", "s3": "S3", "dynamodb": "DynamoDB"}
_NAT_NOTE = ("NAT gateway data is CloudWatch's daily numbers (whole UTC days), scaled to a 30-day month. Costs are "
             "estimates at list prices: NAT gateways $0.045/hour and $0.045/GB, public IPv4 $0.005/hour, interface "
             "endpoints $0.01/hour in each zone; gateway endpoints, subnets and security groups are free.")


def _error_notes(network: Network, *, cost_note: bool = True) -> list[Any]:
    notes: list[Any] = [_Note(f"Its {part} couldn't be read ({code}), so the report leaves them out: README lists "
                              "the read-only permissions.", "warn")
                        for part, code in network.errors.items()]
    if network.metrics_read:
        notes.append(_Note(f"Read {network.metrics_read:,} CloudWatch metrics (about "
                           f"{human_money(network.metrics_read * 0.00001)})." + (f" {_NAT_NOTE}" if cost_note else "")))
    return notes


def _cost_table(lines: list[CostLine]) -> list[Any]:
    if not lines:
        return []
    rows = [[line.part, line.resource, human_money(line.monthly), line.basis] for line in lines]
    return [_Table(["What", "Resource", "$ / month", "How"], rows, title="What it costs")]


def _first_private(network: Network) -> str:
    """
    A subnet worth testing a connection from: a private one, else any.
    """
    for subnet in network.subnets:
        if subnet_exit(network, subnet.id).role == "private":
            return subnet.id
    return network.subnets[0].id if network.subnets else ""


class VPCView(_BaseView):
    """
    Notebook UI for VPCs. Every public method renders a report and returns None; the data is on self.core (a
    VPCAnalyzer).
    """

    _render_html = staticmethod(_render_html)
    _GROUPS = {
        "🗺️ The network": ("overview", "vpc_info"),
        "🔌 Can it connect?": ("reach",),
        "🛡️ What's open": ("open_ports",),
        "❓ Help": ("help", "next"),
    }
    _START = (
        ("overview()", "every VPC in the region: what it costs and what needs attention"),
        ("reach('lambda:my-function', to='s3')", "whether a function or notebook can reach S3, the internet, an "
                                                 "address, and what stops it"),
        ("open_ports()", "the ports open to the whole internet"),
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
        if code.endswith(".NotFound") or code in ("ResourceNotFoundException", "ValidationException"):
            return f"{text} VPCs, functions and notebooks are regional (this is {self.core.region}): overview() lists them."
        if code in ("UnauthorizedOperation", "AccessDenied", "AccessDeniedException") or "not authorized" in message:
            return f"{text} README lists the read-only IAM permissions each command needs."
        if code in ("RequestLimitExceeded", "ThrottlingException", "Throttling"):
            return f"{text} AWS throttled the call: wait a few seconds and retry."
        return message

    @_friendly_errors
    def overview(self, *, days: int = 7) -> None:
        """
        Every VPC in the region: its subnets and how full they are, how it reaches the internet, what its NAT
        gateways, endpoints and public addresses cost a month, and what needs attention first (idle NAT gateways,
        S3 traffic paying NAT prices, ports open to the internet).

        days=30 reads a month of NAT gateway traffic.
        """
        with self._progress("Reading the network", unit="parts"):
            network = self.core.network(days=days)
        self._show(self._overview_blocks(network))

    def _vpc_row(self, network: Network, vpc: Vpc, prices: dict[str, float]) -> list[Any]:
        own = network.in_vpc(vpc.id)
        roles = {subnet_exit(own, s.id).role for s in own.subnets}
        free = sum(s.free_ips for s in own.subnets)
        name = f"{vpc.name or '-'}{' (default)' if vpc.is_default else ''}"
        return [vpc.id, name, ", ".join(vpc.cidrs), f"{len(own.subnets):,}", f"{free:,}",
                ", ".join(sorted(roles)) or "-", f"{len(own.nat_gateways):,}", f"{len(own.endpoints):,}",
                human_money(monthly_total(network_costs(own, prices)))]

    def _overview_blocks(self, network: Network) -> list[Any]:
        if not network.vpcs:
            return [_Title(f"VPCs in {network.region}"), *_error_notes(network),
                    _Note(f"No VPCs in {network.region}. They're regional: VPCAnalyzer(region='...') looks elsewhere.")]
        prices = self.core.prices
        findings = network_findings(network, prices)
        costs = network_costs(network, prices)
        warned = " ".join(m for level, m in findings if level == "warn")
        rows = [self._vpc_row(network, vpc, prices) for vpc in network.vpcs]
        busiest = max(network.vpcs, key=lambda v: (not v.is_default, sum(s.vpc_id == v.id for s in network.subnets)))
        return [
            _Title(f"VPCs in {network.region}", f"NAT traffic over the last {_plural(network.days, 'day')} · "
                                                f"{self._price_basis()}"),
            _Cards([("VPCs", f"{len(network.vpcs):,}"), ("Subnets", f"{len(network.subnets):,}"),
                    ("NAT gateways", f"{len(network.nat_gateways):,}", "warn" if "NAT gateway" in warned else ""),
                    ("Open to the internet", f"{sum(e.risky for e in exposures(network)):,}",
                     "warn" if "from anywhere" in warned else ""),
                    ("Est. $ / month", human_money(monthly_total(costs)))]),
            _Findings(findings, empty="No idle NAT gateways or addresses, no full subnets, nothing risky open."),
            _Table(["VPC", "Name", "Range", "Subnets", "Free addresses", "Subnets reach out", "NAT", "Endpoints",
                    "$ / month"], rows, title="VPCs"),
            *_cost_table(costs),
            *_error_notes(network),
            _Next([(_call("vpc_info", busiest.id), "its subnets, routes, gateways and what each costs"),
                   (_call("reach", _first_private(network.in_vpc(busiest.id)) or "subnet-...", to="s3"),
                    "whether a subnet reaches S3, and the step that stops it"),
                   (_call("open_ports"), "every port open to the internet")]),
        ]

    @_friendly_errors
    def vpc_info(self, vpc: str | None = None, *, days: int = 7) -> None:
        """
        One VPC (its ID or Name tag; the default VPC when there's one and none is named): each subnet, how full it
        is and how it reaches the internet, its route tables, gateways and endpoints, its security groups, what it
        costs a month, and what needs attention.

        days=30 reads a month of NAT gateway traffic.
        """
        with self._progress("Reading the VPC", unit="parts"):
            network = self.core.network(vpc or None, days=days)
        self._show(self._vpc_blocks(network))

    def _subnet_rows(self, network: Network) -> tuple[list[list[Any]], list[float]]:
        rows, bars = [], []
        for subnet in sorted(network.subnets, key=lambda s: (s.zone, s.cidr)):
            way = subnet_exit(network, subnet.id)
            rows.append([subnet.id, subnet.name or "-", subnet.zone, subnet.cidr,
                         f"{subnet.free_ips:,} of {subnet.size:,}", _Tone(way.role, _ROLE_TONES.get(way.role, "")),
                         way.target or "-", way.table_id or "-"])
            bars.append(subnet.used_share)
        return rows, bars

    def _gateway_rows(self, network: Network) -> list[list[Any]]:
        rows: list[list[Any]] = [["Internet gateway", label(g.id, g.name), "attached", "-"]
                                 for g in network.internet_gateways]
        for nat in network.nat_gateways:
            rows.append(["NAT gateway", label(nat.id, nat.name), nat.state, f"in {nat.subnet_id}, from {nat.public_ip}"])
        for endpoint in network.endpoints:
            where = ", ".join(endpoint.route_table_ids or endpoint.subnet_ids) or "-"
            rows.append([f"{endpoint.kind} endpoint", f"{endpoint.id} ({endpoint.service})", endpoint.state, where])
        return rows

    def _route_rows(self, network: Network) -> list[list[Any]]:
        rows = []
        for table in network.route_tables:
            used = ", ".join(s.id for s in network.subnets_using(table)) or "-"
            routes = "; ".join(f"{r.destination} -> {r.target}" + (" (blackhole)" if r.state == "blackhole" else "")
                               for r in table.routes)
            rows.append([label(table.id, table.name) + (" (main)" if table.is_main else ""), used, routes])
        return rows

    def _group_rows(self, network: Network) -> list[list[Any]]:
        in_use = {g: sum(g in i.group_ids for i in network.interfaces) for g in (s.id for s in network.security_groups)}
        return [[group.id, group.name, "; ".join(rule_words(r) for r in group.inbound) or "nothing",
                 "; ".join(rule_words(r, outbound=True) for r in group.outbound) or "nothing", f"{in_use[group.id]:,}"]
                for group in network.security_groups]

    def _vpc_cards(self, network: Network, findings: list[tuple[str, str]], costs: list[CostLine]) -> list[Any]:
        roles = [subnet_exit(network, s.id).role for s in network.subnets]
        warned = " ".join(m for level, m in findings if level == "warn")
        free = sum(s.free_ips for s in network.subnets)
        return [("Subnets", f"{roles.count('public')} public · {roles.count('private')} private · "
                            f"{roles.count('isolated')} isolated"),
                ("Free addresses", f"{free:,}", "warn" if "addresses free" in warned else ""),
                ("NAT gateways", f"{len(network.nat_gateways):,}", "warn" if "NAT gateway" in warned else ""),
                ("Endpoints", f"{len(network.endpoints):,}"),
                ("Est. $ / month", human_money(monthly_total(costs)))]

    def _vpc_blocks(self, network: Network) -> list[Any]:
        vpc = network.vpcs[0] if network.vpcs else None
        if vpc is None:
            return [_Title("VPC"), *_error_notes(network), _Note("The VPC couldn't be read.", "warn")]
        prices = self.core.prices
        findings = network_findings(network, prices)
        costs = network_costs(network, prices)
        subnet_rows, bars = self._subnet_rows(network)
        tested = _first_private(network)
        return [
            _Title(f"VPC {label(vpc.id, vpc.name)}", f"{', '.join(vpc.cidrs)} · {network.region}"
                                                     f"{' · the default VPC' if vpc.is_default else ''} · "
                                                     f"{self._price_basis()}"),
            _Cards(self._vpc_cards(network, findings, costs)),
            _Findings(findings, empty="Nothing needs attention: no idle NAT gateways, full subnets or risky ports."),
            _Table(["Subnet", "Name", "Zone", "Range", "Free addresses", "Reaches out", "Through", "Route table"],
                   subnet_rows, title="Subnets", bars=bars, bar_label="Addresses used"),
            _Table(["Kind", "Gateway or endpoint", "State", "Where"], self._gateway_rows(network),
                   title="Gateways and endpoints"),
            *_cost_table(costs),
            _Table(["Route table", "Used by", "Routes"], self._route_rows(network), title="Route tables",
                   collapsed=True),
            _Table(["Security group", "Name", "Lets in", "Lets out", "Interfaces"], self._group_rows(network),
                   title="Security groups", collapsed=True),
            *_error_notes(network),
            _Next([(_call("reach", tested or "subnet-...", to="internet"), "whether that subnet reaches the internet"),
                   (_call("reach", tested or "subnet-...", to="s3"), "and S3, through an endpoint or the NAT gateway"),
                   (_call("open_ports", vpc.id), "the ports this VPC opens to the internet")]),
        ]

    @_friendly_errors
    def reach(self, source: str, *, to: str = "internet") -> None:
        """
        Whether something can connect: a Lambda function ('lambda:orders-etl'), a SageMaker notebook
        ('notebook:research'), an instance or a subnet, to the internet, an AWS service or an address. Shows the
        path from each subnet it uses (security groups, network ACL, route, NAT gateway or endpoint), the step that
        stops it and the command that fixes it.

        to='s3' or 'bedrock-runtime' checks an AWS service; to='pypi.org' a website; to='10.0.3.4:5432' an address
        and port inside the VPC.
        """
        with self._progress("Following the path", unit="parts"):
            found = self.core.reach(source, to)
        self._show(self._reach_blocks(found, source))

    def _path_table(self, path: Path) -> _Table:
        rows = [[step.kind, step.resource, _Tone(step.verdict, _VERDICT_TONES.get(step.verdict, "")), step.says]
                for step in path.steps]
        where = f"From {path.subnet_id}" if path.subnet_id else "The way out"
        via = f" · through {path.via}" if path.via and path.verdict == "ok" else ""
        return _Table(["Step", "Resource", "", "What happens"], rows, title=f"{where}{via}", prose_cols=(3,),
                      sortable=False)

    def _reach_verdict(self, found: Reach) -> _Verdict:
        summary = reach_summary(found)
        return _Verdict(summary.headline, summary.detail, summary.tone)

    def _fixes(self, found: Reach) -> list[Any]:
        fixes = []
        for path in found.paths:
            stopped = path.stopped_at
            if stopped is not None and stopped.fix and stopped.fix not in fixes:
                fixes.append(stopped.fix)
        return [_Text("\n\n".join(fixes), title="The fix", code=True)] if fixes else []

    def _reach_blocks(self, found: Reach, source: str) -> list[Any]:
        findings = reach_findings(found, self.core.prices)
        subnets = sum(1 for p in found.paths if p.subnet_id)
        blocks: list[Any] = [
            _Title(f"Can the {found.source.label} reach {found.destination.label}?",
                   f"{found.region} · {found.source.vpc_id or 'not in a VPC'} · "
                   f"{_plural(subnets, 'subnet')} checked · worked out from what EC2 says, not a test connection"),
            self._reach_verdict(found),
            _Findings(findings),
            *self._fixes(found),
            *[self._path_table(path) for path in found.paths],
            *[_Note(f"Its {part} couldn't be read ({code}), so a step may show as unknown: README lists the "
                    "read-only permissions.", "warn") for part, code in found.errors.items()],
            _Note("Worked out from the security groups, network ACLs and route tables as EC2 describes them. It can't "
                  "see an endpoint's policy, a bucket policy, DNS, or past a transit gateway or firewall appliance."),
        ]
        tried = found.destination.service or found.destination.kind
        others = [t for t in ("internet", "s3", "dynamodb") if t != tried]
        nexts = [(_call("reach", source, to=other), f"and to {_TRY_WORDS[other]}?") for other in others[:2]]
        if found.source.vpc_id:
            nexts.append((_call("vpc_info", found.source.vpc_id), "the VPC it's in"))
        return blocks + [_Next(nexts)]

    @_friendly_errors
    def open_ports(self, vpc: str | None = None) -> None:
        """
        Every security group rule that lets a port in from the whole internet (0.0.0.0/0 or ::/0), the risky ones
        first (SSH, Remote Desktop, databases, Jupyter, every port), with how many interfaces each group is on and
        the command that narrows it.
        """
        with self._progress("Reading security groups", unit="parts"):
            network = self.core.network(vpc or None, traffic=False)
        self._show(self._open_blocks(network, vpc))

    def _open_blocks(self, network: Network, vpc: str | None) -> list[Any]:
        found = exposures(network)
        where = network.vpcs[0].id if vpc and network.vpcs else network.region
        rows = [[e.group.id, e.group.name, e.ports, e.rule.peer, f"{e.in_use:,}",
                 _Tone("risky", "bad") if e.risky else _Tone("web", "")] for e in found]
        risky = sum(e.risky for e in found)
        blocks: list[Any] = [
            _Title(f"Open to the internet in {where}", "security group rules that let anyone in"),
            _Cards([("Rules open to all", f"{len(found):,}"),
                    ("Risky ports", f"{risky:,}", "bad" if risky else "ok"),
                    ("Groups in use", f"{len({e.group.id for e in found if e.in_use}):,}")]),
            _Findings(exposure_findings(found) if found else [],
                      empty="No security group lets a port in from the whole internet."),
        ]
        if rows:
            blocks.append(_Table(["Security group", "Name", "Ports", "From", "Interfaces", "Risk"], rows,
                                 title="Rules open to the internet"))
        return blocks + _error_notes(network, cost_note=False) + [
            _Next([(_call("overview"), "every VPC and what needs attention")])]
