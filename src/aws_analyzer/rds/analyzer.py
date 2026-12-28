"""
RDSAnalyzer: reads the region's RDS instances, Aurora and Multi-AZ clusters, how each is set up, a week of their
CloudWatch numbers, what RDS wrote about them, and which statements kept one busy (Performance Insights' API). It never
signs in to a database, runs SQL or changes anything: `analysis/questions.py` has the SQL to copy for what only the
database knows.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Callable, Iterable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.days import hours_window
from .._kit.errors import _error_code, _error_name, _Hint
from .._kit.fmt import _utcnow
from .._kit.names import close_names, did_you_mean
from .analysis.formula import connections_allowed
from .analysis.parsing import (
    parse_cluster, parse_event, parse_history, parse_instance, parse_maintenance, parse_query_load, parse_support, parse_waits,
    support_of,
)
from .helpers import (
    CLUSTER, DATABASE_KINDS, INSTANCE, OTHER_SERVICES, class_vcpus, is_mysql, is_postgres,
    parse_database_ref,
)
from .models import (
    Database, DatabaseEvent, DatabaseFacts, DatabaseLoad, HourUse, LoadHistory, Maintenance, Member, RegionDatabases, Support,
)
from .prices import RDS_PRICES

USAGE_DAYS = 7
LONGEST_DAYS = 14
EVENT_DAYS = 14
LOAD_HOURS = 24
LONGEST_LOAD_HOURS = 7 * 24
TOP_QUERIES = 10
MOST_WAITS = 25
_HISTORY_MINUTES = ((1, 1), (24, 5), (LONGEST_LOAD_HOURS, 60))
_HOUR = 3600
_MS_PER_SECOND = 1000
_MINUTES_PER_DAY = 24 * 60
_QUERIES_PER_CALL = 500
_MAX_CONNECTIONS = "max_connections"
_BAD_ARGUMENT = "InvalidArgumentException"

PERMISSIONS = {
    "instances": "rds:DescribeDBInstances",
    "clusters": "rds:DescribeDBClusters",
    "support": "rds:DescribeDBMajorEngineVersions",
    "maintenance": "rds:DescribePendingMaintenanceActions",
    "connections": "rds:DescribeDBParameters",
    "cluster_connections": "rds:DescribeDBClusterParameters",
    "events": "rds:DescribeEvents",
    "usage": "cloudwatch:GetMetricData",
    "load": "pi:DescribeDimensionKeys",
    "history": "pi:GetResourceMetrics",
}
"""
Each part a read can lose, and the permission it needs.
"""

Points = dict[datetime, float]


@dataclass(frozen=True)
class _Metric:
    """
    One CloudWatch metric to read an hour at a time: the HourUse number it fills (or a cluster's 'stored', 'requests')
    for `member` ('' for the whole cluster), and `scale`, what its value is multiplied by to be in that number's unit.
    """

    member: str
    name: str
    metric: str
    stat: str
    dimension: str
    value: str
    scale: float = 1.0

    def query(self, query_id: str) -> dict[str, Any]:
        about = {"Namespace": "AWS/RDS", "MetricName": self.metric,
                 "Dimensions": [{"Name": self.dimension, "Value": self.value}]}
        return {"Id": query_id, "MetricStat": {"Metric": about, "Period": _HOUR, "Stat": self.stat}}


_EVERY_MEMBER = (
    ("cpu", "CPUUtilization", "Average", 1.0), ("connections", "DatabaseConnections", "Maximum", 1.0),
    ("memory_free", "FreeableMemory", "Minimum", 1.0), ("reads", "ReadIOPS", "Average", 1.0),
    ("writes", "WriteIOPS", "Average", 1.0), ("read_ms", "ReadLatency", "Average", _MS_PER_SECOND),
    ("write_ms", "WriteLatency", "Average", _MS_PER_SECOND),
)
_OWN_DISK = (("disk_free", "FreeStorageSpace", "Minimum", 1.0),)
_BURST_DISK = (("burst", "BurstBalance", "Minimum", 1.0),)
_BURSTABLE = (("credits", "CPUCreditBalance", "Minimum", 1.0),)
_SERVERLESS = (("acus", "ServerlessDatabaseCapacity", "Average", 1.0),)
_LOADED = (("load", "DBLoad", "Average", 1.0),)
_COPY = (("lag", "ReplicaLag", "Maximum", 1.0),)
_AURORA_READER = (("lag", "AuroraReplicaLag", "Maximum", 1 / _MS_PER_SECOND),)
_AURORA_VOLUME = (("stored", "VolumeBytesUsed", "Average"), ("requests", "VolumeReadIOPs", "Sum"),
                  ("requests", "VolumeWriteIOPs", "Sum"))


def _member_metrics(database: Database, member: Member) -> list[_Metric]:
    """
    The metrics a member has, by what it is: Aurora has no disk of its own, only a burstable class has credits.
    """
    wanted = list(_EVERY_MEMBER)
    wanted += [] if database.is_aurora else _OWN_DISK
    wanted += _BURST_DISK if database.storage.kind == "gp2" else ()
    wanted += _BURSTABLE if member.is_burstable else ()
    wanted += _SERVERLESS if member.is_serverless else ()
    wanted += _LOADED if member.load_days else ()
    if database.is_aurora:
        wanted += () if member.is_writer else _AURORA_READER
    elif database.copy_of or not member.is_writer:
        wanted += _COPY
    return [_Metric(member.name, name, metric, stat, "DBInstanceIdentifier", member.name, scale)
            for name, metric, stat, scale in wanted]


def _metrics(database: Database) -> list[_Metric]:
    if database.is_stopped:
        return []
    found = [metric for member in database.members for metric in _member_metrics(database, member)]
    if database.is_aurora:
        found += [_Metric("", name, metric, stat, "DBClusterIdentifier", database.name)
                  for name, metric, stat in _AURORA_VOLUME]
    return found


def _fill_usage(facts: DatabaseFacts, read: list[tuple[_Metric, Points]]) -> None:
    """
    Puts a database's metrics where they belong: each member's hours, and what an Aurora volume holds and was asked.
    """
    by_member: dict[str, dict[datetime, HourUse]] = defaultdict(dict)
    for metric, points in read:
        if metric.name == "stored":
            facts.stored_bytes = points[max(points)] if points else None
        elif metric.name == "requests":
            facts.requests = (facts.requests or 0.0) + sum(points.values()) if points else facts.requests
        else:
            for moment, value in points.items():
                hour = by_member[metric.member].setdefault(moment, HourUse(moment))
                setattr(hour, metric.name, value * metric.scale)
    facts.hours = {name: [hours[moment] for moment in sorted(hours)] for name, hours in by_member.items()}


def _batches(items: list[Any], size: int) -> list[list[Any]]:
    return [items[start:start + size] for start in range(0, len(items), size)]


class RDSAnalyzer(_BaseAnalyzer):
    """
    Reads RDS and Aurora databases, instances and clusters alike, in one region. Returns data and never prints; a part
    that can't be read is noted in `errors` (PERMISSIONS names what each needs).
    """

    _LIST_PRICES = RDS_PRICES

    def __init__(self, session: Any = None, *, region: str | None = None, profile: str | None = None,  # noqa: PLR0913
                 client: Any = None, clients: dict[str, Any] | None = None, prices: dict[str, float] | None = None):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients = dict(clients or {})
        self._lock = threading.Lock()
        self.max_workers = 8
        self.metrics_read = 0
        self.client = client or self._clients.get("rds") or self.session.client("rds", config=self._config)

    def _cloudwatch(self) -> Any:
        return self._cached_client("cloudwatch", lambda: self.session.client("cloudwatch", config=self._config))

    def _insights(self) -> Any:
        return self._cached_client("pi", lambda: self.session.client("pi", config=self._config))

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

    def _described(self, errors: dict[str, str]) -> list[Database]:
        """
        Every database: the clusters, then the instances in none. RDS's API lists DocumentDB's and Neptune's too, which
        are left out.
        """
        instances = self._try(errors, "instances", lambda: self._paginate("describe_db_instances", "DBInstances"), [])
        clusters = self._try(errors, "clusters", lambda: self._paginate("describe_db_clusters", "DBClusters"), [])
        by_name = {raw["DBInstanceIdentifier"]: raw for raw in instances}
        found = [parse_cluster(raw, by_name, self.region) for raw in clusters]
        found += [parse_instance(raw, self.region) for raw in instances if not raw.get("DBClusterIdentifier")]
        return [database for database in found if database.engine not in OTHER_SERVICES]

    def _raise_refusal(self, errors: dict[str, str]) -> None:
        """
        Asks once more for the lists that were refused, so AWS's own words reach whoever asked.
        """
        if "instances" in errors:
            self._paginate("describe_db_instances", "DBInstances")
        if "clusters" in errors:
            self._paginate("describe_db_clusters", "DBClusters")

    def database_names(self) -> list[Database]:
        """
        Every database as DescribeDBInstances and DescribeDBClusters give it, with nothing more read. Raises when
        neither can be read.
        """
        errors: dict[str, str] = {}
        found = self._described(errors)
        if {"instances", "clusters"} <= errors.keys():
            self._raise_refusal(errors)
        return found

    def databases(self) -> RegionDatabases:
        """
        Every database of the region and how it's set up. Their numbers come with add_usage().
        """
        region = RegionDatabases(self.region, [])
        read_at = _utcnow()
        region.databases = [DatabaseFacts(database, read_at) for database in self._described(region.errors)]
        self._add_settings(region.databases, region.errors)
        return region

    def _add_settings(self, databases: list[DatabaseFacts], errors: dict[str, str]) -> None:
        """
        Fills in what takes calls of its own: each version's support, waiting maintenance and the most connections.
        """
        if not databases:
            return
        engines = {facts.database.engine for facts in databases}
        support = self._try(errors, "support", lambda: self._support(engines), [])
        waiting = self._try(errors, "maintenance", self._maintenance, {})
        formulas = self._formulas([facts.database for facts in databases], errors)
        for facts in databases:
            database = facts.database
            facts.support = support_of(database.engine, database.version, support)
            arns = [database.arn, *(member.arn for member in database.members if member.arn != database.arn)]
            facts.maintenance = [each for arn in arns for each in waiting.get(arn, [])]
            for member in database.members:
                formula = formulas.get((INSTANCE, member.parameter_group)) or formulas.get(
                    (CLUSTER, database.parameter_group), "")
                allowed = connections_allowed(formula, database.memory_gb(member), class_vcpus(member.instance_class))
                if allowed:
                    facts.most_connections[member.name] = allowed

    def _support(self, engines: Iterable[str]) -> list[tuple[str, Support]]:
        raw = self._paginate("describe_db_major_engine_versions", "DBMajorEngineVersions")
        return [(engine, support) for engine, support in map(parse_support, raw) if engine in engines]

    def _maintenance(self) -> dict[str, list[Maintenance]]:
        raw = self._paginate("describe_pending_maintenance_actions", "PendingMaintenanceActions")
        return dict(map(parse_maintenance, raw))

    def _formulas(self, databases: list[Database], errors: dict[str, str]) -> dict[tuple[str, str], str]:
        """
        max_connections as each parameter group writes it, by the group's kind and name; a group shared by many
        databases is read once.
        """
        open_ones = [database for database in databases if is_mysql(database.engine) or is_postgres(database.engine)]
        groups = {(INSTANCE, member.parameter_group) for database in open_ones for member in database.members}
        groups |= {(CLUSTER, database.parameter_group) for database in open_ones if database.is_cluster}
        named = sorted(group for group in groups if group[1])
        return dict(zip(named, self._map(lambda group: self._formula(group, errors), named)))

    def _formula(self, group: tuple[str, str], errors: dict[str, str]) -> str:
        kind, name = group
        only = [{"Name": "parameter-name", "Values": [_MAX_CONNECTIONS]}]
        if kind == CLUSTER:
            raw = self._try(errors, "cluster_connections", lambda: self._paginate(
                "describe_db_cluster_parameters", "Parameters", DBClusterParameterGroupName=name, Filters=only), [])
        else:
            raw = self._try(errors, "connections", lambda: self._paginate(
                "describe_db_parameters", "Parameters", DBParameterGroupName=name, Filters=only), [])
        return next((each.get("ParameterValue", "") for each in raw if each.get("ParameterName") == _MAX_CONNECTIONS), "")

    def add_usage(self, databases: Iterable[DatabaseFacts], *, days: int = USAGE_DAYS, until: date | None = None) -> None:
        """
        Fills in each database's numbers from CloudWatch, an hour at a time over the last `days`, or whole UTC days up
        to `until`: 8 to 12 metrics for each instance, and 3 more for an Aurora volume. A refusal is noted in each
        one's errors.
        """
        days, databases = min(max(days, 1), LONGEST_DAYS), list(databases)
        start, end = hours_window(days, until, _utcnow())
        wanted = [(facts, metric) for facts in databases for metric in _metrics(facts.database)]
        queries = [metric.query(f"m{place}") for place, (_, metric) in enumerate(wanted)]
        errors: dict[str, str] = {}
        answers = self._try(errors, "usage", lambda: self._map(
            lambda batch: self._metric_values(batch, start, end), _batches(queries, _QUERIES_PER_CALL)), [])
        self.metrics_read += 0 if errors else len(queries)
        points = {name: values for answer in answers for name, values in answer.items()}
        read: dict[str, list[tuple[_Metric, Points]]] = defaultdict(list)
        for place, (facts, metric) in enumerate(wanted):
            read[facts.database.ref].append((metric, points.get(f"m{place}", {})))
        for facts in databases:
            facts.days, facts.until = days, until
            facts.errors.update(errors)
            _fill_usage(facts, read[facts.database.ref])

    def _metric_values(self, queries: list[dict[str, Any]], start: datetime, end: datetime) -> dict[str, Points]:
        values: dict[str, Points] = defaultdict(dict)
        pages = self._cloudwatch().get_paginator("get_metric_data").paginate(
            MetricDataQueries=queries, StartTime=start, EndTime=end)
        for page in pages:
            for result in page["MetricDataResults"]:
                values[result["Id"]].update(zip(result["Timestamps"], result["Values"]))
        return values

    def _find(self, ref: str, errors: dict[str, str]) -> Database:
        """
        The database `ref` names; an instance inside a cluster finds the cluster. Raises _Hint when there's none, and
        AWS's own refusal when part of the list couldn't be read, since it may be there.
        """
        named = parse_database_ref(ref)
        wanted = named.name.lower()
        found = self._described(errors)
        for kind in (named.kind,) if named.kind else DATABASE_KINDS:
            for database in found:
                if database.kind == kind and database.name.lower() == wanted:
                    return database
        holding = (database for database in found if named.kind != CLUSTER
                   and any(member.name.lower() == wanted for member in database.members))
        cluster = next(holding, None)
        if cluster is not None:
            return cluster
        if errors:
            self._raise_refusal(errors)
        raise _Hint(f"There's no RDS {named.kind or 'database'} called {named.name} in {self.region}."
                    f"{did_you_mean(close_names(named.name, [database.name for database in found]))}")

    def database(self, ref: str, *, days: int = USAGE_DAYS, until: date | None = None) -> DatabaseFacts:
        """
        One database ('instance/orders-db', 'cluster/checkout', its ARN, its endpoint or its name alone) with its numbers
        over the last `days` and what RDS wrote about it. Raises _Hint when there's no such database.
        """
        errors: dict[str, str] = {}
        facts = DatabaseFacts(self._find(ref, errors), _utcnow(), errors=errors)
        self._add_settings([facts], errors)
        facts.events = self._try(errors, "events", lambda: self._events(facts.database), [])
        self.add_usage([facts], days=days, until=until)
        return facts

    def _events(self, database: Database) -> list[DatabaseEvent]:
        """
        What RDS wrote about the database and each of its instances over EVENT_DAYS, newest first.
        """
        sources = [("db-instance", member.name) for member in database.members]
        sources += [("db-cluster", database.name)] if database.is_cluster else []
        read = self._map(lambda source: self._paginate(
            "describe_events", "Events", SourceType=source[0], SourceIdentifier=source[1],
            Duration=EVENT_DAYS * _MINUTES_PER_DAY), sources)
        return sorted((parse_event(raw) for events in read for raw in events), key=lambda event: event.time, reverse=True)

    def load(self, ref: str, *, member: str = "", hours: int = LOAD_HOURS,
             end: datetime | None = None) -> DatabaseLoad:
        """
        The statements that kept a member (the writer unless named) busy over the last `hours` (the `hours` up to
        `end` when it's given), the heaviest first, with their values taken out by the engine. Raises _Hint when
        there's no such member or it doesn't record its load.
        """
        database = self._find(ref, {})
        chosen = next((each for each in database.members if not member or each.name == member), None)
        if chosen is None:
            raise _Hint(f"{database.name} has no instance called {member}." if member
                        else f"{database.name} has no instances, so nothing ran on it.")
        if not chosen.load_days:
            raise _Hint(f"{chosen.name} doesn't record which queries keep it busy (Performance Insights is off).")
        hours = min(max(hours, 1), LONGEST_LOAD_HOURS)
        window = self._load_window(chosen, hours, end)
        waits, keys, calls, latency = self._statements(database, window)
        queries = [parse_query_load(raw, waits, calls, latency) for raw in keys]
        load = DatabaseLoad(chosen.name, hours, self._total_load(window), class_vcpus(chosen.instance_class),
                            [query for query in queries if query.load > 0], database.engine, end=end)
        try:
            load.history = self._load_history(window, hours)
        except ClientError as exc:
            load.errors["history"] = _error_code(exc)
        return load

    def _statements(self, database: Database,
                    window: dict[str, Any]) -> tuple[list[str], list[dict[str, Any]], str, str]:
        """
        The heaviest statements split by what they waited for, the waits' names, and the two metrics that count calls:
        asked for without them when the instance doesn't keep them.
        """
        about = "db.sql_tokenized.stats"
        calls, latency = ((f"{about}.calls_per_sec.avg", f"{about}.avg_latency_per_call.avg")
                          if is_postgres(database.engine)
                          else (f"{about}.count_star_per_sec.avg", f"{about}.sum_timer_wait_per_call.avg"))
        asked = {**window, "GroupBy": {"Group": "db.sql_tokenized", "Limit": TOP_QUERIES},
                 "PartitionBy": {"Group": "db.wait_event", "Limit": TOP_QUERIES}}
        try:
            answer = self._insights().describe_dimension_keys(**asked, AdditionalMetrics=[calls, latency])
        except ClientError as exc:
            if _error_code(exc) != _BAD_ARGUMENT:
                raise
            answer = self._insights().describe_dimension_keys(**asked)
        return parse_waits(answer.get("PartitionKeys") or []), answer.get("Keys") or [], calls, latency

    def _total_load(self, window: dict[str, Any]) -> float:
        """
        The average sessions at work in all, which the heaviest statements are a share of.
        """
        answer = self._insights().describe_dimension_keys(
            **window, GroupBy={"Group": "db.wait_event", "Limit": MOST_WAITS})
        return sum(each.get("Total") or 0.0 for each in answer.get("Keys") or [])

    def _load_history(self, window: dict[str, Any], hours: int) -> LoadHistory:
        """
        The load over time, by what sessions waited for and by statement: a value for each 5 minutes of a day.
        """
        minutes = next(minutes for longest, minutes in _HISTORY_MINUTES if hours <= longest)
        metric, times = window["Metric"], {key: value for key, value in window.items() if key != "Metric"}
        asked = {**times, "PeriodInSeconds": minutes * 60, "MetricQueries": [
            {"Metric": metric, "GroupBy": {"Group": "db.wait_event", "Limit": MOST_WAITS}},
            {"Metric": metric, "GroupBy": {"Group": "db.sql_tokenized", "Limit": TOP_QUERIES}}]}
        series: list[dict[str, Any]] = []
        while True:
            answer = self._insights().get_resource_metrics(**asked)
            series += answer.get("MetricList") or []
            if not answer.get("NextToken"):
                return parse_history(series, minutes)
            asked["NextToken"] = answer["NextToken"]

    @staticmethod
    def _load_window(member: Member, hours: int, end: datetime | None) -> dict[str, Any]:
        end = end or _utcnow()
        return {"ServiceType": "RDS", "Identifier": member.resource_id, "Metric": "db.load.avg",
                "StartTime": end - timedelta(hours=hours), "EndTime": end}
