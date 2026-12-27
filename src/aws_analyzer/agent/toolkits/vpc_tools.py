"""
The VPC toolkit: tools over VPCAnalyzer for whether what runs in a VPC can get out, and what its network costs. Which
VPCs there are and what runs in each (find_vpcs), one VPC's verdict, findings, NAT gateways, endpoints and cost
(vpc_details), each subnet's way out, with the route that takes it there and what's stranded in it (vpc_subnets), each
security group's rules and what uses it (vpc_security), and one thing's own way through the network, a Lambda function's
for one: its subnets, what its security groups let out and the endpoints it can use (network_path).

A Lambda function in a VPC has no public address, so in a subnet routed straight to an internet gateway its calls wait
until they time out: a function that times out now and then is often in such a subnet. network_path reads the function's
own subnets through the agent's Lambda toolkit when it has one, because functions with the same subnets and security
groups share network interfaces, and an interface names only one of them.

The summarize_* functions are pure: they run on any VpcList, VpcOverview or VpcFacts. VPC_TOOL_READS is what each tool
reads (its IAM permissions), for tools() and README. Every EC2 call is a Describe, which is free. The analyzer's types
are imported for the type hints only, since its module loads when the first tool runs (_vpc_module). VPCs are regional:
the toolkit reads the agent's region. Nothing here changes a route, a rule or a gateway: findings show the command.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _error_code
from ..._kit.fmt import _plural, human_money
from ..budget import Budget
from ..results import _with_permissions, clamp_count, model_findings
from .base import Toolkit

if TYPE_CHECKING:
    from ...vpc import (
        Endpoint, SecurityGroup, SubnetWay, Thing, VPCAnalyzer, VpcFacts, VpcList, VpcOverview,
    )

_METRICS = "cloudwatch:GetMetricData"
_REGION_READS = ("ec2:DescribeVpcs", "ec2:DescribeSubnets", "ec2:DescribeNatGateways", "ec2:DescribeInternetGateways",
                 "ec2:DescribeNetworkInterfaces")
_VPC_READS = (*_REGION_READS, "ec2:DescribeRouteTables", "ec2:DescribeVpcEndpoints", "ec2:DescribeSecurityGroups",
              "ec2:DescribeFlowLogs")
VPC_TOOL_READS: dict[str, tuple[str, ...]] = {
    "find_vpcs": _REGION_READS,
    "vpc_details": (*_VPC_READS, _METRICS),
    "vpc_subnets": _VPC_READS,
    "vpc_security": _VPC_READS,
    "network_path": (*_VPC_READS, "lambda:GetFunction"),
}
_DEFAULT_DAYS = 30
_MOST_DAYS = 90
_METRICS_PER_NAT = 2
_LISTED_VPCS = 50
_LISTED_SUBNETS = 80
_LISTED_GROUPS = 40
_LISTED_RULES = 20
_LISTED_THINGS = 40
_NOT_FOUND = frozenset({"InvalidVpcID.NotFound", "InvalidVpcID.Malformed"})


@dataclass
class Placed:
    """
    Where one thing is in a VPC: its kind ('lambda', 'instance', ...), its name, the IDs of its subnets and security
    groups, its public addresses, and how that's known ('its settings', or 'its network interfaces').
    """

    kind: str
    name: str
    subnets: list[str]
    groups: list[str]
    public_ips: list[str] = field(default_factory=list)
    known_from: str = "its network interfaces"


def _vpc_module() -> Any:
    """
    aws_analyzer.vpc, which the tools are built on. Loaded when a tool first needs it, so importing the agent loads no
    analyzer.
    """
    from ... import vpc

    return vpc


def _capped(out: dict[str, Any], key: str, rows: list[Any], most: int, hint: str) -> None:
    """
    Puts the first `most` rows in out[key], and says so when there are more: such a result isn't complete.
    """
    out[key] = rows[:most]
    if len(rows) > most:
        out["cut_short"] = True
        out["stopped_at"] = f"the first {most:,} of {len(rows):,} {key.replace('_', ' ')}: {hint}"


def _errors(facts: VpcFacts | VpcList) -> dict[str, str]:
    """
    The sections AWS refused, each with the permission it needs.
    """
    permission_for = _vpc_module().analyzer.permission_for
    return _with_permissions(facts.errors, {section: permission_for(section) for section in facts.errors})


def _thing_row(thing: Thing) -> dict[str, Any]:
    row: dict[str, Any] = {"kind": thing.kind, "name": thing.label}
    if thing.public_ips:
        row["public_ips"] = thing.public_ips
    return row


def summarize_vpcs(listed: VpcList) -> dict[str, Any]:
    """
    find_vpcs()'s answer: the region's VPCs, the ones where something runs first, with what's in each.
    """
    out: dict[str, Any] = {"region": listed.region, "vpcs_found": len(listed.vpcs)}
    rows = [{"name": each.vpc.name, "id": each.vpc.id, "cidr": each.vpc.cidr, "is_default": each.vpc.is_default,
             "subnets": each.subnets, "zones": each.zones, "nat_gateways": each.nat_gateways,
             "has_internet_gateway": each.has_internet_gateway, "running_in_it": dict(each.things)}
            for each in listed.vpcs]
    _capped(out, "vpcs", rows, _LISTED_VPCS, "name one with vpc_details")
    if listed.errors:
        out["errors"] = _errors(listed)
    return out


def _nat_rows(overview: VpcOverview) -> list[dict[str, Any]]:
    """
    Each NAT gateway: where it sits, whether it gets traffic out, and the GB it carried in the days read.
    """
    vpc = _vpc_module()
    facts = overview.facts
    problems = vpc.nat_problems(facts)
    zones, used = vpc.analysis.nat_zones(facts), vpc.analysis.nats_in_use(facts)
    rows = []
    for nat in facts.nat_gateways:
        carried = facts.nat_bytes.get(nat.id)
        rows.append({"id": nat.id, "name": nat.name, "zone": zones.get(nat.id, ""), "subnet": nat.subnet,
                     "state": nat.state, "gets_traffic_out": not problems[nat.id], "problem": problems[nat.id] or None,
                     "some_route_uses_it": nat.id in used,
                     "gb_carried": round(carried / 1024 ** 3, 1) if carried is not None else None})
    return rows


def _vpc_endpoint_row(endpoint: Endpoint) -> dict[str, Any]:
    row: dict[str, Any] = {"id": endpoint.id, "service": endpoint.service, "kind": endpoint.kind, "state": endpoint.state}
    if endpoint.kind == "Interface":
        row["private_dns"] = endpoint.private_dns
    else:
        row["route_tables"] = endpoint.route_tables
    return row


def summarize_vpc(overview: VpcOverview) -> dict[str, Any]:
    """
    vpc_details()'s answer: the verdict, the numbers behind it, the findings, the gateways and endpoints, what runs
    there, the cost by part and what's fine.
    """
    facts, numbers = overview.facts, overview.numbers
    internet = [gateway.id for gateway in facts.internet_gateways]
    out: dict[str, Any] = {
        "vpc": {"name": facts.vpc.name, "id": facts.vpc.id, "cidrs": facts.vpc.cidrs, "is_default": facts.vpc.is_default},
        "region": facts.region,
        "verdict": f"{overview.verdict.headline}. {overview.verdict.detail}".strip(),
        "days_of_nat_traffic": facts.days,
        "findings": model_findings(overview.findings),
        "checks_that_passed": overview.passing,
        "private_subnets": numbers.private_subnets, "private_subnets_that_get_out": numbers.getting_out,
        "fewest_free_addresses": {"free": numbers.fewest_free, "subnet": numbers.fewest_free_subnet},
        "nat_gb_a_month": round(numbers.nat_gb, 1) if numbers.nat_gb is not None else None,
        "internet_gateways": internet, "nat_gateways": _nat_rows(overview),
        "endpoints": [_vpc_endpoint_row(endpoint) for endpoint in facts.endpoints],
        "flow_logs": [{"id": log.id, "status": log.status, "goes_to": log.destination} for log in facts.flow_logs],
        "monthly_cost_usd": round(numbers.monthly, 2),
        "monthly_cost_by_part": [{"part": part.label, "usd": round(part.monthly, 2), "basis": part.basis}
                                 for part in overview.cost],
    }
    _capped(out, "running_in_it", [_thing_row(thing) for thing in overview.things], _LISTED_THINGS,
            "vpc_subnets says what runs in one subnet")
    if facts.errors:
        out["errors"] = _errors(facts)
    return out


def _route_rows(facts: VpcFacts, table: str) -> list[dict[str, str]]:
    found = next((each for each in facts.route_tables if each.id == table), None)
    routes = found.routes if found else []
    return [{"to": route.destination, "through": route.target, "state": route.state} for route in routes]


def _things_named(way: SubnetWay, *, stranded: bool) -> list[str]:
    """
    What runs in a subnet, or only what can't get out of it, by name.
    """
    interfaces = way.stranded if stranded else way.residents
    return [thing.label for thing in _vpc_module().analysis.things_in(interfaces)]


def _way_row(facts: VpcFacts, way: SubnetWay) -> dict[str, Any]:
    """
    One subnet as the model reads it: its way out in words, the route table and its routes, and who's stranded.
    """
    subnet = way.subnet
    table = next((each for each in facts.route_tables if each.id == way.table), None)
    row: dict[str, Any] = {
        "subnet": subnet.label, "id": subnet.id, "zone": subnet.zone, "cidr": subnet.cidr,
        "free_addresses": subnet.free_ips, "addresses": subnet.size,
        "way_out": _vpc_module().analysis.STATE_WORDS[way.state], "why": way.says,
        "route_table": {"id": way.table, "name": table.name if table else "",
                        "is_the_vpcs_main_table": bool(table and subnet.id not in table.subnets),
                        "routes": _route_rows(facts, way.table)},
        "running_in_it": _things_named(way, stranded=False), "cant_get_out": _things_named(way, stranded=True),
    }
    if way.fix:
        row["fix"] = way.fix
    if way.pays_nat_for:
        row["pays_the_nat_gateway_for"] = way.pays_nat_for
    return row


def _is_named(way: SubnetWay, wanted: str) -> bool:
    return wanted.lower() in (way.subnet.id.lower(), way.subnet.name.lower())


def summarize_subnets(facts: VpcFacts, subnet: str = "") -> dict[str, Any]:
    """
    vpc_subnets()'s answer: every subnet and its way out (or only the one named), those that can't get out first.
    """
    ways = _vpc_module().subnet_ways(facts)
    shown = [way for way in ways if _is_named(way, subnet)] if subnet else ways
    out: dict[str, Any] = {"vpc": facts.vpc.label, "region": facts.region, "subnets_found": len(ways)}
    if subnet and not shown:
        out["error"] = f"No subnet {subnet!r} in {facts.vpc.label}."
        out["close_names"] = [way.subnet.label for way in ways[:10]]
    shown = sorted(shown, key=lambda way: not way.fix)
    _capped(out, "subnets", [_way_row(facts, way) for way in shown], _LISTED_SUBNETS, "pass subnet= to read one")
    if facts.errors:
        out["errors"] = _errors(facts)
    return out


def _group_row(facts: VpcFacts, group: SecurityGroup) -> dict[str, Any]:
    """
    One security group: its rules in words, what uses it and what it opens to the whole internet.
    """
    analysis = _vpc_module().analysis
    users = [interface for interface in facts.interfaces if group.id in interface.groups]
    inbound = [analysis.rule_words(rule, "from") for rule in group.inbound]
    outbound = [analysis.rule_words(rule, "to") for rule in group.outbound]
    row: dict[str, Any] = {
        "group": group.name, "id": group.id, "description": group.description,
        "lets_in": inbound[:_LISTED_RULES], "lets_out": outbound[:_LISTED_RULES],
        "lets_https_out_to_anywhere": analysis.egress_https(group),
        "used_by": [_thing_row(thing) for thing in analysis.things_in(users)],
    }
    hidden = max(len(inbound), len(outbound)) - _LISTED_RULES
    if hidden > 0:
        row["rules_left_out"] = hidden
    doors = _vpc_module().open_doors([group], facts.interfaces)
    if doors:
        row["open_to_the_internet"] = [
            {"what": door.opens, "close_it": analysis.revoke_command(door, facts.region)} for door in doors]
    return row


def summarize_security(facts: VpcFacts, group: str = "") -> dict[str, Any]:
    """
    vpc_security()'s answer: every security group (or only the one named), those open to the internet first.
    """
    wanted = group.lower()
    groups = [each for each in facts.security_groups if not wanted or wanted in (each.id.lower(), each.name.lower())]
    out: dict[str, Any] = {"vpc": facts.vpc.label, "region": facts.region, "groups_found": len(facts.security_groups)}
    if group and not groups:
        out["error"] = f"No security group {group!r} in {facts.vpc.label}."
        out["close_names"] = [each.name for each in facts.security_groups[:10]]
    rows = sorted((_group_row(facts, each) for each in groups), key=lambda row: "open_to_the_internet" not in row)
    _capped(out, "security_groups", rows, _LISTED_GROUPS, "pass group= to read one")
    if facts.errors:
        out["errors"] = _errors(facts)
    return out


def placed_by_interfaces(facts: VpcFacts, name: str) -> Placed | None:
    """
    Where something is, from the network interfaces that carry its name, or None when none does.
    """
    own = [interface for interface in facts.interfaces if interface.owner.lower() == name.lower()]
    if not own:
        return None
    return Placed(own[0].kind, own[0].owner, list(dict.fromkeys(i.subnet for i in own)),
                  list(dict.fromkeys(group for i in own for group in i.groups)),
                  [i.public_ip for i in own if i.public_ip])


def _usable_endpoints(facts: VpcFacts, tables: set[str]) -> list[dict[str, Any]]:
    """
    The endpoints something routed by these tables can use: every interface endpoint of the VPC, and the gateway
    endpoints on its own route tables.
    """
    return [_vpc_endpoint_row(endpoint) for endpoint in facts.endpoints
            if endpoint.kind == "Interface" or tables & set(endpoint.route_tables)]


def summarize_path(facts: VpcFacts, placed: Placed) -> dict[str, Any]:
    """
    network_path()'s answer: each subnet the thing is in with its way out, what its security groups let out, the
    endpoints it can use, and in how many of its subnets it can't reach the internet.
    """
    vpc = _vpc_module()
    ways = [way for way in vpc.subnet_ways(facts) if way.subnet.id in placed.subnets]
    broken = [way for way in ways if way.fix and not placed.public_ips]
    groups = [group for group in facts.security_groups if group.id in placed.groups]
    out: dict[str, Any] = {
        "name": placed.name, "kind": placed.kind, "vpc": facts.vpc.label, "region": facts.region,
        "known_from": placed.known_from, "public_ips": placed.public_ips,
        "subnets_it_is_in": len(ways), "subnets_it_cant_get_out_of": len(broken),
        "subnets": [_way_row(facts, way) for way in ways],
        "security_groups": [{"group": group.name, "id": group.id,
                             "lets_https_out_to_anywhere": vpc.analysis.egress_https(group),
                             "lets_out": [vpc.analysis.rule_words(rule, "to") for rule in group.outbound][:_LISTED_RULES]}
                            for group in groups],
        "endpoints_it_can_use": _usable_endpoints(facts, {way.table for way in ways}),
    }
    if broken and placed.kind == "lambda":
        out["what_it_means"] = (f"Lambda spreads a function's runs over its subnets, so about {len(broken)} run"
                                f"{'s' if len(broken) > 1 else ''} in {len(ways)} can't reach the internet, and what they "
                                "call waits until it times out.")
    if facts.errors:
        out["errors"] = _errors(facts)
    return out


class VPCToolkit(Toolkit):
    """
    The agent's tools for Amazon VPC, reading through VPCAnalyzer: `analyzer` is one to use (else one is made on the
    agent's session, in its region). With the Lambda toolkit beside it, network_path reads a function's own subnets.
    """

    name = "vpc"
    title = "VPC"
    reads = VPC_TOOL_READS
    service = "ec2"
    services = {"GetMetricData": "cloudwatch", "GetFunction": "lambda"}
    view = "VPCView"
    privacy = "VPC: names, addresses, routes and security group rules; never what's inside the traffic."
    covers = ("Amazon VPC: which VPCs there are and what runs in each, whether each subnet can get out and by which "
              "route, what a Lambda function or anything else in a VPC can reach, NAT gateways, endpoints, security "
              "groups open to the internet, free addresses and what the network costs.")

    def view_class(self) -> type:
        """
        VPCView, whose commands the agent's findings can name.
        """
        return _vpc_module().VPCView

    def make_analyzer(self, session: Any) -> VPCAnalyzer:
        return _vpc_module().VPCAnalyzer(session)

    @property
    def analyzer(self) -> VPCAnalyzer:
        """
        The VPCAnalyzer the tools read through, made on first use and hooked to the read-only guard.
        """
        return super().analyzer

    def instructions(self, budget: Budget) -> str:
        return f"""\
Amazon VPC
- VPCs are regional: these tools read {self._region_text()}. Name a VPC by its Name tag or ID.
- For "is my network OK" or "what does it cost", start with vpc_details: its findings say what's wrong and the command
  that fixes it. vpc_subnets gives each subnet's routes and what's stranded in it, vpc_security each group's rules.
- For "can X reach the internet" or "why does X time out", network_path(X) gives its subnets, their ways out, what its
  security groups let out and the endpoints it can use.
- A subnet routed to an internet gateway gets out only what has a public address. Lambda never gives a function one,
  so there its calls hang until they time out. Route tables say what's set up now, not when it was changed: these
  tools can't tell who changed a route or when, and can't see whether a packet arrived (only flow logs record that).
- An interface names one Lambda function, though functions with the same subnets and security groups share it.{self._lambda_line()}
- Nothing here changes a route, a rule or a gateway: give the command to run."""

    def _lambda_line(self) -> str:
        """
        The prompt's line on tying a subnet to a function's timeouts, when the agent has the Lambda tools.
        """
        if self.peer("lambda") is None:
            return ""
        return """
- When a function is stranded in a subnet, check that it hurts: function_errors(function) shows whether its runs time
  out. Say the subnet is behind the timeouts only when the code calls something outside the VPC, and otherwise that it
  may be: a stranded subnet explains a share of the runs, never all of them unless every subnet is stranded."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        """
        find_vpcs, vpc_details, vpc_subnets, vpc_security and network_path: methods whose type hints and docstrings tell
        the model how to call them, each reading through VPCAnalyzer and returning a compact, JSON-ready summary.
        """
        return [self.find_vpcs, self.vpc_details, self.vpc_subnets, self.vpc_security, self.network_path]

    def find_vpcs(self) -> dict[str, Any]:
        """
        Lists the VPCs in the region, the ones where something runs first: each one's name, ID and address range, how
        many subnets, zones and NAT gateways it has, whether it has an internet gateway, and how many Lambda functions,
        instances, databases and other things run in it. Whether they can get out is vpc_details' to say.
        """
        listed = self.analyzer.vpcs()
        out = summarize_vpcs(listed)
        lived_in = sum(1 for each in listed.vpcs if each.interfaces)
        out["_summary"] = f"{_plural(len(listed.vpcs), 'VPC')}, {lived_in:,} with something running"
        out["_next"] = [(self._view_call("vpcs"), "every VPC and what runs in it")]
        return out

    def vpc_details(self, vpc: str, days: int = _DEFAULT_DAYS) -> dict[str, Any]:
        """
        One VPC's health: a verdict, the findings with the commands that fix them (subnets with no way out, S3 traffic
        paying a NAT gateway, NAT gateways nothing uses, few free addresses, security groups open to the internet), the
        checks that passed, its NAT gateways (whether each gets traffic out, GB carried), endpoints and flow logs, what
        runs in it, and its estimated monthly cost by part. vpc: its Name tag or ID. days: how many whole days of NAT
        traffic to read, 30 unless told.
        """
        core = self.analyzer
        facts = core.read(vpc, days=clamp_count(days, _DEFAULT_DAYS, _MOST_DAYS))
        self._count_cloudwatch(_METRICS_PER_NAT * sum(nat.state == "available" for nat in facts.nat_gateways))
        overview = _vpc_module().vpc_overview(facts, core.prices)
        out = summarize_vpc(overview)
        warnings = sum(level == "warn" for level, _ in overview.findings)
        out["_summary"] = (f"{overview.verdict.headline}, about {human_money(overview.numbers.monthly)}/month"
                           + (f", {_plural(warnings, 'warning')}" if warnings else ""))
        out["_next"] = [(self._view_call("vpc_info", facts.vpc.label), "whether it gets out, what to fix and its cost")]
        return out

    def vpc_subnets(self, vpc: str, subnet: str = "") -> dict[str, Any]:
        """
        Each subnet of a VPC and its way out, those that can't get out first: whether it gets out and why, its route
        table with every route, its zone and free addresses, what runs in it, what of that can't get out, and the
        command that fixes it. vpc: its Name tag or ID. subnet: only this one, by its Name tag or ID ('' for all).
        """
        facts = self._read(vpc)
        out = summarize_subnets(facts, str(subnet or "").strip())
        stranded = [row["subnet"] for row in out["subnets"] if row.get("fix")]
        out["_summary"] = (f"{_plural(len(out['subnets']), 'subnet')}, "
                           + (f"no way out of {', '.join(stranded[:3])}" if stranded else "none of them broken"))
        out["_next"] = [(self._view_call("routes", facts.vpc.label), "each subnet's way out and every route")]
        return out

    def vpc_security(self, vpc: str, group: str = "") -> dict[str, Any]:
        """
        A VPC's security groups, those open to the internet first: what each lets in and out in words, whether it lets
        HTTPS out, what uses it (with the public addresses that can be reached), and for a rule that lets anyone in to
        SSH, a database or every port, the command that takes it away. vpc: its Name tag or ID. group: only this one, by
        its name or ID ('' for all).
        """
        facts = self._read(vpc)
        out = summarize_security(facts, str(group or "").strip())
        opened = [row["group"] or row["id"] for row in out["security_groups"] if "open_to_the_internet" in row]
        out["_summary"] = (f"{_plural(len(out['security_groups']), 'security group')}, "
                           + (f"{', '.join(opened[:3])} open to the internet" if opened else "none open to the internet"))
        out["_next"] = [(self._view_call("security_groups", facts.vpc.label), "what each group lets in")]
        return out

    def network_path(self, name: str, vpc: str = "") -> dict[str, Any]:
        """
        What one thing in a VPC can reach: a Lambda function, an EC2 instance (by its ID), an OpenSearch domain, a load
        balancer or a database. The subnets it's in and each one's way out, in how many of them it can't get out, what
        its security groups let out, and the VPC endpoints it can use. Use it when something in a VPC times out. name:
        the thing's exact name. vpc: the VPC's Name tag or ID; leave it out for a Lambda function, whose settings name it.
        """
        wanted, errors = str(name or "").strip(), {}
        placed, vpc_id = self._placed_function(wanted, errors)
        where = str(vpc or "").strip() or vpc_id
        if not where:
            return self._no_vpc(wanted, placed, errors)
        facts = self._read(where)
        if placed is None or facts.vpc.id != vpc_id:
            placed = placed_by_interfaces(facts, wanted)
        if placed is None:
            running = [thing.label for thing in _vpc_module().things(facts)]
            return {"error": f"Nothing called {wanted!r} has a network interface in {facts.vpc.label}.",
                    "running_in_it": running[:_LISTED_THINGS], **({"errors": errors} if errors else {})}
        out = summarize_path(facts, placed)
        if errors:
            out["errors"] = {**out.get("errors", {}), **errors}
        stuck, of = out["subnets_it_cant_get_out_of"], out["subnets_it_is_in"]
        out["_summary"] = (f"can't get out of {stuck:,} of its {_plural(of, 'subnet')}" if stuck
                           else f"no broken way out in its {_plural(of, 'subnet')}")
        out["_next"] = [(self._view_call("vpc_info", facts.vpc.label), "whether what runs there can get out")]
        return out

    def _read(self, vpc: str) -> VpcFacts:
        """
        A VPC's parts, without its NAT gateways' traffic, which only its cost needs.
        """
        return self.analyzer.read(vpc, traffic=False)

    def _placed_function(self, name: str, errors: dict[str, str]) -> tuple[Placed | None, str]:
        """
        A Lambda function's place from its own settings and its VPC's ID, through the agent's Lambda toolkit: (None, '')
        without one, or for something that isn't a function in this region. A read that's refused goes in `errors`.
        """
        peer = self.peer("lambda")
        if peer is None or not name:
            return None, ""
        try:
            function = peer.analyzer.function(name, region=self.analyzer.region)
        except ClientError as exc:
            if _error_code(exc) not in ("ResourceNotFoundException", "ValidationException"):
                errors["function"] = f"{_error_code(exc)} (needs lambda:GetFunction)"
            return None, ""
        except (BotoCoreError, ValueError) as exc:
            errors["function"] = type(exc).__name__
            return None, ""
        placed = Placed("lambda", function.name, function.subnets, function.security_groups, known_from="its settings")
        return placed, function.vpc_id or ""

    def _no_vpc(self, name: str, placed: Placed | None, errors: dict[str, str]) -> dict[str, Any]:
        """
        network_path()'s answer without a VPC to look in: a function outside any reaches the internet by itself.
        """
        if placed is not None:
            return {"name": placed.name, "kind": "lambda", "vpc": None, "region": self.analyzer.region,
                    "what_it_means": "This function isn't in a VPC: Lambda's own network takes its calls out, so no "
                                     "route table, NAT gateway or security group of yours is in their way.",
                    "_summary": "not in a VPC"}
        return {"error": f"Which VPC is {name!r} in? Pass vpc=, its Name tag or ID: find_vpcs lists them.",
                **({"errors": errors} if errors else {})}

    def not_found(self, exc: ClientError, arguments: dict[str, Any]) -> dict[str, Any] | None:
        """
        A tool's answer when a VPC's ID isn't there: the VPCs there are.
        """
        if _error_code(exc) not in _NOT_FOUND:
            return None
        try:
            names = [each.vpc.label for each in self.analyzer.vpcs().vpcs]
        except (ClientError, BotoCoreError):
            names = []
        return {"error": f"No VPC {arguments.get('vpc')!r} in {self.analyzer.region}. VPCs are regional.",
                "close_names": names[:5], "hint": "Use one of close_names, or find_vpcs to list them."}
