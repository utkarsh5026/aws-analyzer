"""
Redshift's, Redshift Serverless's and CloudWatch's answers turned into the models, pure.
"""

from __future__ import annotations

from typing import Any

from ..helpers import CLUSTER, SERVERLESS
from ..models import Advice, UsageLimit, Warehouse, WarehouseEvent

_YES = ("true", "enabled")
_ERROR = "ERROR"
_COMPUTE = "serverless-compute"


def _active_ids(raw: list[dict[str, Any]] | None, key: str) -> list[str]:
    return [each[key] for each in raw or [] if each.get(key)]


def _last_part(arn: str) -> str:
    return arn.rsplit("/", 1)[-1]


def parse_cluster(raw: dict[str, Any], region: str) -> Warehouse:
    """
    One of DescribeClusters' clusters. Whether it keeps audit logs is another call, so `log_exports` stays None.
    """
    endpoint = raw.get("Endpoint") or {}
    options = (part.strip() for part in (raw.get("ElasticResizeNumberOfNodeOptions") or "").strip("[]").split(","))
    return Warehouse(
        kind=CLUSTER, name=raw["ClusterIdentifier"], arn=raw.get("ClusterNamespaceArn", ""), region=region,
        status=raw.get("ClusterStatus", ""), availability=raw.get("ClusterAvailabilityStatus", ""),
        node_type=raw.get("NodeType", ""), nodes=raw.get("NumberOfNodes", 0),
        is_multi_az=str(raw.get("MultiAZ", "")).lower() in _YES,
        capacity_mb=raw.get("TotalStorageCapacityInMegaBytes"),
        resize_options=sorted(int(option) for option in options if option.isdigit()),
        snapshot_days=raw.get("AutomatedSnapshotRetentionPeriod"),
        next_maintenance=raw.get("NextMaintenanceWindowStartTime"),
        version=".".join(part for part in (raw.get("ClusterVersion"), raw.get("ClusterRevisionNumber")) if part),
        database=raw.get("DBName", ""), endpoint=endpoint.get("Address", ""), port=endpoint.get("Port"),
        created=raw.get("ClusterCreateTime"), is_public=raw.get("PubliclyAccessible", False),
        is_encrypted=raw.get("Encrypted", False), vpc=raw.get("VpcId", ""),
        subnets=_active_ids([{"id": raw.get("ClusterSubnetGroupName")}], "id"),
        security_groups=_active_ids(raw.get("VpcSecurityGroups"), "VpcSecurityGroupId"),
        roles=[_last_part(arn) for arn in _active_ids(raw.get("IamRoles"), "IamRoleArn")],
    )


def parse_role(text: str) -> str:
    """
    A namespace's role: an ARN, or 'IamRole(applyStatus=in-sync, iamRoleArn=arn:aws:iam::1:role/x)' -> 'x'.
    """
    return _last_part(text.partition("iamRoleArn=")[2].split(",")[0].rstrip(")") or text)


def parse_workgroup(raw: dict[str, Any], namespace: dict[str, Any] | None, region: str) -> Warehouse:
    """
    One of ListWorkgroups' workgroups with the namespace its data is in (None when that couldn't be read).
    """
    endpoint = raw.get("endpoint") or {}
    vpcs = [each.get("vpcId", "") for each in endpoint.get("vpcEndpoints") or []]
    return Warehouse(
        kind=SERVERLESS, name=raw["workgroupName"], arn=raw.get("workgroupArn", ""), region=region,
        status=raw.get("status", ""), namespace=raw.get("namespaceName", ""), base_rpus=raw.get("baseCapacity"),
        max_rpus=raw.get("maxCapacity"), version=raw.get("workgroupVersion", ""),
        database=(namespace or {}).get("dbName", ""), endpoint=endpoint.get("address", ""),
        port=endpoint.get("port") or raw.get("port"), created=raw.get("creationDate"),
        is_public=raw.get("publiclyAccessible", False), vpc=next(iter(vpcs), ""), subnets=raw.get("subnetIds") or [],
        security_groups=raw.get("securityGroupIds") or [],
        log_exports=None if namespace is None else list(namespace.get("logExports") or []),
        roles=[parse_role(role) for role in (namespace or {}).get("iamRoles") or []],
    )


def parse_limits(raw: list[dict[str, Any]]) -> dict[str, list[UsageLimit]]:
    """
    ListUsageLimits' caps on compute, by the ARN of the workgroup each is on.
    """
    limits: dict[str, list[UsageLimit]] = {}
    for each in raw:
        if each.get("usageType") == _COMPUTE:
            limit = UsageLimit(each["usageLimitId"], each["amount"], each.get("period", "monthly"),
                               each.get("breachAction", "log"))
            limits.setdefault(each["resourceArn"], []).append(limit)
    return limits


def parse_event(raw: dict[str, Any]) -> WarehouseEvent:
    """
    One of DescribeEvents' events.
    """
    return WarehouseEvent(raw["Date"], raw.get("Message", ""), raw.get("Severity") == _ERROR,
                          raw.get("EventCategories") or [])


def parse_advice(raw: dict[str, Any]) -> Advice:
    """
    One of ListRecommendations' suggestions.
    """
    actions = raw.get("RecommendedActions") or []
    return Advice(
        title=raw.get("Title", ""), says=raw.get("Observation") or raw.get("Description", ""),
        impact=raw.get("ImpactRanking", ""), commands=[each["Command"] for each in actions if each.get("Command")],
        database=next((each["Database"] for each in actions if each.get("Database")), ""),
    )
