"""
VPCAnalyzer: talks to EC2 (the network: VPCs, subnets, route tables, gateways, endpoints, security groups, network
ACLs, interfaces, addresses, flow logs), CloudWatch (what the NAT gateways carried), Lambda and SageMaker (which
subnets and security groups a function or notebook uses), and returns the dataclasses in models. Never prints, and
reads only: every fix is a command to copy. It never starts a Reachability Analyzer analysis, which makes resources;
reach() works the path out from what it read.
"""

from __future__ import annotations

import difflib
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError, NoRegionError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.errors import _error_code, _Hint

from .analysis.parsing import (
    parse_acl, parse_address, parse_endpoint, parse_flow_log, parse_interface, parse_internet_gateway,
    parse_nat_gateway, parse_route_table, parse_security_group, parse_subnet, parse_vpc,
)
from .analysis.reach import reach_paths
from .helpers import Ref, label, name_of, parse_destination, parse_ref
from .models import NatTraffic, Network, Reach, Source, SourceChoice, Vpc
from .prices import VPC_PRICES

DAY_SECONDS = 86400
_NAT_METRICS = ("BytesInFromSource", "BytesInFromDestination")
_MOST_QUERIES = 500
_NOT_FOUND = ("ResourceNotFoundException", "ValidationException", "InvalidInstanceID.NotFound",
              "InvalidSubnetID.NotFound", "InvalidNetworkInterfaceID.NotFound", "InvalidVpcID.NotFound")


def _vpc_filter(vpc_id: str, name: str = "vpc-id") -> dict[str, Any]:
    return {"Filters": [{"Name": name, "Values": [vpc_id]}]} if vpc_id else {}


def _closest(name: str, names: list[str]) -> str:
    close = difflib.get_close_matches(name, names, n=3, cutoff=0.5)
    return f" Did you mean {', '.join(repr(c) for c in close)}?" if close else ""


class VPCAnalyzer(_BaseAnalyzer):
    """
    Pure-logic VPC analysis: every method returns data; nothing is printed or changed.

    `prices` overrides VPC_PRICES. `client` is the ec2 client and `clients` other boto3 clients by service name
    ('ec2', 'cloudwatch', 'lambda', 'sagemaker').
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

    def _lambda(self) -> Any:
        return self._cached_client("lambda", lambda: self.session.client("lambda", region_name=self.region,
                                                                         config=self._config))

    def _sagemaker(self) -> Any:
        return self._cached_client("sagemaker", lambda: self.session.client("sagemaker", region_name=self.region,
                                                                            config=self._config))


    def vpcs(self) -> list[Vpc]:
        """
        The region's VPCs (DescribeVpcs), the default one first.
        """
        found = [parse_vpc(v) for v in self._paginate("describe_vpcs", "Vpcs")]
        return sorted(found, key=lambda v: (not v.is_default, v.name or v.id))

    def _sections(self, vpc_id: str) -> list[tuple[str, Callable[[], Any]]]:
        """
        Each part of the network as (name, read), each read one Describe call (paginated).
        """
        vpcs = {"VpcIds": [vpc_id]} if vpc_id else {}
        nat_filter = {"Filter": _vpc_filter(vpc_id)["Filters"]} if vpc_id else {}
        return [
            ("VPCs", lambda: [parse_vpc(v) for v in self._paginate("describe_vpcs", "Vpcs", **vpcs)]),
            ("subnets", lambda: [parse_subnet(s) for s in self._paginate("describe_subnets", "Subnets",
                                                                         **_vpc_filter(vpc_id))]),
            ("route tables", lambda: [parse_route_table(t) for t in self._paginate(
                "describe_route_tables", "RouteTables", **_vpc_filter(vpc_id))]),
            ("internet gateways", lambda: [parse_internet_gateway(g) for g in self._paginate(
                "describe_internet_gateways", "InternetGateways", **_vpc_filter(vpc_id, "attachment.vpc-id"))]),
            ("NAT gateways", lambda: [parse_nat_gateway(n) for n in self._paginate(
                "describe_nat_gateways", "NatGateways", **nat_filter) if n.get("State") != "deleted"]),
            ("endpoints", lambda: [parse_endpoint(e) for e in self._paginate(
                "describe_vpc_endpoints", "VpcEndpoints", **_vpc_filter(vpc_id))]),
            ("security groups", lambda: [parse_security_group(g) for g in self._paginate(
                "describe_security_groups", "SecurityGroups", **_vpc_filter(vpc_id))]),
            ("network ACLs", lambda: [parse_acl(a) for a in self._paginate(
                "describe_network_acls", "NetworkAcls", **_vpc_filter(vpc_id))]),
            ("interfaces", lambda: [parse_interface(i) for i in self._paginate(
                "describe_network_interfaces", "NetworkInterfaces", **_vpc_filter(vpc_id))]),
            ("addresses", lambda: [parse_address(a) for a in self.client.describe_addresses().get("Addresses", [])]),
            ("flow logs", lambda: [parse_flow_log(f) for f in self._paginate("describe_flow_logs", "FlowLogs")]),
            ("prefix lists", lambda: {p["PrefixListName"]: p["PrefixListId"] for p in self._paginate(
                "describe_prefix_lists", "PrefixLists")}),
        ]

    def _read_section(self, section: tuple[str, Callable[[], Any]]) -> tuple[str, Any, str]:
        name, read = section
        try:
            return name, read(), ""
        except ClientError as exc:
            return name, None, _error_code(exc) or "error"

    def network(self, vpc: str | None = None, *, days: int = 7, traffic: bool = True) -> Network:
        """
        The region's network (or one VPC's: its ID or Name tag): every part, read side by side, and with
        `traffic` what each NAT gateway carried over the last `days` (CloudWatch). A part that can't be read is
        left empty and named in `errors`.
        """
        vpc_id = self.resolve_vpc(vpc).id if vpc else ""
        network = Network(region=self.region, days=days)
        fields = {"VPCs": "vpcs", "subnets": "subnets", "route tables": "route_tables",
                  "internet gateways": "internet_gateways", "NAT gateways": "nat_gateways", "endpoints": "endpoints",
                  "security groups": "security_groups", "network ACLs": "acls", "interfaces": "interfaces",
                  "addresses": "addresses", "flow logs": "flow_logs", "prefix lists": "prefix_lists"}
        for name, value, error in self._map(self._read_section, self._sections(vpc_id)):
            if error:
                network.errors[name] = error
            else:
                setattr(network, fields[name], value)
        if vpc_id:
            network = network.in_vpc(vpc_id)
        if traffic and network.nat_gateways:
            self._read_nat_traffic(network, days)
        return network

    def _nat_queries(self, nat_ids: list[str], days: int) -> list[dict[str, Any]]:
        return [{"Id": f"m{i}_{j}", "Label": f"{nat_id}|{metric}",
                 "MetricStat": {"Metric": {"Namespace": "AWS/NATGateway", "MetricName": metric,
                                           "Dimensions": [{"Name": "NatGatewayId", "Value": nat_id}]},
                                "Period": DAY_SECONDS, "Stat": "Sum"}}
                for i, nat_id in enumerate(nat_ids) for j, metric in enumerate(_NAT_METRICS)]

    def _read_nat_traffic(self, network: Network, days: int) -> None:
        """
        What each NAT gateway processed over `days` whole UTC days (GetMetricData, a point a day), into
        network.nat_traffic.
        """
        nat_ids = [n.id for n in network.nat_gateways if n.state == "available"]
        end = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        queries = self._nat_queries(nat_ids, days)
        totals: dict[str, NatTraffic] = {nat_id: NatTraffic(nat_id, days=days) for nat_id in nat_ids}
        try:
            for start in range(0, len(queries), _MOST_QUERIES):
                batch = queries[start:start + _MOST_QUERIES]
                answer = self._cloudwatch().get_metric_data(MetricDataQueries=batch, StartTime=end - timedelta(days=days),
                                                            EndTime=end)
                network.metrics_read += len(batch)
                for result in answer.get("MetricDataResults", []):
                    nat_id, metric = result["Label"].split("|", 1)
                    self._add_traffic(totals[nat_id], metric, sum(result.get("Values", [])))
        except (ClientError, BotoCoreError) as exc:
            network.errors["NAT traffic"] = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
            return
        network.nat_traffic = totals

    @staticmethod
    def _add_traffic(traffic: NatTraffic, metric: str, value: float) -> None:
        if metric == "BytesInFromSource":
            traffic.bytes_from_vpc += value
        else:
            traffic.bytes_from_internet += value

    def resolve_vpc(self, vpc: str | None = None) -> Vpc:
        """
        The VPC an ID, ARN, console link or Name tag names; with none, the region's only VPC, else its default one.
        """
        vpcs = self.vpcs()
        if not vpcs:
            raise _Hint(f"There are no VPCs in {self.region}. VPCs are regional: VPCAnalyzer(region='...') looks "
                        "in another region.")
        if not vpc:
            chosen = vpcs[0] if len(vpcs) == 1 else next((v for v in vpcs if v.is_default), None)
            if chosen is None:
                raise _Hint(f"{self.region} has {len(vpcs)} VPCs: name one ({', '.join(v.id for v in vpcs[:5])}).")
            return chosen
        ref = parse_ref(vpc)
        wanted = ref.id.lower()
        found = next((v for v in vpcs if v.id == ref.id or (v.name and v.name.lower() == wanted)), None)
        if found is None and wanted == "default":
            found = next((v for v in vpcs if v.is_default), None)
        if found is None:
            names = [v.name for v in vpcs if v.name] + [v.id for v in vpcs]
            raise _Hint(f"No VPC {vpc!r} in {self.region}.{_closest(ref.id, names)} overview() lists them.")
        return found


    def _function_source(self, name: str) -> Source:
        config = self._lambda().get_function_configuration(FunctionName=name)
        vpc = config.get("VpcConfig") or {}
        subnet_ids = list(vpc.get("SubnetIds") or [])
        return Source("function", config.get("FunctionName", name), vpc_id=self._vpc_of(subnet_ids),
                      subnet_ids=subnet_ids, group_ids=list(vpc.get("SecurityGroupIds") or []))

    def _vpc_of(self, subnet_ids: list[str]) -> str:
        """
        The VPC some subnets are in, read from the subnets themselves ('' for none).
        """
        if not subnet_ids:
            return ""
        subnets = self.client.describe_subnets(SubnetIds=subnet_ids[:1]).get("Subnets", [])
        return subnets[0].get("VpcId", "") if subnets else ""

    def _notebook_source(self, name: str) -> Source:
        notebook = self._sagemaker().describe_notebook_instance(NotebookInstanceName=name)
        subnet_id = notebook.get("SubnetId", "")
        return Source("notebook", notebook.get("NotebookInstanceName", name), vpc_id=self._vpc_of([subnet_id] if subnet_id else []),
                      subnet_ids=[subnet_id] if subnet_id else [], group_ids=list(notebook.get("SecurityGroups") or []),
                      direct_internet=notebook.get("DirectInternetAccess", "Enabled") == "Enabled" or not subnet_id)

    def _instance_source(self, instance_id: str) -> Source:
        reservations = self.client.describe_instances(InstanceIds=[instance_id]).get("Reservations", [])
        instance = next((i for r in reservations for i in r.get("Instances", [])), None)
        if instance is None:
            raise _Hint(f"No instance {instance_id} in {self.region}.")
        name = label(instance_id, name_of(instance.get("Tags")))
        return Source("instance", name, vpc_id=instance.get("VpcId", ""),
                      subnet_ids=[instance["SubnetId"]] if instance.get("SubnetId") else [],
                      group_ids=[g["GroupId"] for g in instance.get("SecurityGroups", [])],
                      has_public_ip=bool(instance.get("PublicIpAddress")))

    def _interface_source(self, interface_id: str) -> Source:
        found = self.client.describe_network_interfaces(NetworkInterfaceIds=[interface_id]).get("NetworkInterfaces", [])
        if not found:
            raise _Hint(f"No network interface {interface_id} in {self.region}.")
        interface = parse_interface(found[0])
        return Source("interface", interface.id, vpc_id=interface.vpc_id, subnet_ids=[interface.subnet_id],
                      group_ids=interface.group_ids, has_public_ip=bool(interface.public_ip))

    def _subnet_source(self, subnet_id: str) -> Source:
        found = self.client.describe_subnets(SubnetIds=[subnet_id]).get("Subnets", [])
        if not found:
            raise _Hint(f"No subnet {subnet_id} in {self.region}.")
        subnet = parse_subnet(found[0])
        return Source("subnet", label(subnet.id, subnet.name), vpc_id=subnet.vpc_id, subnet_ids=[subnet.id],
                      has_public_ip=subnet.public_on_launch)

    def _tagged_source(self, name: str) -> Source | None:
        """
        An instance or subnet whose Name tag is `name`, or None.
        """
        tag = {"Filters": [{"Name": "tag:Name", "Values": [name]}]}
        reservations = self.client.describe_instances(**tag).get("Reservations", [])
        instance = next((i for r in reservations for i in r.get("Instances", [])), None)
        if instance is not None:
            return self._instance_source(instance["InstanceId"])
        subnets = self.client.describe_subnets(**tag).get("Subnets", [])
        return self._subnet_source(subnets[0]["SubnetId"]) if subnets else None

    def _named_source(self, name: str) -> Source:
        """
        A plain name: a Lambda function, else a SageMaker notebook instance, else an instance or subnet's Name tag.
        """
        for read in (self._function_source, self._notebook_source):
            try:
                return read(name)
            except ClientError as exc:
                if _error_code(exc) not in _NOT_FOUND:
                    raise
        tagged = self._tagged_source(name)
        if tagged is None:
            raise _Hint(f"Nothing called {name!r} in {self.region}: no Lambda function, notebook instance, or "
                        "instance or subnet with that Name tag. Pass an ID ('subnet-...', 'i-...') or "
                        "'lambda:<name>' / 'notebook:<name>'.")
        return tagged

    def source(self, ref: str) -> Source:
        """
        What a connection starts from: a Lambda function ('lambda:orders-etl', its name or ARN), a SageMaker notebook
        instance ('notebook:research'), an instance, a network interface or a subnet (their IDs), or a Name tag.
        """
        parsed: Ref = parse_ref(ref)
        readers: dict[str, Callable[[str], Source]] = {
            "function": self._function_source, "notebook": self._notebook_source, "instance": self._instance_source,
            "interface": self._interface_source, "subnet": self._subnet_source, "name": self._named_source}
        read = readers.get(parsed.kind)
        if read is None:
            raise _Hint(f"A connection starts from a Lambda function, notebook, instance, interface or subnet, not a "
                        f"{parsed.kind} ({parsed.id}).")
        return read(parsed.id)

    def _functions_in_vpcs(self) -> list[SourceChoice]:
        functions = []
        for page in self._lambda().get_paginator("list_functions").paginate():
            for function in page.get("Functions", []):
                if (function.get("VpcConfig") or {}).get("SubnetIds"):
                    functions.append(SourceChoice("function", function["FunctionName"]))
        return functions

    def _notebooks(self) -> list[SourceChoice]:
        notebooks = []
        for page in self._sagemaker().get_paginator("list_notebook_instances").paginate():
            notebooks += [SourceChoice("notebook", n["NotebookInstanceName"]) for n in page.get("NotebookInstances", [])]
        return notebooks

    def sources(self) -> tuple[list[SourceChoice], dict[str, str]]:
        """
        What a connection can start from, to pick in a list: the region's Lambda functions in a VPC (ListFunctions)
        and its SageMaker notebook instances (ListNotebookInstances); with the lists that couldn't be read (name ->
        error code).
        """
        choices: list[SourceChoice] = []
        errors: dict[str, str] = {}
        for name, read in (("functions", self._functions_in_vpcs), ("notebooks", self._notebooks)):
            try:
                choices += read()
            except ClientError as exc:
                errors[name] = _error_code(exc) or "error"
        return sorted(choices, key=lambda c: (c.kind, c.name)), errors

    def reach(self, source: str | Source, to: str = "internet") -> Reach:
        """
        Whether `source` can connect to `to` ('internet', 'pypi.org', 's3', 'sqs', 'bedrock-runtime',
        '10.0.3.4:5432'), with the path from each subnet it sends from and the step that stops it.
        """
        start = source if isinstance(source, Source) else self.source(source)
        destination = parse_destination(to)
        if not start.vpc_id:
            return reach_paths(Network(region=self.region), start, destination)
        network = self.network(start.vpc_id, traffic=False)
        return reach_paths(network, start, destination)
