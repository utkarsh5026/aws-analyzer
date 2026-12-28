"""
RedshiftAnalyzer: reads the region's provisioned clusters and Serverless workgroups, their settings, a week of their
CloudWatch numbers, and what Redshift itself wrote and advises about a cluster. It never signs in to a database, runs
SQL or changes anything: `analysis/questions.py` has the SQL to copy for what only the database knows.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Callable, Iterable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.days import hours_window
from .._kit.errors import _error_name, _Hint
from .._kit.fmt import _utcnow
from .._kit.names import close_names, did_you_mean
from .analysis.parsing import parse_advice, parse_cluster, parse_event, parse_limits, parse_workgroup
from .helpers import CLUSTER, WAREHOUSE_KINDS, SERVERLESS, WarehouseRef, parse_warehouse_ref
from .models import (
    LENGTHS, STAGES, HourUse, QueryUse, RegionWarehouses, Warehouse, WarehouseFacts,
)
from .prices import REDSHIFT_PRICES

USAGE_DAYS = 7
LONGEST_DAYS = 14
EVENT_DAYS = 14
_HOUR = 3600
_MINUTES_PER_DAY = 24 * 60
_QUERIES_PER_CALL = 500
_ACTIVE = "active"
_QUERY_TYPES = ("SELECT", "INSERT", "UPDATE", "DELETE", "CTAS", "LOAD", "UNLOAD", "OTHER")

PERMISSIONS = {
    "clusters": "redshift:DescribeClusters",
    "workgroups": "redshift-serverless:ListWorkgroups",
    "namespaces": "redshift-serverless:ListNamespaces",
    "limits": "redshift-serverless:ListUsageLimits",
    "reserved": "redshift:DescribeReservedNodes",
    "logging": "redshift:DescribeLoggingStatus",
    "events": "redshift:DescribeEvents",
    "advice": "redshift:ListRecommendations",
    "usage": "cloudwatch:GetMetricData",
}
"""
Each part a read can lose, and the permission it needs.
"""

Points = dict[datetime, float]


@dataclass(frozen=True)
class _Metric:
    """
    One CloudWatch metric to read an hour at a time: which part of a warehouse's numbers it fills (`part`, and the
    `name` within it), and `scale`, what its value is multiplied by to be in that part's unit.
    """

    part: str
    name: str
    namespace: str
    metric: str
    stat: str
    dimensions: tuple[tuple[str, str], ...]
    scale: float = 1.0

    def query(self, query_id: str) -> dict[str, Any]:
        dimensions = [{"Name": name, "Value": value} for name, value in self.dimensions]
        about = {"Namespace": self.namespace, "MetricName": self.metric, "Dimensions": dimensions}
        return {"Id": query_id, "MetricStat": {"Metric": about, "Period": _HOUR, "Stat": self.stat}}


def _cluster_metrics(warehouse: Warehouse) -> list[_Metric]:
    """
    A cluster's metrics. A single-node cluster has no count of queries by how long they took.
    """
    space, mine = "AWS/Redshift", ("ClusterIdentifier", warehouse.name)
    found = [
        _Metric("hours", "cpu", space, "CPUUtilization", "Average", (mine,)),
        _Metric("hours", "disk", space, "PercentageDiskSpaceUsed", "Maximum", (mine,)),
        _Metric("hours", "connections", space, "DatabaseConnections", "Maximum", (mine,)),
        _Metric("hours", "health", space, "HealthStatus", "Average", (mine,)),
    ]
    found += [_Metric("stages", stage, space, "QueryRuntimeBreakdown", "Sum", (mine, ("stage", stage)))
              for stage in STAGES]
    if warehouse.nodes > 1:
        found += [_Metric("lengths", length, space, "QueriesCompletedPerSecond", "Average",
                          (mine, ("latency", length)), scale=_HOUR) for length in LENGTHS]
    return found


def _workgroup_metrics(warehouse: Warehouse) -> list[_Metric]:
    space, mine = "AWS/Redshift-Serverless", ("Workgroup", warehouse.name)
    found = [
        _Metric("hours", "rpu_hours", space, "ComputeSeconds", "Sum", (mine,), scale=1 / _HOUR),
        _Metric("hours", "capacity", space, "ComputeCapacity", "Maximum", (mine,)),
        _Metric("hours", "connections", space, "DatabaseConnections", "Maximum", (mine,)),
        _Metric("hours", "storage_mb", space, "DataStorage", "Average", (("Namespace", warehouse.namespace),)),
    ]
    found += [_Metric("stages", stage, space, "QueryRuntimeBreakdown", "Sum", (("Stage", stage), mine))
              for stage in STAGES]
    found += [_Metric(part, kind, space, metric, "Sum", (("QueryType", kind), mine))
              for part, metric in (("succeeded", "QueriesSucceeded"), ("failed", "QueriesFailed"))
              for kind in _QUERY_TYPES]
    found += [_Metric("limits", limit.id, space, "UsageLimitConsumed", "Maximum",
                      (("UsageLimitId", limit.id), ("UsageType", "SERVERLESS_COMPUTE"), mine))
              for limit in warehouse.limits]
    return found


def _fill_usage(facts: WarehouseFacts, read: list[tuple[_Metric, Points]]) -> None:
    """
    Puts a warehouse's metrics where they belong: its hours, its queries, and how much of each limit is used.
    """
    by_hour: dict[datetime, HourUse] = {}
    totals: dict[str, dict[str, float]] = defaultdict(dict)
    for metric, points in read:
        if metric.part == "hours":
            for moment, value in points.items():
                setattr(by_hour.setdefault(moment, HourUse(moment)), metric.name, value * metric.scale)
        elif metric.part == "limits" and points:
            totals["limits"][metric.name] = points[max(points)]
        elif points:
            totals[metric.part][metric.name] = sum(points.values()) * metric.scale
    facts.hours = [by_hour[moment] for moment in sorted(by_hour)]
    has_counts = facts.warehouse.is_serverless and bool(totals["succeeded"] or totals["failed"])
    facts.queries = QueryUse(
        stages=totals["stages"], lengths=totals["lengths"],
        succeeded=sum(totals["succeeded"].values()) if has_counts else None,
        failed=sum(totals["failed"].values()) if has_counts else None)
    for limit in facts.warehouse.limits:
        limit.used = totals["limits"].get(limit.id)


def _batches(items: list[Any], size: int) -> list[list[Any]]:
    return [items[start:start + size] for start in range(0, len(items), size)]


class RedshiftAnalyzer(_BaseAnalyzer):
    """
    Reads Redshift warehouses, clusters and Serverless workgroups alike, in one region. Returns data and never prints; a
    part that can't be read is noted in `errors` (PERMISSIONS names what each needs).
    """

    _LIST_PRICES = REDSHIFT_PRICES

    def __init__(self, session: Any = None, *, region: str | None = None, profile: str | None = None,  # noqa: PLR0913
                 client: Any = None, clients: dict[str, Any] | None = None, prices: dict[str, float] | None = None):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients = dict(clients or {})
        self._lock = threading.Lock()
        self.max_workers = 8
        self.metrics_read = 0
        self.client = client or self._clients.get("redshift") or self.session.client("redshift", config=self._config)

    def _serverless(self) -> Any:
        return self._cached_client(
            "redshift-serverless", lambda: self.session.client("redshift-serverless", config=self._config))

    def _cloudwatch(self) -> Any:
        return self._cached_client("cloudwatch", lambda: self.session.client("cloudwatch", config=self._config))

    @staticmethod
    def _try(errors: dict[str, str], section: str, read: Callable[[], Any], otherwise: Any) -> Any:
        """
        What `read` returns, or `otherwise` with the refusal noted under `section`.
        """
        try:
            return read()
        except (ClientError, BotoCoreError) as exc:
            errors[section] = _error_name(exc)
            return otherwise

    def _list_serverless(self, operation: str, key: str) -> list[dict[str, Any]]:
        pages = self._serverless().get_paginator(operation).paginate()
        return [each for page in pages for each in page[key]]

    def _clusters(self) -> list[Warehouse]:
        return [parse_cluster(raw, self.region) for raw in self._paginate("describe_clusters", "Clusters")]

    def _workgroups(self, errors: dict[str, str]) -> list[Warehouse]:
        """
        The region's Serverless workgroups with their namespaces and limits, each of which may be refused on its own.
        """
        raw = self._list_serverless("list_workgroups", "workgroups")
        if not raw:
            return []
        spaces = self._try(errors, "namespaces", lambda: self._list_serverless("list_namespaces", "namespaces"), [])
        limits = self._try(errors, "limits", lambda: self._list_serverless("list_usage_limits", "usageLimits"), [])
        by_name, by_arn = {space["namespaceName"]: space for space in spaces}, parse_limits(limits)
        found = [parse_workgroup(each, by_name.get(each.get("namespaceName", "")), self.region) for each in raw]
        for warehouse in found:
            warehouse.limits = by_arn.get(warehouse.arn, [])
        return found

    def _reserved_nodes(self) -> dict[str, int]:
        """
        How many nodes of each type the account has reserved here.
        """
        counts: dict[str, int] = defaultdict(int)
        for raw in self._paginate("describe_reserved_nodes", "ReservedNodes"):
            if raw.get("State") == _ACTIVE:
                counts[raw["NodeType"]] += raw.get("NodeCount", 0)
        return counts

    def warehouse_names(self) -> list[WarehouseRef]:
        """
        Every cluster's and Serverless workgroup's name. Where only one kind can be read, that kind's.
        """
        errors: dict[str, str] = {}
        clusters = self._try(errors, "clusters", self._clusters, [])
        workgroups = [WarehouseRef(SERVERLESS, raw["workgroupName"]) for raw in self._try(
            errors, "workgroups", lambda: self._list_serverless("list_workgroups", "workgroups"), [])]
        return [*(WarehouseRef(CLUSTER, cluster.name) for cluster in clusters), *workgroups]

    def warehouses(self) -> RegionWarehouses:
        """
        Every cluster and Serverless workgroup of the region and how it's set up. Their numbers come with add_usage().
        """
        region = RegionWarehouses(self.region, [])
        clusters = self._try(region.errors, "clusters", self._clusters, [])
        reserved = self._try(region.errors, "reserved", self._reserved_nodes, {}) if clusters else {}
        workgroups = self._try(region.errors, "workgroups", lambda: self._workgroups(region.errors), [])
        shared = {part: code for part, code in region.errors.items() if part in ("namespaces", "limits")}
        region.warehouses = [
            *(WarehouseFacts(each, reserved_nodes=reserved.get(each.node_type, 0)) for each in clusters),
            *(WarehouseFacts(each, errors=dict(shared)) for each in workgroups),
        ]
        return region

    def add_usage(self, warehouses: Iterable[WarehouseFacts], *, days: int = USAGE_DAYS, until: date | None = None) -> None:
        """
        Fills in each warehouse's numbers from CloudWatch, an hour at a time over the last `days`, or whole UTC days
        up to `until`: about 17 metrics for a cluster and 30 for a workgroup. A refusal is noted in each one's errors.
        """
        days, warehouses = min(max(days, 1), LONGEST_DAYS), list(warehouses)
        start, end = hours_window(days, until, _utcnow())
        wanted = [(facts, metric) for facts in warehouses
                  for metric in (_cluster_metrics if facts.warehouse.is_cluster else _workgroup_metrics)(facts.warehouse)]
        queries = [metric.query(f"m{place}") for place, (_, metric) in enumerate(wanted)]
        errors: dict[str, str] = {}
        answers = self._try(errors, "usage", lambda: self._map(
            lambda batch: self._metric_values(batch, start, end), _batches(queries, _QUERIES_PER_CALL)), [])
        self.metrics_read += 0 if errors else len(queries)
        points = {name: values for answer in answers for name, values in answer.items()}
        read: dict[str, list[tuple[_Metric, Points]]] = defaultdict(list)
        for place, (facts, metric) in enumerate(wanted):
            read[facts.warehouse.ref].append((metric, points.get(f"m{place}", {})))
        for facts in warehouses:
            facts.days, facts.until = days, until
            facts.errors.update(errors)
            _fill_usage(facts, read[facts.warehouse.ref])

    def _metric_values(self, queries: list[dict[str, Any]], start: datetime, end: datetime) -> dict[str, Points]:
        values: dict[str, Points] = defaultdict(dict)
        pages = self._cloudwatch().get_paginator("get_metric_data").paginate(
            MetricDataQueries=queries, StartTime=start, EndTime=end)
        for page in pages:
            for result in page["MetricDataResults"]:
                values[result["Id"]].update(zip(result["Timestamps"], result["Values"]))
        return values

    def _find(self, ref: str, errors: dict[str, str]) -> Warehouse:
        named = parse_warehouse_ref(ref)
        reads = {CLUSTER: self._clusters, SERVERLESS: lambda: self._workgroups(errors)}
        wanted, names = named.name.lower(), []
        for kind in (named.kind,) if named.kind else WAREHOUSE_KINDS:
            for warehouse in reads[kind]():
                names.append(warehouse.name)
                if warehouse.name.lower() == wanted or (named.kind and warehouse.arn.lower().endswith(f"/{wanted}")):
                    return warehouse
        what = {CLUSTER: "cluster", SERVERLESS: "Serverless workgroup"}.get(named.kind, "cluster or workgroup")
        raise _Hint(f"There's no Redshift {what} called {named.name} in {self.region}."
                    f"{did_you_mean(close_names(named.name, names))}")

    def warehouse(self, ref: str, *, days: int = USAGE_DAYS, until: date | None = None) -> WarehouseFacts:
        """
        One warehouse ('cluster/orders-dw', 'serverless/analytics', its ARN, its endpoint or its name alone) with its
        numbers over the last `days`, and for a cluster its events and what Redshift's Advisor suggests. Raises _Hint
        when there's no such warehouse.
        """
        errors: dict[str, str] = {}
        facts = WarehouseFacts(self._find(ref, errors), errors=errors)
        if facts.warehouse.is_cluster:
            self._add_cluster_details(facts)
        self.add_usage([facts], days=days, until=until)
        return facts

    def _add_cluster_details(self, facts: WarehouseFacts) -> None:
        warehouse, errors = facts.warehouse, facts.errors
        reserved = self._try(errors, "reserved", self._reserved_nodes, {})
        facts.reserved_nodes = reserved.get(warehouse.node_type, 0)
        warehouse.log_exports = self._try(errors, "logging", lambda: self._log_exports(warehouse.name), None)
        events = self._try(errors, "events", lambda: self._paginate(
            "describe_events", "Events", SourceIdentifier=warehouse.name, SourceType="cluster",
            Duration=EVENT_DAYS * _MINUTES_PER_DAY), [])
        facts.events = sorted(map(parse_event, events), key=lambda event: event.time, reverse=True)
        facts.advice = [parse_advice(raw) for raw in self._try(errors, "advice", lambda: self._paginate(
            "list_recommendations", "Recommendations", ClusterIdentifier=warehouse.name), [])]

    def _log_exports(self, name: str) -> list[str]:
        """
        Which audit logs a cluster keeps: CloudWatch Logs' by name, 'S3' for a bucket, none when logging is off.
        """
        status = self.client.describe_logging_status(ClusterIdentifier=name)
        if not status.get("LoggingEnabled"):
            return []
        return list(status.get("LogExports") or ["S3"])
