"""
VPCAnalyzer: talks to EC2 (the VPC and its parts, read with Describe calls) and CloudWatch (how much each NAT gateway
carried) and returns the dataclasses in models. Never prints, and reads only: every fix the reports show is a command
to copy.
"""

from __future__ import annotations

import difflib
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError, NoRegionError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.errors import _error_code, _Hint
from .._kit.fmt import _utcnow

from .analysis import (
    kind_counts, mark_own_interfaces, parse_endpoint, parse_flow_log, parse_interface, parse_internet_gateway, parse_nat_gateway,
    parse_route_table, parse_security_group, parse_subnet, parse_vpc, things_in,
)
from .helpers import parse_vpc_ref
from .models import DayBytes, Interface, NatGateway, Vpc, VpcFacts, VpcList, VpcSummary
from .prices import VPC_PRICES

DEFAULT_DAYS = 30
_DAY_SECONDS = 86_400
_NAT_METRICS = ("BytesOutToDestination", "BytesOutToSource")

_PERMISSIONS = {"subnets": "ec2:DescribeSubnets", "routes": "ec2:DescribeRouteTables",
                "nat": "ec2:DescribeNatGateways", "gateways": "ec2:DescribeInternetGateways",
                "endpoints": "ec2:DescribeVpcEndpoints", "groups": "ec2:DescribeSecurityGroups",
                "interfaces": "ec2:DescribeNetworkInterfaces", "flow_logs": "ec2:DescribeFlowLogs",
                "metrics": "cloudwatch:GetMetricData"}


def _midnight_after(moment: datetime) -> datetime:
    """
    The UTC midnight that ends the day `moment` is in, so a window of whole days includes today.
    """
    return moment.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)


def _vpc_filter(vpc_id: str) -> list[dict[str, Any]]:
    return [{"Name": "vpc-id", "Values": [vpc_id]}]


def _by_vpc(items: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """
    EC2's answers grouped by the VPC they're in: by VpcId, by each attachment for an internet gateway, and by the
    resource a flow log records.
    """
    grouped: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        attached = [a.get("VpcId", "") for a in item.get("Attachments") or []]
        owners = [item["VpcId"]] if item.get("VpcId") else attached or [item.get("ResourceId", "")]
        for owner in owners:
            grouped.setdefault(owner, []).append(item)
    return grouped


def _still_there(parts: list[Any]) -> list[Any]:
    """
    The NAT gateways or endpoints that aren't deleted or on their way out.
    """
    return [part for part in parts if part.state not in ("deleted", "deleting")]


def permission_for(section: str) -> str:
    """
    The IAM permission a section of the read needs.
    """
    return _PERMISSIONS.get(section, "")


def _summaries(vpcs: list[Vpc], subnets: list[dict[str, Any]], nats: list[NatGateway], gateways: set[str],
               interfaces: dict[str, list[Interface]]) -> list[VpcSummary]:
    """
    Each VPC with how many subnets, zones, NAT gateways and things in it.
    """
    found = []
    for vpc in vpcs:
        own_subnets = [s for s in subnets if s.get("VpcId") == vpc.id]
        subnet_ids = {s.get("SubnetId") for s in own_subnets}
        zones = {s.get("AvailabilityZone") for s in own_subnets}
        own_interfaces = interfaces.get(vpc.id, [])
        found.append(VpcSummary(vpc, len(own_subnets), len(zones), sum(n.subnet in subnet_ids for n in nats),
                                vpc.id in gateways, len(own_interfaces), kind_counts(things_in(own_interfaces))))
    return found


class VPCAnalyzer(_BaseAnalyzer):
    """
    Pure-logic VPC analysis: every method returns data; nothing is printed or changed.

    Methods about one VPC take its ID, its Name tag, an ARN or a console link. `prices` overrides VPC_PRICES.
    `client` is the ec2 client and `clients` other boto3 clients by service name ('ec2', 'cloudwatch').
    """

    _LIST_PRICES = VPC_PRICES

    def __init__(  # noqa: PLR0913
        self,
        session: Any = None,
        *,
        region: str | None = None,
        profile: str | None = None,
        client: Any = None,
        clients: dict[str, Any] | None = None,
        prices: dict[str, float] | None = None,
    ):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients: dict[str, Any] = dict(clients or {})
        if client is not None:
            self._clients["ec2"] = client
        self._lock = threading.RLock()
        self.max_workers = 8
        self.metrics_read = 0

    @property
    def client(self) -> Any:
        """
        The ec2 client, made on first use so a missing region shows up as a readable error.
        """
        return self._cached_client("ec2", self._make_client)

    def _make_client(self) -> Any:
        try:
            return self.session.client("ec2", config=self._config)
        except NoRegionError:
            raise ValueError(
                "No AWS region is set, and VPCs are regional. Pass one: VPCView(VPCAnalyzer(region='us-east-1')), "
                "or set AWS_DEFAULT_REGION."
            ) from None

    def _cloudwatch(self) -> Any:
        return self._cached_client("cloudwatch", lambda: self.session.client("cloudwatch", region_name=self.region,
                                                                             config=self._config))

    def _describe(self, operation: str, key: str, **params: Any) -> list[dict[str, Any]]:
        """
        Every item under `key` from an EC2 Describe call, following NextToken.
        """
        items: list[dict[str, Any]] = []
        while True:
            answer = getattr(self.client, operation)(**params)
            items += answer.get(key, [])
            token = answer.get("NextToken")
            if not token:
                return items
            params["NextToken"] = token

    def _section(self, errors: dict[str, str], section: str, read: Callable[[], list[Any]]) -> list[Any]:
        """
        What read() returns, or [] with the section's error code put in `errors` when AWS refused it.
        """
        try:
            return read()
        except ClientError as error:
            errors[section] = _error_code(error)
        except BotoCoreError as error:
            errors[section] = type(error).__name__
        return []

    def vpcs(self) -> VpcList:
        """
        Every VPC in the region, each with how many subnets, zones and NAT gateways it has and what runs in it.
        """
        vpcs = [parse_vpc(item) for item in self._describe("describe_vpcs", "Vpcs")]
        errors: dict[str, str] = {}
        subnets = self._section(errors, "subnets", lambda: self._describe("describe_subnets", "Subnets"))
        nats = self._section(errors, "nat", lambda: [parse_nat_gateway(n) for n in self._describe(
            "describe_nat_gateways", "NatGateways") if n.get("State") not in ("deleted", "deleting")])
        gateways = self._section(errors, "gateways", lambda: self._describe("describe_internet_gateways",
                                                                           "InternetGateways"))
        attached = {a.get("VpcId") for g in gateways for a in g.get("Attachments") or []}
        raw = self._section(errors, "interfaces", lambda: self._describe("describe_network_interfaces",
                                                                        "NetworkInterfaces"))
        by_vpc: dict[str, list[Interface]] = {}
        for item in raw:
            by_vpc.setdefault(item.get("VpcId", ""), []).append(parse_interface(item))
        for interfaces in by_vpc.values():
            mark_own_interfaces(interfaces, nats)
        summaries = _summaries(vpcs, subnets, nats, attached, by_vpc)
        summaries.sort(key=lambda s: (not s.interfaces, s.vpc.is_default, s.vpc.label.lower()))
        return VpcList(self.region, summaries, errors)

    def find(self, ref: str) -> Vpc:
        """
        The VPC a user named (ID, Name tag, ARN or console link), or a _Hint with the closest names.
        """
        named = parse_vpc_ref(ref)
        if named.region and named.region != self.region:
            raise _Hint(f"{named.id} is in {named.region}, and this reads {self.region}: "
                        f"VPCView(VPCAnalyzer(region='{named.region}')) reads it there.")
        if named.id:
            found = self._describe("describe_vpcs", "Vpcs", VpcIds=[named.id])
            return parse_vpc(found[0])
        vpcs = [parse_vpc(item) for item in self._describe("describe_vpcs", "Vpcs")]
        matches = [v for v in vpcs if v.name.lower() == named.name.lower()]
        if len(matches) == 1:
            return matches[0]
        if matches:
            raise _Hint(f"{len(matches)} VPCs are called {named.name!r}: name one by ID "
                        f"({', '.join(v.id for v in matches)}).")
        labels = [v.name for v in vpcs if v.name] + [v.id for v in vpcs]
        close = difflib.get_close_matches(named.name, labels, n=3, cutoff=0.5)
        hint = f" Did you mean {', '.join(repr(c) for c in close)}?" if close else " vpcs() lists them."
        raise _Hint(f"No VPC called {named.name!r} in {self.region}.{hint}")

    def _parts(self, vpc_id: str, errors: dict[str, str]) -> dict[str, list[Any]]:
        """
        The VPC's parts, each read on its own so a missing permission loses that part only.
        """
        by_vpc = _vpc_filter(vpc_id)

        def read(section: str, operation: str, key: str, parse: Callable[[dict[str, Any]], Any],
                 **params: Any) -> list[Any]:
            return self._section(errors, section, lambda: [parse(item) for item in self._describe(
                operation, key, **params)])

        return {
            "subnets": read("subnets", "describe_subnets", "Subnets", parse_subnet, Filters=by_vpc),
            "route_tables": read("routes", "describe_route_tables", "RouteTables", parse_route_table, Filters=by_vpc),
            "nat_gateways": [n for n in read("nat", "describe_nat_gateways", "NatGateways", parse_nat_gateway,
                                             Filter=by_vpc) if n.state not in ("deleted", "deleting")],
            "internet_gateways": read("gateways", "describe_internet_gateways", "InternetGateways",
                                      parse_internet_gateway,
                                      Filters=[{"Name": "attachment.vpc-id", "Values": [vpc_id]}]),
            "endpoints": [e for e in read("endpoints", "describe_vpc_endpoints", "VpcEndpoints", parse_endpoint,
                                          Filters=by_vpc) if e.state not in ("deleted", "deleting")],
            "security_groups": read("groups", "describe_security_groups", "SecurityGroups", parse_security_group,
                                    Filters=by_vpc),
            "interfaces": read("interfaces", "describe_network_interfaces", "NetworkInterfaces", parse_interface,
                               Filters=by_vpc),
            "flow_logs": read("flow_logs", "describe_flow_logs", "FlowLogs", parse_flow_log,
                              Filter=[{"Name": "resource-id", "Values": [vpc_id]}]),
        }

    def read(self, vpc: str, *, days: int = DEFAULT_DAYS, traffic: bool = True) -> VpcFacts:
        """
        Everything about one VPC: its subnets, route tables, gateways, endpoints, security groups, network interfaces
        and flow logs, and (unless traffic=False) how much its NAT gateways carried a day over the last `days` whole
        UTC days, from CloudWatch.
        """
        found = self.find(vpc)
        errors: dict[str, str] = {}
        facts = VpcFacts(self.region, found, **self._parts(found.id, errors), days=days, errors=errors)
        mark_own_interfaces(facts.interfaces, facts.nat_gateways, facts.endpoints)
        if traffic:
            self.add_traffic(facts)
        return facts

    def add_traffic(self, facts: VpcFacts) -> None:
        """
        Adds what the VPC's running NAT gateways carried over its `days` to facts already read, or CloudWatch's error
        code to its errors ('metrics'). A VPC with none running asks nothing.
        """
        running = [nat for nat in facts.nat_gateways if nat.state == "available"]
        if not running:
            return
        try:
            facts.nat_bytes, facts.nat_daily = self.nat_traffic(running, days=facts.days)
        except ClientError as error:
            facts.errors["metrics"] = _error_code(error)
        except BotoCoreError as error:
            facts.errors["metrics"] = type(error).__name__

    def read_all(self, *, days: int = DEFAULT_DAYS) -> list[VpcFacts]:
        """
        Every VPC in the region with its parts, as read() gives one, from one Describe call per kind of part however
        many VPCs there are. The NAT gateways' traffic isn't read: add_traffic() adds it to each.
        """
        vpcs = [parse_vpc(item) for item in self._describe("describe_vpcs", "Vpcs")]
        errors: dict[str, str] = {}

        def read(part: tuple[str, str, str]) -> dict[str, list[dict[str, Any]]]:
            section, operation, key = part
            return _by_vpc(self._section(errors, section, lambda: self._describe(operation, key)))

        subnets, tables, nats, gateways, endpoints, groups, interfaces, logs = self._map(read, [
            ("subnets", "describe_subnets", "Subnets"), ("routes", "describe_route_tables", "RouteTables"),
            ("nat", "describe_nat_gateways", "NatGateways"),
            ("gateways", "describe_internet_gateways", "InternetGateways"),
            ("endpoints", "describe_vpc_endpoints", "VpcEndpoints"),
            ("groups", "describe_security_groups", "SecurityGroups"),
            ("interfaces", "describe_network_interfaces", "NetworkInterfaces"),
            ("flow_logs", "describe_flow_logs", "FlowLogs")])
        found = []
        for vpc in vpcs:
            facts = VpcFacts(
                self.region, vpc, days=days, errors=dict(errors),
                subnets=[parse_subnet(item) for item in subnets.get(vpc.id, [])],
                route_tables=[parse_route_table(item) for item in tables.get(vpc.id, [])],
                nat_gateways=_still_there([parse_nat_gateway(item) for item in nats.get(vpc.id, [])]),
                internet_gateways=[parse_internet_gateway(item) for item in gateways.get(vpc.id, [])],
                endpoints=_still_there([parse_endpoint(item) for item in endpoints.get(vpc.id, [])]),
                security_groups=[parse_security_group(item) for item in groups.get(vpc.id, [])],
                interfaces=[parse_interface(item) for item in interfaces.get(vpc.id, [])],
                flow_logs=[parse_flow_log(item) for item in logs.get(vpc.id, [])])
            mark_own_interfaces(facts.interfaces, facts.nat_gateways, facts.endpoints)
            found.append(facts)
        return found

    def nat_traffic(self, nats: list[NatGateway], *, days: int = DEFAULT_DAYS) -> tuple[dict[str, float],
                                                                                        list[DayBytes]]:
        """
        How many bytes each NAT gateway carried over the last `days` whole UTC days (out to the internet and back),
        and every NAT added up a day at a time. CloudWatch bills a metric asked for, not its points.
        """
        end = _midnight_after(_utcnow())
        start = end - timedelta(days=days)
        queries = [{"Id": f"m{i}", "MetricStat": {"Metric": {"Namespace": "AWS/NATGateway", "MetricName": name,
                                                              "Dimensions": [{"Name": "NatGatewayId",
                                                                              "Value": nat.id}]},
                                                   "Period": _DAY_SECONDS, "Stat": "Sum"}}
                   for i, (nat, name) in enumerate((n, m) for n in nats for m in _NAT_METRICS)]
        totals = {nat.id: 0.0 for nat in nats}
        daily: dict[datetime, float] = {start + timedelta(days=d): 0.0 for d in range(days)}
        for page in self._cloudwatch().get_paginator("get_metric_data").paginate(
                MetricDataQueries=queries, StartTime=start, EndTime=end):
            for result in page.get("MetricDataResults", []):
                nat = nats[int(result["Id"][1:]) // len(_NAT_METRICS)]
                for moment, value in zip(result.get("Timestamps", []), result.get("Values", [])):
                    totals[nat.id] += value
                    day = moment.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
                    daily[day] = daily.get(day, 0.0) + value
        self.metrics_read += len(queries)
        return totals, [DayBytes(day, carried) for day, carried in sorted(daily.items())]
