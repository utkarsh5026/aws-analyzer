"""
An in-memory Amazon Redshift for the tests and the web page's demo: acme's clusters and Serverless workgroups, one in each
state the pages know (queries that wait in line, a disk nearly full on retired nodes, a cluster nobody connects to, one
that's quiet at night, a paused one, a workgroup nothing caps, one whose limit turned its queries off, one nobody uses),
with a fortnight of their numbers in CloudWatch. Every request and answer is checked against the service model, as
fake_stepfunctions' are. moto makes clusters, but has no metrics, events or usage limits for them.
"""

from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from fake_stepfunctions import ACCOUNT, REGION, _Checked

_HOUR = timedelta(hours=1)
_KEPT_HOURS = 14 * 24
_WORK_HOURS = range(7, 19)
_MB_PER_GB = 1024
_MS_PER_HOUR = 3_600_000
_RUNNING_STAGES = {"QueryPlanning": 0.04, "QueryExecutingRead": 0.62, "QueryExecutingInsert": 0.12,
                   "QueryExecutingCopy": 0.17, "QueryCommit": 0.05}
_LENGTH_SHARES = {"short": 0.90, "medium": 0.09, "long": 0.01}
_TYPE_SHARES = {"SELECT": 0.8, "LOAD": 0.2}


def _id(seed: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, seed))


@dataclass
class Use:
    """
    How busy a warehouse is, by the numbers CloudWatch would hold: CPU (percent) in working hours, how full the disk is,
    the most connections in working hours and at night, the share of queries' time spent waiting, queries an hour, the
    share of them that fail, the RPUs a working hour uses and the GB stored. `unhealthy` is how many hours ago it failed
    a health check.
    """

    cpu: float = 0.0
    disk: float = 0.0
    connections: tuple[int, int] = (0, 0)
    waiting: float = 0.0
    queries: float = 0.0
    failed: float = 0.0
    rpus: float = 0.0
    stored_gb: float = 0.0
    unhealthy: tuple[int, ...] = ()


@dataclass
class World:
    """
    What the fake Redshift holds: clusters, workgroups, namespaces, limits, events and recommendations as AWS gives them,
    each warehouse's Use by name, the audit logs each cluster keeps, and how much of each limit is used.
    """

    now: datetime
    clusters: list[dict[str, Any]] = field(default_factory=list)
    workgroups: list[dict[str, Any]] = field(default_factory=list)
    namespaces: list[dict[str, Any]] = field(default_factory=list)
    limits: list[dict[str, Any]] = field(default_factory=list)
    reserved: list[dict[str, Any]] = field(default_factory=list)
    events: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    advice: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    logs: dict[str, list[str]] = field(default_factory=dict)
    use: dict[str, Use] = field(default_factory=dict)
    spent: dict[str, float] = field(default_factory=dict)

    def add_cluster(self, name: str, node_type: str, nodes: int, **more: Any) -> dict[str, Any]:
        """
        Adds an available, encrypted, private cluster, unless `more` says otherwise.
        """
        made = {
            "ClusterIdentifier": name, "NodeType": node_type, "NumberOfNodes": nodes, "ClusterStatus": "available",
            "ClusterAvailabilityStatus": "Available", "DBName": "dev", "MasterUsername": "admin",
            "Endpoint": {"Address": f"{name}.c1x2y3z4.{REGION}.redshift.amazonaws.com", "Port": 5439},
            "ClusterCreateTime": self.now - timedelta(days=420), "AutomatedSnapshotRetentionPeriod": 7,
            "VpcSecurityGroups": [{"VpcSecurityGroupId": "sg-0d44", "Status": "active"}],
            "ClusterSubnetGroupName": "warehouse-private", "VpcId": "vpc-0a1b2c", "PubliclyAccessible": False,
            "Encrypted": True, "ClusterVersion": "1.0", "ClusterRevisionNumber": "207114",
            "ClusterNamespaceArn": f"arn:aws:redshift:{REGION}:{ACCOUNT}:namespace:{_id(name)}",
            "IamRoles": [{"IamRoleArn": f"arn:aws:iam::{ACCOUNT}:role/redshift-loads", "ApplyStatus": "in-sync"}],
            "TotalStorageCapacityInMegaBytes": nodes * 4 * 1024 * _MB_PER_GB, "MultiAZ": "Disabled",
            "ElasticResizeNumberOfNodeOptions": f"[{nodes * 2}]",
            "NextMaintenanceWindowStartTime": self.now + timedelta(days=3), **more}
        self.clusters.append(made)
        self.logs[name] = ["connectionlog", "userlog"]
        return made

    def add_workgroup(self, name: str, base: int, **more: Any) -> str:
        """
        Adds an available workgroup with a namespace of the same name, and gives its ARN.
        """
        arn = f"arn:aws:redshift-serverless:{REGION}:{ACCOUNT}:workgroup/{_id(name)}"
        exports = more.pop("logExports", ["connectionlog", "userlog"])
        self.workgroups.append({
            "workgroupName": name, "workgroupArn": arn, "workgroupId": _id(name), "namespaceName": name,
            "baseCapacity": base, "status": "AVAILABLE", "publiclyAccessible": False, "port": 5439,
            "endpoint": {"address": f"{name}.{ACCOUNT}.{REGION}.redshift-serverless.amazonaws.com", "port": 5439,
                         "vpcEndpoints": [{"vpcId": "vpc-0a1b2c", "vpcEndpointId": f"vpce-{name}"}]},
            "securityGroupIds": ["sg-0d44"], "subnetIds": ["subnet-0a11", "subnet-0b22", "subnet-0c33"],
            "creationDate": self.now - timedelta(days=150), "workgroupVersion": "1.0.207114", **more})
        self.namespaces.append({
            "namespaceName": name, "namespaceId": _id(f"{name}-data"), "dbName": "dev", "status": "AVAILABLE",
            "logExports": exports,
            "iamRoles": [f"IamRole(applyStatus=in-sync, iamRoleArn=arn:aws:iam::{ACCOUNT}:role/redshift-loads)"]})
        return arn

    def add_limit(self, arn: str, amount: int, period: str, action: str, *, spent: float) -> None:
        """
        Adds a limit on a workgroup's compute, `spent` RPU-hours of it used.
        """
        identity = _id(f"{arn}{period}{action}")
        self.limits.append({"usageLimitId": identity, "resourceArn": arn, "usageType": "serverless-compute",
                            "amount": amount, "period": period, "breachAction": action})
        self.spent[identity] = spent

    def add_event(self, name: str, hours: float, message: str, *, severity: str = "INFO",
                  category: str = "management") -> None:
        """
        Adds an event Redshift wrote about a cluster `hours` ago.
        """
        self.events.setdefault(name, []).append({
            "SourceIdentifier": name, "SourceType": "cluster", "Message": message, "EventCategories": [category],
            "Severity": severity, "Date": self.now - timedelta(hours=hours), "EventId": "REDSHIFT-EVENT-2000"})


def _queries_wait(world: World) -> None:
    name = "orders-dw"
    world.add_cluster(name, "ra3.xlplus", 4, DBName="orders", ElasticResizeNumberOfNodeOptions="[2, 3, 6, 8]")
    world.use[name] = Use(cpu=88, disk=41, connections=(46, 9), waiting=0.34, queries=310)
    world.add_event(name, 5.2, "Cluster orders-dw automated snapshot completed.", category="management")
    world.add_event(name, 29.1, "Cluster orders-dw automated snapshot completed.", category="management")
    world.add_event(name, 76, "The cluster orders-dw failed its health check: a query did not return in time.",
                    severity="ERROR", category="monitoring")
    world.add_event(name, 98, "Cluster orders-dw was updated to version 1.0.207114 in its maintenance window.",
                    category="management")
    world.advice[name] = [
        {"Id": "advice-1", "ClusterIdentifier": name, "Title": "Set a sort key on orders_items",
         "Observation": "orders_items is filtered on ordered_at in 92% of the queries that scan it, and is sorted by "
                        "nothing.", "ImpactRanking": "HIGH", "RecommendationType": "Sort key",
         "RecommendedActions": [{"Text": "Add the sort key", "Database": "orders", "Type": "SQL",
                                 "Command": "ALTER TABLE public.orders_items ALTER SORTKEY (ordered_at);"}]},
        {"Id": "advice-2", "ClusterIdentifier": name, "Title": "Split the files COPY loads",
         "Observation": "3 COPY statements load one large file each, so a single slice does all the work.",
         "ImpactRanking": "MEDIUM", "RecommendationType": "COPY", "RecommendedActions": []}]


def _nearly_full(world: World) -> None:
    name = "legacy-dw"
    world.add_cluster(name, "dc2.large", 4, Encrypted=False, PubliclyAccessible=True,
                      ElasticResizeNumberOfNodeOptions="[2, 8]", TotalStorageCapacityInMegaBytes=4 * 160 * _MB_PER_GB,
                      ClusterCreateTime=world.now - timedelta(days=2300))
    world.use[name] = Use(cpu=37, disk=91, connections=(12, 3), waiting=0.03, queries=40, unhealthy=(20, 21))
    world.logs[name] = []


def _quiet_clusters(world: World) -> None:
    world.add_cluster("ml-sandbox", "ra3.large", 2)
    world.use["ml-sandbox"] = Use(cpu=2, disk=1)
    world.add_cluster("bi-reports", "ra3.4xlarge", 2, DBName="bi")
    world.use["bi-reports"] = Use(cpu=46, disk=22, connections=(31, 0), waiting=0.02, queries=120)
    world.logs["bi-reports"] = []
    world.add_cluster("finance-archive", "rg.large", 2, ClusterStatus="paused", ClusterAvailabilityStatus="Unavailable")
    world.add_event("finance-archive", 220, "Cluster finance-archive was paused.")


def _workgroups(world: World) -> None:
    world.add_workgroup("analytics", 32, logExports=[])
    world.use["analytics"] = Use(connections=(18, 2), waiting=0.04, queries=260, failed=0.12, rpus=21, stored_gb=2140)
    adhoc = world.add_workgroup("adhoc", 8, maxCapacity=64)
    world.add_limit(adhoc, 200, "weekly", "deactivate", spent=200)
    world.use["adhoc"] = Use(connections=(6, 0), waiting=0.01, queries=30, rpus=2.6, stored_gb=310)
    world.add_workgroup("dev", 8, maxCapacity=16)
    world.use["dev"] = Use(stored_gb=12)


def acme(now: datetime | None = None) -> World:
    """
    acme's warehouses as of `now`.
    """
    world = World(now or datetime.now(timezone.utc).replace(microsecond=0))
    for add in (_queries_wait, _nearly_full, _quiet_clusters, _workgroups):
        add(world)
    return world


class FakeRedshift(_Checked):
    """
    Redshift's read calls over a World.
    """

    service = "redshift"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _describe_clusters(self, **params: Any) -> dict[str, Any]:
        return {"Clusters": self.world.clusters}

    def _describe_reserved_nodes(self, **params: Any) -> dict[str, Any]:
        return {"ReservedNodes": self.world.reserved}

    def _describe_logging_status(self, ClusterIdentifier: str) -> dict[str, Any]:
        exports = self.world.logs[ClusterIdentifier]
        return {"LoggingEnabled": bool(exports), "LogDestinationType": "cloudwatch", "LogExports": exports}

    def _describe_events(self, SourceIdentifier: str, Duration: int, **params: Any) -> dict[str, Any]:
        since = self.world.now - timedelta(minutes=Duration)
        return {"Events": [each for each in self.world.events.get(SourceIdentifier, []) if each["Date"] >= since]}

    def _list_recommendations(self, ClusterIdentifier: str, **params: Any) -> dict[str, Any]:
        return {"Recommendations": self.world.advice.get(ClusterIdentifier, [])}


class FakeServerless(_Checked):
    """
    Redshift Serverless's read calls over a World.
    """

    service = "redshift-serverless"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _list_workgroups(self, **params: Any) -> dict[str, Any]:
        return {"workgroups": self.world.workgroups}

    def _list_namespaces(self, **params: Any) -> dict[str, Any]:
        return {"namespaces": self.world.namespaces}

    def _list_usage_limits(self, **params: Any) -> dict[str, Any]:
        return {"usageLimits": self.world.limits}


class FakeNumbers(_Checked):
    """
    GetMetricData for AWS/Redshift and AWS/Redshift-Serverless: a value an hour, high in working hours and low at night,
    from each warehouse's Use. A paused cluster has none, like a metric CloudWatch doesn't know.
    """

    service = "cloudwatch"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _load(self, ago: int) -> float:
        """
        How busy the hour `ago` hours ago was, 0 to 1.
        """
        hour = (self.world.now - ago * _HOUR).hour
        if hour not in _WORK_HOURS:
            return 0.12
        return 0.7 + 0.3 * math.sin((hour - _WORK_HOURS.start) / len(_WORK_HOURS) * math.pi)

    def _value(self, metric: str, about: dict[str, str], ago: int) -> float | None:
        use = self.world.use[about.get("ClusterIdentifier") or about.get("Workgroup") or about["Namespace"]]
        load, is_day = self._load(ago), self._load(ago) > 0.5
        queries = use.queries * load
        if metric == "QueryRuntimeBreakdown":
            stage = about.get("stage") or about["Stage"]
            share = use.waiting if stage == "QueryWaiting" else (1 - use.waiting) * _RUNNING_STAGES.get(stage, 0.0)
            return queries * share * _MS_PER_HOUR / 100
        per_type = queries * _TYPE_SHARES.get(about.get("QueryType", ""), 0.0)
        return {
            "CPUUtilization": use.cpu * load + 2, "PercentageDiskSpaceUsed": max(use.disk - ago * 0.012, 0.0),
            "DatabaseConnections": round(use.connections[0] * load) if is_day else use.connections[1],
            "HealthStatus": 0.95 if ago in use.unhealthy else 1.0,
            "QueriesCompletedPerSecond": queries * _LENGTH_SHARES.get(about.get("latency", ""), 0.0) / 3600,
            "ComputeSeconds": (use.rpus * load if is_day else 0.0) * 3600,
            "ComputeCapacity": round(use.rpus * load * 1.6) if is_day else 0.0,
            "DataStorage": use.stored_gb * _MB_PER_GB, "QueriesSucceeded": per_type * (1 - use.failed),
            "QueriesFailed": per_type * use.failed, "UsageLimitConsumed": self._spent(about),
        }[metric]

    def _spent(self, about: dict[str, str]) -> float:
        return self.world.spent.get(about.get("UsageLimitId", ""), 0.0)

    def _get_metric_data(self, MetricDataQueries: list[dict[str, Any]], StartTime: datetime, EndTime: datetime,
                         **params: Any) -> dict[str, Any]:
        this_hour = self.world.now.replace(minute=0, second=0, microsecond=0)
        hours = [ago for ago in range(_KEPT_HOURS) if StartTime <= this_hour - ago * _HOUR < EndTime]
        results = []
        for query in MetricDataQueries:
            metric = query["MetricStat"]["Metric"]
            about = {each["Name"]: each["Value"] for each in metric["Dimensions"]}
            name = about.get("ClusterIdentifier") or about.get("Workgroup") or about["Namespace"]
            shown = hours if name in self.world.use else []
            results.append({"Id": query["Id"], "Label": metric["MetricName"], "StatusCode": "Complete",
                            "Timestamps": [this_hour - ago * _HOUR for ago in shown],
                            "Values": [self._value(metric["MetricName"], about, ago) for ago in shown]})
        return {"MetricDataResults": results}


def clients(world: World) -> dict[str, Any]:
    """
    The clients RedshiftAnalyzer(clients=) takes, over one World.
    """
    return {"redshift": FakeRedshift(world), "redshift-serverless": FakeServerless(world),
            "cloudwatch": FakeNumbers(world)}
