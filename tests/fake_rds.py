"""
An in-memory Amazon RDS for the tests and the web page's demo: acme's databases, one in each state the pages know (a disk
that fills in days, connections nearly used up, a version past its support on a public address, one nobody connects to, a
copy that falls behind, a Serverless cluster at its most capacity, a healthy Aurora cluster, a stopped one), with a
fortnight of their numbers in CloudWatch and the statements that keep them busy. Every request and answer is checked
against the service model, as fake_stepfunctions' are. moto makes databases, but has no metrics, support dates or load.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import ClientError
from fake_stepfunctions import ACCOUNT, REGION, _Checked

_HOUR = timedelta(hours=1)
_KEPT_HOURS = 14 * 24
_WORK_HOURS = range(7, 19)
_GB = 1024 ** 3
_POSTGRES_CONNECTIONS = "LEAST({DBInstanceClassMemory/9531392},5000)"
_MYSQL_CONNECTIONS = "{DBInstanceClassMemory/12582880}"


@dataclass
class Use:
    """
    How busy an instance is, by the numbers CloudWatch would hold: CPU (percent), connections, reads and writes a second
    and sessions at work, each in its busiest hour; the GB of memory free then; the GB of disk free now and how many it
    loses a day; how long a read takes (ms); CPU credits, seconds behind and ACUs.
    """

    cpu: float = 0.0
    connections: int = 0
    reads: float = 0.0
    writes: float = 0.0
    load: float = 0.0
    memory_free_gb: float = 4.0
    disk_free_gb: float = 50.0
    disk_daily_gb: float = 0.0
    read_ms: float = 0.8
    credits: float = 500.0
    lag: float = 0.0
    acus: float = 0.0


@dataclass
class Statement:
    """
    A statement as Performance Insights gives it, its values taken out: its load by wait, calls a second and ms a call.
    """

    text: str
    waits: dict[str, float]
    calls: float
    ms: float


@dataclass
class World:
    """
    What the fake RDS holds: instances, clusters, versions' support, maintenance and events as AWS gives them, each
    parameter group's max_connections, each instance's Use, each Aurora volume's GB and million requests a day, and the
    statements behind an instance's load by its resource ID.
    """

    now: datetime
    instances: list[dict[str, Any]] = field(default_factory=list)
    clusters: list[dict[str, Any]] = field(default_factory=list)
    versions: list[dict[str, Any]] = field(default_factory=list)
    maintenance: list[dict[str, Any]] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)
    formulas: dict[str, str] = field(default_factory=dict)
    use: dict[str, Use] = field(default_factory=dict)
    volumes: dict[str, tuple[float, float]] = field(default_factory=dict)
    statements: dict[str, list[Statement]] = field(default_factory=dict)
    counts_calls: bool = True

    def add_instance(self, name: str, engine: str, version: str, instance_class: str, **more: Any) -> dict[str, Any]:
        """
        Adds an available, encrypted, private, protected instance with a week of backups, unless `more` says otherwise.
        """
        made = {
            "DBInstanceIdentifier": name, "DBInstanceClass": instance_class, "Engine": engine, "EngineVersion": version,
            "DBInstanceStatus": "available", "MasterUsername": "admin", "DBName": "app",
            "Endpoint": {"Address": f"{name}.c1x2y3z4.{REGION}.rds.amazonaws.com",
                         "Port": 5432 if "postgres" in engine else 3306},
            "AllocatedStorage": 100, "StorageType": "gp3", "Iops": 3000, "StorageThroughput": 125,
            "InstanceCreateTime": self.now - timedelta(days=500), "BackupRetentionPeriod": 7,
            "VpcSecurityGroups": [{"VpcSecurityGroupId": "sg-0db1", "Status": "active"}],
            "DBParameterGroups": [{"DBParameterGroupName": f"{engine}-settings", "ParameterApplyStatus": "in-sync"}],
            "AvailabilityZone": f"{REGION}a", "PreferredMaintenanceWindow": "sun:06:00-sun:06:30",
            "DBSubnetGroup": {"DBSubnetGroupName": "databases-private", "VpcId": "vpc-0a1b2c",
                              "Subnets": [{"SubnetIdentifier": "subnet-0a11"}, {"SubnetIdentifier": "subnet-0b22"}]},
            "MultiAZ": False, "PubliclyAccessible": False, "StorageEncrypted": True, "DeletionProtection": True,
            "DbiResourceId": f"db-{name.upper().replace('-', '')}", "PerformanceInsightsEnabled": True,
            "PerformanceInsightsRetentionPeriod": 7, "DBInstanceArn": f"arn:aws:rds:{REGION}:{ACCOUNT}:db:{name}",
            "EngineLifecycleSupport": "open-source-rds-extended-support",
            "CertificateDetails": {"CAIdentifier": "rds-ca-rsa2048-g1", "ValidTill": self.now + timedelta(days=600)},
            "EnabledCloudwatchLogsExports": ["postgresql"] if engine == "postgres" else [], **more}
        self.instances.append(made)
        return made

    def add_cluster(self, name: str, engine: str, version: str, classes: list[str], **more: Any) -> None:
        """
        Adds an available Aurora cluster with an instance of each class, named <name>-1, -2, ..., the first its writer.
        """
        members = [f"{name}-{place}" for place in range(1, len(classes) + 1)]
        for member, instance_class in zip(members, classes):
            self.add_instance(member, engine, version, instance_class, DBClusterIdentifier=name, AllocatedStorage=1,
                              StorageType="aurora", AvailabilityZone=f"{REGION}{'abc'[members.index(member)]}")
        self.clusters.append({
            "DBClusterIdentifier": name, "Engine": engine, "EngineVersion": version, "Status": "available",
            "DBClusterArn": f"arn:aws:rds:{REGION}:{ACCOUNT}:cluster:{name}", "AllocatedStorage": 1,
            "StorageType": "aurora", "DatabaseName": "app", "BackupRetentionPeriod": 7, "StorageEncrypted": True,
            "Endpoint": f"{name}.cluster-c1x2y3z4.{REGION}.rds.amazonaws.com",
            "ReaderEndpoint": f"{name}.cluster-ro-c1x2y3z4.{REGION}.rds.amazonaws.com",
            "Port": 5432 if "postgres" in engine else 3306, "DeletionProtection": True, "MultiAZ": len(classes) > 1,
            "DBClusterParameterGroup": f"{engine}-cluster-settings", "PreferredMaintenanceWindow": "sun:06:00-sun:06:30",
            "VpcSecurityGroups": [{"VpcSecurityGroupId": "sg-0db1", "Status": "active"}],
            "ClusterCreateTime": self.now - timedelta(days=300),
            "EngineLifecycleSupport": "open-source-rds-extended-support",
            "DBClusterMembers": [{"DBInstanceIdentifier": member, "IsClusterWriter": member == members[0]}
                                 for member in members], **more})

    def add_version(self, engine: str, major: str, ends_in_days: int) -> None:
        """
        Adds a major version whose standard support ends that many days from now, and Extended Support 3 years later.
        """
        ends = self.now + timedelta(days=ends_in_days)
        self.versions.append({"Engine": engine, "MajorEngineVersion": major, "SupportedEngineLifecycles": [
            {"LifecycleSupportName": "open-source-rds-standard-support",
             "LifecycleSupportStartDate": ends - timedelta(days=1800), "LifecycleSupportEndDate": ends},
            {"LifecycleSupportName": "open-source-rds-extended-support", "LifecycleSupportStartDate": ends,
             "LifecycleSupportEndDate": ends + timedelta(days=1095)}]})

    def add_event(self, name: str, hours: float, message: str, *, category: str = "notification",
                  kind: str = "db-instance") -> None:
        """
        Adds an event RDS wrote about an instance (or a 'db-cluster') `hours` ago.
        """
        self.events.append({"SourceIdentifier": name, "SourceType": kind, "Message": message,
                            "EventCategories": [category], "Date": self.now - timedelta(hours=hours)})


def _versions(world: World) -> None:
    for engine, major, ends in (("postgres", "16", 1050), ("postgres", "14", 120), ("mysql", "5.7", -400),
                                ("mysql", "8.4", 1300), ("aurora-postgresql", "16", 1100), ("aurora-mysql", "8.0", 700)):
        world.add_version(engine, major, ends)
    world.formulas.update({
        "postgres-settings": _POSTGRES_CONNECTIONS, "mysql-settings": _MYSQL_CONNECTIONS,
        "aurora-postgresql-cluster-settings": _POSTGRES_CONNECTIONS,
        "aurora-mysql-cluster-settings":
            "GREATEST({log(DBInstanceClassMemory/805306368)*45},{log(DBInstanceClassMemory/8187281408)*1000})"})


def _filling_up(world: World) -> None:
    name = "orders-db"
    made = world.add_instance(name, "postgres", "16.4", "db.m7g.large", AllocatedStorage=200, MultiAZ=True,
                              DBName="orders", ReadReplicaDBInstanceIdentifiers=["orders-db-copy"])
    world.use[name] = Use(cpu=71, connections=210, reads=1450, writes=620, load=2.6, memory_free_gb=1.1,
                          disk_free_gb=23, disk_daily_gb=4.1, read_ms=1.9)
    world.statements[made["DbiResourceId"]] = [
        Statement("SELECT * FROM order_items WHERE sku = ? ORDER BY created_at DESC LIMIT ?",
                  {"IO:DataFileRead": 0.71, "CPU": 0.22}, 41.0, 22.6),
        Statement("INSERT INTO order_events (order_id, kind, body) VALUES (?, ?, ?)",
                  {"IO:WALSync": 0.21, "CPU": 0.08}, 182.0, 1.6),
        Statement("UPDATE orders SET status = ?, updated_at = now() WHERE id = ?",
                  {"Lock:transactionid": 0.16, "CPU": 0.04}, 36.0, 5.4),
        Statement("SELECT customer_id, sum(total) FROM orders WHERE created_at > ? GROUP BY customer_id",
                  {"CPU": 0.12}, 0.02, 6100.0)]
    world.add_event(name, 9, "Finished DB Instance backup", category="backup")
    world.add_event(name, 31, "The free storage capacity for DB Instance: orders-db is low at 14% of the provisioned "
                              "storage.", category="low storage")
    world.add_event(name, 122, "Multi-AZ instance failover completed", category="failover")
    world.add_instance("orders-db-copy", "postgres", "16.4", "db.m7g.large", AllocatedStorage=200,
                       MaxAllocatedStorage=500, BackupRetentionPeriod=0,
                       ReadReplicaSourceDBInstanceIdentifier=name, DBName="orders")
    world.use["orders-db-copy"] = Use(cpu=38, connections=44, reads=900, writes=600, load=0.9, disk_free_gb=61, lag=340)


def _refusing(world: World) -> None:
    name = "sessions-db"
    world.add_instance(name, "mysql", "8.4.3", "db.t4g.medium", AllocatedStorage=50, MaxAllocatedStorage=200,
                       MultiAZ=True, PerformanceInsightsEnabled=False)
    world.use[name] = Use(cpu=34, connections=318, reads=80, writes=240, memory_free_gb=0.6, disk_free_gb=31)


def _neglected(world: World) -> None:
    name = "legacy-crm"
    world.add_instance(name, "mysql", "5.7.44", "db.t3.medium", StorageType="gp2", Iops=300, PubliclyAccessible=True,
                       StorageEncrypted=False, BackupRetentionPeriod=0, DeletionProtection=False,
                       PerformanceInsightsEnabled=False, InstanceCreateTime=world.now - timedelta(days=2600),
                       CertificateDetails={"CAIdentifier": "rds-ca-2019", "ValidTill": world.now + timedelta(days=40)})
    world.use[name] = Use(cpu=52, connections=24, reads=90, writes=30, memory_free_gb=0.9, disk_free_gb=48, credits=4)
    world.maintenance.append({
        "ResourceIdentifier": f"arn:aws:rds:{REGION}:{ACCOUNT}:db:{name}",
        "PendingMaintenanceActionDetails": [{
            "Action": "ca-certificate-rotation", "Description": "Rotation of CA certificate",
            "ForcedApplyDate": world.now + timedelta(days=40), "CurrentApplyDate": world.now + timedelta(days=40)}]})


def _quiet(world: World) -> None:
    world.add_instance("reports-db", "postgres", "14.12", "db.r6g.xlarge", MaxAllocatedStorage=400)
    world.use["reports-db"] = Use(cpu=2, memory_free_gb=24, disk_free_gb=88)
    world.add_instance("staging-db", "postgres", "16.4", "db.t4g.medium", DBInstanceStatus="stopped",
                       AutomaticRestartTime=world.now + timedelta(days=5))


def _clusters(world: World) -> None:
    world.add_cluster("checkout", "aurora-postgresql", "16.4", ["db.r7g.large", "db.r7g.large"])
    world.use["checkout-1"] = Use(cpu=46, connections=180, reads=310, writes=540, load=0.9, memory_free_gb=5.2)
    world.use["checkout-2"] = Use(cpu=28, connections=95, reads=420, load=0.5, memory_free_gb=6.4, lag=0.02)
    world.volumes["checkout"] = (410, 38)
    world.statements["db-CHECKOUT1"] = [
        Statement("SELECT * FROM carts WHERE id = $1", {"CPU": 0.14, "IO:DataFileRead": 0.05}, 320.0, 0.6),
        Statement("UPDATE carts SET items = $1 WHERE id = $2", {"CPU": 0.11, "Lock:tuple": 0.03}, 88.0, 1.4)]
    world.add_event("checkout-2", 50, "DB instance restarted", category="availability")
    world.add_event("checkout", 51, "Completed failover to DB instance: checkout-1", category="failover",
                    kind="db-cluster")
    world.add_cluster("search-api", "aurora-mysql", "8.0.mysql_aurora.3.08.0", ["db.serverless"],
                      ServerlessV2ScalingConfiguration={"MinCapacity": 0.5, "MaxCapacity": 8.0})
    world.use["search-api-1"] = Use(cpu=93, connections=120, reads=600, writes=90, load=4.2, memory_free_gb=2.2, acus=8)
    world.volumes["search-api"] = (64, 12)
    world.instances.append({**world.instances[0], "DBInstanceIdentifier": "graph-1", "Engine": "neptune",
                            "ReadReplicaDBInstanceIdentifiers": []})


def acme(now: datetime | None = None) -> World:
    """
    acme's databases as of `now`. The Neptune one is there because RDS's API lists those too.
    """
    world = World(now or datetime.now(timezone.utc).replace(microsecond=0))
    for add in (_versions, _filling_up, _refusing, _neglected, _quiet, _clusters):
        add(world)
    return world


class FakeRDS(_Checked):
    """
    RDS's read calls over a World.
    """

    service = "rds"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _describe_db_instances(self, **params: Any) -> dict[str, Any]:
        return {"DBInstances": self.world.instances}

    def _describe_db_clusters(self, **params: Any) -> dict[str, Any]:
        return {"DBClusters": self.world.clusters}

    def _describe_db_major_engine_versions(self, **params: Any) -> dict[str, Any]:
        return {"DBMajorEngineVersions": self.world.versions}

    def _describe_pending_maintenance_actions(self, **params: Any) -> dict[str, Any]:
        return {"PendingMaintenanceActions": self.world.maintenance}

    def _parameters(self, group: str) -> dict[str, Any]:
        formula = self.world.formulas.get(group)
        about = {"ParameterName": "max_connections", **({"ParameterValue": formula} if formula else {})}
        return {"Parameters": [about]}

    def _describe_db_parameters(self, DBParameterGroupName: str, **params: Any) -> dict[str, Any]:
        return self._parameters(DBParameterGroupName)

    def _describe_db_cluster_parameters(self, DBClusterParameterGroupName: str, **params: Any) -> dict[str, Any]:
        return self._parameters(DBClusterParameterGroupName)

    def _describe_events(self, SourceIdentifier: str, SourceType: str, Duration: int, **params: Any) -> dict[str, Any]:
        since = self.world.now - timedelta(minutes=Duration)
        return {"Events": [each for each in self.world.events if each["Date"] >= since
                           and (each["SourceIdentifier"], each["SourceType"]) == (SourceIdentifier, SourceType)]}


def busyness(moment: datetime, ago: float) -> float:
    """
    How busy a database is at a moment `ago` hours ago, 0 to 1.
    """
    hour = moment.hour + moment.minute / 60
    if moment.hour not in _WORK_HOURS:
        return 0.15 + 0.03 * math.sin(ago)
    return 0.72 + 0.28 * math.sin((hour - _WORK_HOURS.start) / len(_WORK_HOURS) * math.pi)


class FakeNumbers(_Checked):
    """
    GetMetricData for AWS/RDS: a value an hour, high in working hours and low at night, from each instance's Use. A
    stopped instance has none, like a metric CloudWatch doesn't know.
    """

    service = "cloudwatch"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _value(self, metric: str, use: Use, ago: int) -> float:
        busy = busyness(self.world.now - ago * _HOUR, ago)
        return {
            "CPUUtilization": use.cpu * busy, "DatabaseConnections": round(use.connections * (0.4 + 0.6 * busy)),
            "FreeableMemory": use.memory_free_gb * (1.3 - 0.3 * busy) * _GB, "ReadIOPS": use.reads * busy,
            "WriteIOPS": use.writes * busy, "ReadLatency": use.read_ms * (0.6 + 0.4 * busy) / 1000,
            "WriteLatency": use.read_ms * (0.7 + 0.6 * busy) / 1000, "DBLoad": use.load * busy,
            "FreeStorageSpace": (use.disk_free_gb + use.disk_daily_gb * ago / 24) * _GB,
            "BurstBalance": 100.0, "CPUCreditBalance": use.credits, "ReplicaLag": use.lag * busy,
            "AuroraReplicaLag": use.lag * 1000, "ServerlessDatabaseCapacity": max(use.acus * min(busy + 0.1, 1.0), 0.5),
        }[metric]

    def _volume(self, metric: str, cluster: str) -> float:
        stored, millions = self.world.volumes[cluster]
        return stored * _GB if metric == "VolumeBytesUsed" else millions * 1_000_000 / 24 / 2

    def _get_metric_data(self, MetricDataQueries: list[dict[str, Any]], StartTime: datetime, EndTime: datetime,
                         **params: Any) -> dict[str, Any]:
        this_hour = self.world.now.replace(minute=0, second=0, microsecond=0)
        hours = [ago for ago in range(_KEPT_HOURS) if StartTime <= this_hour - ago * _HOUR < EndTime]
        results = []
        for query in MetricDataQueries:
            metric = query["MetricStat"]["Metric"]
            about = metric["Dimensions"][0]
            name, use = about["Value"], self.world.use.get(about["Value"])
            is_volume = about["Name"] == "DBClusterIdentifier"
            shown = hours if is_volume or use else []
            values = [self._volume(metric["MetricName"], name) if is_volume
                      else self._value(metric["MetricName"], use, ago) for ago in shown]
            results.append({"Id": query["Id"], "Label": metric["MetricName"], "StatusCode": "Complete",
                            "Timestamps": [this_hour - ago * _HOUR for ago in shown], "Values": values})
        return {"MetricDataResults": results}


class FakeInsights(_Checked):
    """
    Performance Insights' DescribeDimensionKeys and GetResourceMetrics over a World's statements. An instance that keeps no counts of calls
    (`counts_calls` off) refuses the metrics that ask for them, as AWS does.
    """

    service = "pi"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _describe_dimension_keys(self, Identifier: str, GroupBy: dict[str, Any], AdditionalMetrics: Any = (),
                                 **params: Any) -> dict[str, Any]:
        statements = self.world.statements.get(Identifier, [])
        waits = sorted({wait for each in statements for wait in each.waits})
        if GroupBy["Group"] == "db.wait_event":
            return {"Keys": [{"Dimensions": {"db.wait_event.name": wait},
                              "Total": sum(each.waits.get(wait, 0) for each in statements) * 1.05} for wait in waits]}
        if AdditionalMetrics and not self.world.counts_calls:
            raise ClientError({"Error": {"Code": "InvalidArgumentException", "Message": "no such metric"}},
                              "DescribeDimensionKeys")
        keys = [{"Dimensions": {"db.sql_tokenized.id": f"digest-{place}", "db.sql_tokenized.statement": each.text},
                 "Total": sum(each.waits.values()), "Partitions": [each.waits.get(wait, 0.0) for wait in waits],
                 **({"AdditionalMetrics": dict(zip(AdditionalMetrics, (each.calls, each.ms)))}
                    if AdditionalMetrics else {})}
                for place, each in enumerate(statements)]
        return {"PartitionKeys": [{"Dimensions": {"db.wait_event.name": wait}} for wait in waits], "Keys": keys}

    def _shape(self, place: int, times: list[datetime]) -> list[float]:
        """
        How a statement's load rises and falls around its average: with the working day, each with a ripple of its own.
        """
        busy = [busyness(moment, step) * (1 + 0.12 * math.sin(step * (0.31 + place / 7)) * math.sin(step / 5))
                for step, moment in enumerate(times)]
        average = sum(busy) / len(busy)
        return [value / average for value in busy]

    def _get_resource_metrics(self, Identifier: str, MetricQueries: list[dict[str, Any]], StartTime: datetime,
                              EndTime: datetime, PeriodInSeconds: int, NextToken: str = "", **params: Any) -> dict[str, Any]:
        """
        One of the queries' series to a page, so a reader has to follow NextToken.
        """
        step = timedelta(seconds=PeriodInSeconds)
        times = [StartTime + step * place for place in range(int((EndTime - StartTime) / step))]
        statements = self.world.statements.get(Identifier, [])
        shapes = [self._shape(place, times) for place in range(len(statements))]
        page = int(NextToken or 0)
        if MetricQueries[page]["GroupBy"]["Group"] == "db.wait_event":
            loads = {wait: [sum(each.waits.get(wait, 0.0) * shape[at] for each, shape in zip(statements, shapes))
                            for at in range(len(times))] for wait in sorted({w for each in statements for w in each.waits})}
            dimension = "db.wait_event.name"
        else:
            loads = {f"digest-{place}": [sum(each.waits.values()) * value for value in shapes[place]]
                     for place, each in enumerate(statements)}
            dimension = "db.sql_tokenized.id"
        found = [{"Key": {"Metric": "db.load.avg", "Dimensions": {dimension: name}},
                  "DataPoints": [{"Timestamp": moment, "Value": value} for moment, value in zip(times, values)]}
                 for name, values in loads.items()]
        more = {"NextToken": str(page + 1)} if page + 1 < len(MetricQueries) else {}
        return {"MetricList": found, **more}


def clients(world: World) -> dict[str, Any]:
    """
    The clients RDSAnalyzer(clients=) takes, over one World.
    """
    return {"rds": FakeRDS(world), "cloudwatch": FakeNumbers(world), "pi": FakeInsights(world)}
