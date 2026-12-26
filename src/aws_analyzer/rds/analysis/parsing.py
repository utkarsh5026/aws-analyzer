"""
RDS's and Performance Insights' answers turned into the models, pure.
"""

from __future__ import annotations

import math
from typing import Any

from ..helpers import CLUSTER, INSTANCE
from ..models import Database, DatabaseEvent, LoadHistory, Maintenance, Member, QueryLoad, Storage, Support

_STANDARD = "standard-support"
_EXTENDED = "extended-support"
_EXTENDED_REFUSED = "open-source-rds-extended-support-disabled"
_FREE_LOAD_DAYS = 7
_STATEMENT = "db.sql_tokenized.statement"
_STATEMENT_ID = "db.sql_tokenized.id"
_WAIT = "db.wait_event.name"
_ON_CPU = "CPU"
_PENDING_WORDS = {
    "DBInstanceClass": "instance class", "AllocatedStorage": "storage", "MasterUserPassword": "password",
    "BackupRetentionPeriod": "days of backups", "MultiAZ": "standby in another zone", "EngineVersion": "engine version",
    "Iops": "IOPS", "StorageType": "storage type", "CACertificateIdentifier": "certificate",
    "DBInstanceIdentifier": "name", "Port": "port", "StorageThroughput": "throughput",
}


def _last_part(arn: str) -> str:
    return arn.rsplit("/", 1)[-1]


def _group_ids(raw: dict[str, Any]) -> list[str]:
    return [group["VpcSecurityGroupId"] for group in raw.get("VpcSecurityGroups") or []
            if group.get("VpcSecurityGroupId")]


def _role_names(raw: dict[str, Any]) -> list[str]:
    return [_last_part(role["RoleArn"]) for role in raw.get("AssociatedRoles") or [] if role.get("RoleArn")]


def _pending(raw: dict[str, Any]) -> list[str]:
    """
    The settings waiting to be applied, by name: a waiting password's value never leaves this function.
    """
    waiting = raw.get("PendingModifiedValues") or {}
    return [_PENDING_WORDS.get(name, name) for name, value in waiting.items() if value not in (None, "", [], {})]


def parse_member(raw: dict[str, Any], *, is_writer: bool = True) -> Member:
    """
    One of DescribeDBInstances' instances as a machine.
    """
    groups = [group["DBParameterGroupName"] for group in raw.get("DBParameterGroups") or []]
    has_load = raw.get("PerformanceInsightsEnabled", False)
    return Member(
        name=raw["DBInstanceIdentifier"], arn=raw.get("DBInstanceArn", ""), resource_id=raw.get("DbiResourceId", ""),
        instance_class=raw.get("DBInstanceClass", ""), status=raw.get("DBInstanceStatus", ""),
        zone=raw.get("AvailabilityZone", ""), is_writer=is_writer, is_public=raw.get("PubliclyAccessible", False),
        load_days=(raw.get("PerformanceInsightsRetentionPeriod") or _FREE_LOAD_DAYS) if has_load else 0,
        parameter_group=next(iter(groups), ""),
        certificate_ends=(raw.get("CertificateDetails") or {}).get("ValidTill"), pending=_pending(raw),
    )


def _storage(raw: dict[str, Any]) -> Storage:
    size = raw.get("AllocatedStorage") or 0
    most = raw.get("MaxAllocatedStorage") or 0
    return Storage(kind=raw.get("StorageType") or "", size_gb=size, grows_to_gb=most if most > size else 0,
                   iops=raw.get("Iops") or 0, throughput=raw.get("StorageThroughput") or 0)


def _shared(raw: dict[str, Any], region: str) -> dict[str, Any]:
    """
    What instances and clusters say with the same words.
    """
    return {
        "region": region, "engine": raw.get("Engine", ""), "version": raw.get("EngineVersion", ""),
        "is_multi_az": raw.get("MultiAZ", False), "is_encrypted": raw.get("StorageEncrypted", False),
        "is_protected": raw.get("DeletionProtection", False), "backup_days": raw.get("BackupRetentionPeriod") or 0,
        "has_extended_support": raw.get("EngineLifecycleSupport") != _EXTENDED_REFUSED,
        "restarts_at": raw.get("AutomaticRestartTime"), "storage": _storage(raw),
        "maintenance_window": raw.get("PreferredMaintenanceWindow", ""),
        "log_exports": list(raw.get("EnabledCloudwatchLogsExports") or []), "security_groups": _group_ids(raw),
        "roles": _role_names(raw),
    }


def _network(raw: dict[str, Any]) -> dict[str, Any]:
    """
    The VPC and subnets an instance is in. A cluster names only its subnet group, so its instances say.
    """
    group = raw.get("DBSubnetGroup") or {}
    return {"vpc": group.get("VpcId", ""),
            "subnets": [subnet["SubnetIdentifier"] for subnet in group.get("Subnets") or []]}


def parse_instance(raw: dict[str, Any], region: str) -> Database:
    """
    An instance in no cluster as a database of its own.
    """
    endpoint, member = raw.get("Endpoint") or {}, parse_member(raw)
    source = raw.get("ReadReplicaSourceDBInstanceIdentifier") or raw.get("ReadReplicaSourceDBClusterIdentifier") or ""
    return Database(
        kind=INSTANCE, name=member.name, arn=member.arn, status=member.status, members=[member],
        copy_of=source.rsplit(":", 1)[-1], copies=list(raw.get("ReadReplicaDBInstanceIdentifiers") or []),
        parameter_group=member.parameter_group, created=raw.get("InstanceCreateTime"),
        endpoint=endpoint.get("Address", ""), port=endpoint.get("Port"), first_database=raw.get("DBName", ""),
        **_shared(raw, region), **_network(raw),
    )


def parse_cluster(raw: dict[str, Any], instances: dict[str, dict[str, Any]], region: str) -> Database:
    """
    One of DescribeDBClusters' clusters with its instances, the writer first; `instances` are DescribeDBInstances' by
    name.
    """
    named = [(each["DBInstanceIdentifier"], each.get("IsClusterWriter", False))
             for each in raw.get("DBClusterMembers") or []]
    members = [parse_member(instances[name], is_writer=writes) for name, writes in named if name in instances]
    members.sort(key=lambda member: (not member.is_writer, member.name))
    scaling = raw.get("ServerlessV2ScalingConfiguration") or {}
    network = _network(instances[members[0].name]) if members else {}
    return Database(
        kind=CLUSTER, name=raw["DBClusterIdentifier"], arn=raw.get("DBClusterArn", ""), status=raw.get("Status", ""),
        members=members, copy_of=(raw.get("ReplicationSourceIdentifier") or "").rsplit(":", 1)[-1],
        copies=[arn.rsplit(":", 1)[-1] for arn in raw.get("ReadReplicaIdentifiers") or []],
        parameter_group=raw.get("DBClusterParameterGroup", ""), least_acus=scaling.get("MinCapacity"),
        most_acus=scaling.get("MaxCapacity"), created=raw.get("ClusterCreateTime"), endpoint=raw.get("Endpoint", ""),
        reader_endpoint=raw.get("ReaderEndpoint", ""), port=raw.get("Port"), first_database=raw.get("DatabaseName", ""),
        **_shared(raw, region), **network,
    )


def parse_support(raw: dict[str, Any]) -> tuple[str, Support]:
    """
    One of DescribeDBMajorEngineVersions' versions, with its engine.
    """
    by_name = {each.get("LifecycleSupportName", ""): each for each in raw.get("SupportedEngineLifecycles") or []}
    standard = next((each for name, each in by_name.items() if name.endswith(_STANDARD)), {})
    extended = next((each for name, each in by_name.items() if name.endswith(_EXTENDED)), {})
    return raw.get("Engine", ""), Support(
        raw.get("MajorEngineVersion", ""), standard.get("LifecycleSupportEndDate"),
        extended.get("LifecycleSupportStartDate"), extended.get("LifecycleSupportEndDate"))


def support_of(engine: str, version: str, known: list[tuple[str, Support]]) -> Support | None:
    """
    The support of the major version that '8.0.36' or '14.9' belongs to.
    """
    fitting = [support for name, support in known
               if name == engine and (version == support.major or version.startswith(f"{support.major}."))]
    return max(fitting, key=lambda support: len(support.major), default=None)


def parse_maintenance(raw: dict[str, Any]) -> tuple[str, list[Maintenance]]:
    """
    One of DescribePendingMaintenanceActions' resources: its ARN and what's waiting for it.
    """
    waiting = []
    for each in raw.get("PendingMaintenanceActionDetails") or []:
        forced = each.get("ForcedApplyDate") or each.get("AutoAppliedAfterDate")
        waiting.append(Maintenance(each.get("Action", ""), each.get("Description", ""),
                                   each.get("CurrentApplyDate") or forced, bool(forced)))
    return raw.get("ResourceIdentifier", ""), waiting


def parse_event(raw: dict[str, Any]) -> DatabaseEvent:
    """
    One of DescribeEvents' events.
    """
    return DatabaseEvent(raw["Date"], raw.get("SourceIdentifier", ""), raw.get("Message", ""),
                         raw.get("EventCategories") or [])


def parse_query_load(raw: dict[str, Any], waits: list[str], calls: str, latency: str) -> QueryLoad:
    """
    One of DescribeDimensionKeys' statements: its load, split over `waits` (the answer's partitions), and the engine's
    own counts under the metric names `calls` and `latency`.
    """
    about, more = raw.get("Dimensions") or {}, raw.get("AdditionalMetrics") or {}
    by_wait = {name: load for name, load in zip(waits, raw.get("Partitions") or []) if load}
    return QueryLoad(
        id=about.get(_STATEMENT_ID, ""), text=about.get(_STATEMENT, ""), load=raw.get("Total") or 0.0,
        waits=dict(sorted(by_wait.items(), key=lambda pair: pair[1], reverse=True)),
        calls_per_second=more.get(calls), ms_per_call=more.get(latency))


def parse_waits(raw: list[dict[str, Any]]) -> list[str]:
    """
    The partitions' names, in the order every statement's loads come in.
    """
    return [(each.get("Dimensions") or {}).get(_WAIT, _ON_CPU) for each in raw]


def parse_history(raw: list[dict[str, Any]], minutes: int) -> LoadHistory:
    """
    GetResourceMetrics' series, some by wait and some by statement, on one clock; a time a series lacks is no load.
    """
    points = {id(series): {point["Timestamp"]: _known(point.get("Value")) for point in series.get("DataPoints") or []}
              for series in raw}
    times = sorted({moment for each in points.values() for moment in each})
    waits: dict[str, list[float]] = {}
    statements: dict[str, list[float]] = {}
    for series in raw:
        about = (series.get("Key") or {}).get("Dimensions") or {}
        values = [points[id(series)].get(moment, 0.0) for moment in times]
        if _WAIT in about:
            waits[about[_WAIT]] = values
        elif _STATEMENT_ID in about:
            statements[about[_STATEMENT_ID]] = values
    return LoadHistory(minutes, times, waits, statements)


def _known(value: float | None) -> float:
    return 0.0 if value is None or math.isnan(value) else value
