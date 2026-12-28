"""
ECSAnalyzer: the reads behind the ECS pages. It lists every cluster's services with the task definition each runs, the
tasks that stopped lately and how much CPU and memory they use, and one service's tasks and last log lines. Every call
only reads.
"""

from __future__ import annotations

import threading
from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.days import hours_window
from .._kit.errors import _error_code, _error_name, _Hint
from .._kit.fmt import _utcnow
from .._kit.names import close_names, did_you_mean, same_name

from .analysis.parsing import parse_definition, parse_service, parse_task
from .helpers import ServiceRef, last_part, parse_service_ref
from .models import (
    Deployment, EcsService, EcsTask, RegionServices, ServiceFacts, TaskDefinition, TaskLog, UsagePoint,
)
from .prices import ECS_PRICES

LOG_LINES = 40
USAGE_DAYS = 7
LONGEST_DAYS = 14
_SERVICES_PER_CALL = 10
_TASKS_PER_CALL = 100
_QUERIES_PER_CALL = 500
_HOUR = 3600
_USAGE = (("cpu", "CPUUtilization", "Average"), ("cpu_most", "CPUUtilization", "Maximum"),
          ("memory", "MemoryUtilization", "Average"), ("memory_most", "MemoryUtilization", "Maximum"))
_METRICS_PER_SERVICE = 2
_NO_STREAM = ("ResourceNotFoundException",)

PERMISSIONS = {
    "clusters": "ecs:ListClusters", "services": "ecs:ListServices and ecs:DescribeServices",
    "definition": "ecs:DescribeTaskDefinition", "tasks": "ecs:ListTasks and ecs:DescribeTasks",
    "stopped": "ecs:ListTasks and ecs:DescribeTasks", "usage": "cloudwatch:GetMetricData",
    "log": "logs:GetLogEvents",
}


def _batches(items: list[Any], size: int) -> list[list[Any]]:
    return [items[at:at + size] for at in range(0, len(items), size)]


def _from_ms(milliseconds: int) -> datetime:
    return datetime.fromtimestamp(milliseconds / 1000, tz=timezone.utc)


class ECSAnalyzer(_BaseAnalyzer):
    """
    Reads Amazon ECS in one region: every service (services, then add_usage), one service with its tasks (service) and
    the last lines a task wrote (task_log). Returns dataclasses, never prints.
    """

    _LIST_PRICES = ECS_PRICES

    def __init__(self, session: Any = None, *, region: str | None = None, profile: str | None = None,  # noqa: PLR0913
                 client: Any = None, clients: dict[str, Any] | None = None, prices: dict[str, float] | None = None):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients = dict(clients or {})
        self._lock = threading.Lock()
        self.max_workers = 8
        self.metrics_read = 0
        self._definitions: dict[str, TaskDefinition] = {}
        self.client = client or self._clients.get("ecs") or self.session.client("ecs", config=self._config)

    def _cloudwatch(self) -> Any:
        return self._cached_client("cloudwatch", lambda: self.session.client("cloudwatch", config=self._config))

    def _logs(self) -> Any:
        return self._cached_client("logs", lambda: self.session.client("logs", config=self._config))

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

    def _services_of(self, cluster: str) -> list[EcsService]:
        arns = self._paginate("list_services", "serviceArns", cluster=cluster)
        answers = self._map(lambda batch: self.client.describe_services(cluster=cluster, services=batch),
                            _batches(arns, _SERVICES_PER_CALL))
        return [parse_service(raw) for answer in answers for raw in answer["services"] if raw["status"] != "INACTIVE"]

    def _tasks_of(self, cluster: str, **which: str) -> list[EcsTask]:
        """
        A cluster's tasks, only a service's with serviceName=, only the stopped ones with desiredStatus='STOPPED'.
        """
        arns = self._paginate("list_tasks", "taskArns", cluster=cluster, **which)
        answers = self._map(lambda batch: self.client.describe_tasks(cluster=cluster, tasks=batch),
                            _batches(arns, _TASKS_PER_CALL))
        return [parse_task(raw) for answer in answers for raw in answer["tasks"]]

    def definition(self, arn: str) -> TaskDefinition:
        """
        One task definition, read once: a revision never changes.
        """
        if arn not in self._definitions:
            answer = self.client.describe_task_definition(taskDefinition=arn)
            self._definitions[arn] = parse_definition(answer["taskDefinition"])
        return self._definitions[arn]

    def _facts(self, service: EcsService, stopped: list[EcsTask], errors: dict[str, str]) -> ServiceFacts:
        facts = ServiceFacts(service, self.region, stopped=stopped, errors=dict(errors))
        facts.definition = self._try(facts.errors, "definition", lambda: self.definition(service.definition), None)
        return facts

    def _lone_tasks(self, cluster: dict[str, Any], services: list[EcsService], stopped: list[EcsTask],
                    errors: dict[str, str]) -> list[EcsTask]:
        """
        The tasks no service keeps: the stopped ones, and the running ones when the cluster runs more tasks than its
        services do (else there's nothing to read).
        """
        name, kept = cluster["clusterName"], sum(service.running for service in services)
        running = []
        if cluster.get("runningTasksCount", 0) + cluster.get("pendingTasksCount", 0) > kept:
            running = self._try(errors, "tasks", lambda: self._tasks_of(name), [])
        return [task for task in [*running, *stopped] if not task.service]

    def _cluster(self, cluster: dict[str, Any]) -> RegionServices:
        name, errors = cluster["clusterName"], {}
        services = self._try(errors, "services", lambda: self._services_of(name), [])
        stopped = self._try(errors, "stopped", lambda: self._tasks_of(name, desiredStatus="STOPPED"), [])
        by_service: dict[str, list[EcsTask]] = defaultdict(list)
        for task in stopped:
            by_service[task.service].append(task)
        lone = self._lone_tasks(cluster, services, stopped, errors)
        facts = self._map(lambda service: self._facts(service, by_service[service.name], errors), services)
        return RegionServices(self.region, [name], facts, lone, errors)

    def clusters(self) -> list[dict[str, Any]]:
        """
        The region's active clusters, as DescribeClusters gives them.
        """
        arns = self._paginate("list_clusters", "clusterArns")
        answers = self._map(lambda batch: self.client.describe_clusters(clusters=batch),
                            _batches(arns, _TASKS_PER_CALL))
        return [raw for answer in answers for raw in answer["clusters"] if raw.get("status") != "INACTIVE"]

    def service_names(self) -> list[ServiceRef]:
        """
        Every service's name and cluster, from the lists alone (ListClusters and ListServices).
        """
        clusters = [last_part(arn) for arn in self._paginate("list_clusters", "clusterArns")]
        found = self._map(lambda cluster: self._paginate("list_services", "serviceArns", cluster=cluster), clusters)
        return [ServiceRef(cluster, last_part(arn)) for cluster, arns in zip(clusters, found) for arn in arns]

    def services(self) -> RegionServices:
        """
        Every service of every cluster with its task definition and the tasks that stopped lately, and the tasks run on
        their own. CPU and memory come with add_usage().
        """
        region = RegionServices(self.region, [], [])
        for found in self._map(self._cluster, self.clusters()):
            region.clusters += found.clusters
            region.services += found.services
            region.lone_tasks += found.lone_tasks
            region.errors.update(found.errors)
        return region

    def add_usage(self, services: list[ServiceFacts], *, days: int = USAGE_DAYS, until: date | None = None) -> None:
        """
        Fills in each service's CPU and memory, an hour at a time over the last `days`, or whole UTC days
        up to `until` (two CloudWatch metrics each). A refusal is noted in each one's errors.
        """
        days = min(max(days, 1), LONGEST_DAYS)
        start, end = hours_window(days, until, _utcnow())
        queries = [self._usage_query(f"s{index}_{place}", facts.service, metric, stat)
                   for index, facts in enumerate(services) for place, (_, metric, stat) in enumerate(_USAGE)]
        errors: dict[str, str] = {}
        answers = self._try(errors, "usage", lambda: self._map(
            lambda batch: self._metric_values(batch, start, end), _batches(queries, _QUERIES_PER_CALL)), [])
        self.metrics_read += 0 if errors else len(services) * _METRICS_PER_SERVICE
        values = {name: points for answer in answers for name, points in answer.items()}
        for index, facts in enumerate(services):
            facts.days, facts.until = days, until
            facts.errors.update(errors)
            facts.usage = self._usage_points([values.get(f"s{index}_{place}", {}) for place in range(len(_USAGE))])

    @staticmethod
    def _usage_query(name: str, service: EcsService, metric: str, stat: str) -> dict[str, Any]:
        dimensions = [{"Name": "ClusterName", "Value": service.cluster}, {"Name": "ServiceName", "Value": service.name}]
        about = {"Namespace": "AWS/ECS", "MetricName": metric, "Dimensions": dimensions}
        return {"Id": name, "MetricStat": {"Metric": about, "Period": _HOUR, "Stat": stat}}

    def _metric_values(self, queries: list[dict[str, Any]], start: datetime,
                       end: datetime) -> dict[str, dict[datetime, float]]:
        values: dict[str, dict[datetime, float]] = defaultdict(dict)
        pages = self._cloudwatch().get_paginator("get_metric_data").paginate(
            MetricDataQueries=queries, StartTime=start, EndTime=end)
        for page in pages:
            for result in page["MetricDataResults"]:
                values[result["Id"]].update(zip(result["Timestamps"], result["Values"]))
        return values

    @staticmethod
    def _usage_points(series: list[dict[datetime, float]]) -> list[UsagePoint]:
        moments = sorted({moment for points in series for moment in points})
        return [UsagePoint(moment, **{name: points.get(moment) for (name, _, _), points in zip(_USAGE, series)})
                for moment in moments]

    def _described(self, named: ServiceRef) -> EcsService | None:
        """
        A service as ECS describes it under exactly that name, or None when it or its cluster isn't there.
        """
        try:
            answer = self.client.describe_services(cluster=named.cluster, services=[named.service])
        except ClientError as exc:
            if _error_code(exc) != "ClusterNotFoundException":
                raise
            return None
        found = [parse_service(raw) for raw in answer["services"] if raw["status"] != "INACTIVE"]
        return found[0] if found else None

    def deployment_status(self, ref: str, deployment_id: str) -> Deployment | None:
        """
        One deployment of a service ('cluster/service') as it stands now, in one DescribeServices; None once ECS no
        longer lists it, because a newer one took its place. Raises _Hint when there's no such service.
        """
        _, found = self._find(parse_service_ref(ref))
        return next((each for each in found.deployments if each.id == deployment_id), None)

    def _find(self, named: ServiceRef) -> tuple[ServiceRef, EcsService]:
        """
        The service a name typed in any case means, by its real name; _Hint with the closest names when there's none.
        """
        found = self._described(named)
        if found is not None:
            return named, found
        try:
            known = {f"{each.cluster}/{each.service}": each for each in self.service_names()}
        except (ClientError, BotoCoreError):
            known = {}
        typed = f"{named.cluster}/{named.service}"
        real = known.get(same_name(typed, known) or "")
        found = self._described(real) if real is not None and real != named else None
        if found is not None:
            return real, found
        raise _Hint(f"There's no service called {named.service} in the cluster {named.cluster} in {self.region}."
                    f"{did_you_mean(close_names(typed, known))}")

    def service(self, ref: str, *, days: int = USAGE_DAYS, until: date | None = None) -> ServiceFacts:
        """
        One service ('cluster/service' or its ARN) with its tasks, the ones that stopped lately, its task definition and
        its CPU and memory over the last `days`. Raises _Hint when there's no such service.
        """
        named, found = self._find(parse_service_ref(ref))
        errors: dict[str, str] = {}
        stopped = self._try(errors, "stopped", lambda: self._tasks_of(
            named.cluster, serviceName=named.service, desiredStatus="STOPPED"), [])
        facts = self._facts(found, stopped, errors)
        facts.tasks = self._try(facts.errors, "tasks", lambda: self._tasks_of(
            named.cluster, serviceName=named.service), [])
        self.add_usage([facts], days=days, until=until)
        return facts

    def task_log(self, cluster: str, task_id: str, container: str = "", *, lines: int = LOG_LINES) -> TaskLog:
        """
        The last lines a task's container wrote (its first essential one unless named), read from the stream its awslogs
        settings make. `missing` says why there are none. Raises _Hint when ECS has forgotten the task.
        """
        found = self.client.describe_tasks(cluster=cluster, tasks=[task_id])["tasks"]
        if not found:
            raise _Hint(f"ECS no longer remembers the task {task_id}: it keeps a stopped task for about an hour.")
        definition = self.definition(parse_task(found[0]).definition)
        names = [each.name for each in definition.containers]
        by_need = sorted(definition.containers, key=lambda each: not each.essential)
        chosen = next((each for each in by_need if not container or each.name == container), None)
        if chosen is None:
            raise _Hint(f"The task has no container called {container}. It has {', '.join(names)}.")
        log = TaskLog(chosen.name, names, group=chosen.log_group)
        if not chosen.log_group or not chosen.log_prefix:
            log.missing = (f"{chosen.name} sends its logs through {chosen.log_driver}, which isn't read here."
                           if chosen.log_driver else f"{chosen.name} keeps no logs.")
            return log
        log.stream = f"{chosen.log_prefix}/{chosen.name}/{last_part(task_id)}"
        self._read_stream(log, lines)
        return log

    def _read_stream(self, log: TaskLog, lines: int) -> None:
        try:
            answer = self._logs().get_log_events(logGroupName=log.group, logStreamName=log.stream, limit=lines,
                                                 startFromHead=False)
        except ClientError as exc:
            if _error_code(exc) not in _NO_STREAM:
                raise
            answer = {"events": []}
        log.lines = [(_from_ms(event["timestamp"]), event["message"]) for event in answer["events"]]
        if not log.lines:
            log.missing = f"{log.container} wrote nothing: it stopped before it could, or never started."
