"""
An in-memory Amazon ECS for the tests and the web page's demo: acme's prod and staging clusters, with a service in each
state the pages know (short of tasks because they run out of memory, down because the cluster is full, a deployment
that failed, too big, healthy, scaled to zero), tasks run on their own, their CPU and memory in CloudWatch and the last
lines their tasks wrote. Every request and answer is checked against the service model, as fake_stepfunctions' are. moto
has ECS, but its tasks never fail.
"""

from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from botocore.exceptions import ClientError

from fake_stepfunctions import ACCOUNT, REGION, _Checked

PROD, STAGING = "prod", "staging"
IMAGES = f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com"
OUT_OF_MEMORY = "OutOfMemoryError: Container killed due to memory usage"
_USAGE_HOURS = 14 * 24
_HOUR = timedelta(hours=1)
_LIST_MOST = 100


def _arn(kind: str, rest: str) -> str:
    return f"arn:aws:ecs:{REGION}:{ACCOUNT}:{kind}/{rest}"


def task_id(seed: str) -> str:
    """
    A task's ID, the same for the same words each time.
    """
    return uuid.uuid5(uuid.NAMESPACE_DNS, seed).hex


def container(name: str, image: str, **more: Any) -> dict[str, Any]:
    """
    A container definition that logs to /ecs/<name>, unless `logs=False`.
    """
    logs = {"logDriver": "awslogs", "options": {"awslogs-group": f"/ecs/{name}", "awslogs-region": REGION,
                                                "awslogs-stream-prefix": "ecs"}}
    has_logs = more.pop("logs", True)
    made = {"name": name, "image": image, "essential": True, "cpu": 0, "environment": [], "secrets": [],
            "portMappings": [], **more}
    return {**made, "logConfiguration": logs} if has_logs else made


@dataclass
class World:
    """
    What the fake ECS holds: services, tasks and task definitions as ECS gives them, each service's usage (the average
    and highest CPU and memory of each hour) and the lines each task wrote, by its ID.
    """

    now: datetime
    services: list[dict[str, Any]] = field(default_factory=list)
    tasks: list[dict[str, Any]] = field(default_factory=list)
    definitions: dict[str, dict[str, Any]] = field(default_factory=dict)
    usage: dict[tuple[str, str], tuple[float, float, float, float]] = field(default_factory=dict)
    climbing: set[tuple[str, str]] = field(default_factory=set)
    lines: dict[str, list[str]] = field(default_factory=dict)

    def ago(self, minutes: float) -> datetime:
        return self.now - timedelta(minutes=minutes)

    def define(self, label: str, size: tuple[int, int], containers: list[dict[str, Any]], **more: Any) -> str:
        """
        Adds the task definition 'family:revision' and gives its ARN.
        """
        family, _, revision = label.partition(":")
        arn = _arn("task-definition", label)
        self.definitions[arn] = {
            "taskDefinitionArn": arn, "family": family, "revision": int(revision), "cpu": str(size[0]),
            "memory": str(size[1]), "containerDefinitions": containers, "networkMode": "awsvpc",
            "executionRoleArn": f"arn:aws:iam::{ACCOUNT}:role/ecsTaskExecutionRole",
            "taskRoleArn": f"arn:aws:iam::{ACCOUNT}:role/{family}", "status": "ACTIVE", **more}
        return arn

    def deployment(self, definition: str, desired: int, running: int, *, minutes: float = 60 * 24 * 6,
                   **more: Any) -> dict[str, Any]:
        """
        A deployment made `minutes` ago, PRIMARY and COMPLETED unless `more` says otherwise.
        """
        return {"id": f"ecs-svc/{int(task_id(definition + str(minutes))[:14], 16)}", "status": "PRIMARY",
                "taskDefinition": definition, "desiredCount": desired, "runningCount": running, "pendingCount": 0,
                "failedTasks": 0, "rolloutState": "COMPLETED", "createdAt": self.ago(minutes),
                "updatedAt": self.ago(max(minutes - 4, 0)), **more}

    def add_service(self, ref: str, definition: str, counts: tuple[int, int, int], **more: Any) -> dict[str, Any]:
        """
        Adds the service 'cluster/name' with (desired, running, pending) tasks, and its running tasks.
        """
        cluster, _, name = ref.partition("/")
        desired, running, pending = counts
        breaker = {"deploymentCircuitBreaker": {"enable": True, "rollback": True}, "maximumPercent": 200,
                   "minimumHealthyPercent": 100}
        made = {
            "serviceName": name, "serviceArn": _arn("service", ref), "clusterArn": _arn("cluster", cluster),
            "status": "ACTIVE", "desiredCount": desired, "runningCount": running, "pendingCount": pending,
            "launchType": "FARGATE", "taskDefinition": definition, "schedulingStrategy": "REPLICA",
            "deploymentConfiguration": breaker, "createdAt": self.ago(60 * 24 * 90), "loadBalancers": [],
            "deployments": [self.deployment(definition, desired, running)],
            "networkConfiguration": {"awsvpcConfiguration": {
                "subnets": ["subnet-0a11", "subnet-0b22"], "securityGroups": ["sg-0c33"],
                "assignPublicIp": "DISABLED"}},
            "events": [self.event(ref, 60 * hour + 7, "has reached a steady state.") for hour in (2, 8, 14)], **more}
        self.services.append(made)
        for number in range(running):
            self.add_task(ref, definition, minutes=60 * 20 + number * 9, group=f"service:{name}")
        return made

    def event(self, ref: str, minutes: float, says: str) -> dict[str, Any]:
        """
        A service's event, worded as ECS words them.
        """
        name = ref.partition("/")[2]
        return {"id": task_id(f"{ref}{minutes}{says}"), "createdAt": self.ago(minutes),
                "message": f"(service {name}) {says}"}

    def add_task(self, ref: str, definition: str, *, minutes: float, group: str, **more: Any) -> dict[str, Any]:
        """
        Adds a running task that started `minutes` ago.
        """
        cluster = ref.partition("/")[0]
        made_from, identity = self.definitions[definition], task_id(f"{ref}{definition}{minutes}")
        made = {
            "taskArn": _arn("task", f"{cluster}/{identity}"), "clusterArn": _arn("cluster", cluster),
            "taskDefinitionArn": definition, "group": group, "lastStatus": "RUNNING", "desiredStatus": "RUNNING",
            "launchType": "FARGATE", "cpu": made_from["cpu"], "memory": made_from["memory"],
            "availabilityZone": f"{REGION}{'ab'[len(self.tasks) % 2]}", "createdAt": self.ago(minutes + 1),
            "startedAt": self.ago(minutes), "healthStatus": "UNKNOWN",
            "containers": [{"name": each["name"], "lastStatus": "RUNNING", "healthStatus": "UNKNOWN"}
                           for each in made_from["containerDefinitions"]], **more}
        self.tasks.append(made)
        return made

    def stop(self, task: dict[str, Any], *, minutes: float, code: str, reason: str,
             ended: dict[str, Any] | None = None) -> str:
        """
        Stops a task `minutes` ago, for ECS's stop code and reason, `ended` being how its first container ended. Gives
        the task's ID.
        """
        task.update({"lastStatus": "STOPPED", "desiredStatus": "STOPPED", "stoppedAt": self.ago(minutes),
                     "stopCode": code, "stoppedReason": reason})
        for each in task["containers"]:
            each["lastStatus"] = "STOPPED"
        task["containers"][0].update(ended or {})
        return task["taskArn"].rsplit("/", 1)[-1]


def _short_of_memory(world: World) -> None:
    ref, web = f"{PROD}/checkout-api", {"portMappings": [{"containerPort": 8080, "protocol": "tcp"}]}
    settings = [{"name": "LOG_LEVEL", "value": "info"}, {"name": "CACHE_ITEMS", "value": "500000"}]
    before = world.define("checkout-api:41", (512, 1024), [container("checkout-api", f"{IMAGES}/checkout-api:2.8.1",
                                                                     environment=settings, **web)])
    after = world.define("checkout-api:42", (512, 1024), [container("checkout-api", f"{IMAGES}/checkout-api:2.9.0",
                                                                    environment=settings, **web)])
    events = [world.event(ref, 3, "has started 1 tasks: (task 0f3c)."),
              world.event(ref, 4, f"(task 1b7a) failed container health checks. {OUT_OF_MEMORY}"),
              world.event(ref, 6, "is unable to consistently start tasks successfully. For more information, see the "
                                  "Troubleshooting section."),
              world.event(ref, 38, "has started 4 tasks: (task 1b7a) (task 2c8b) (task 3d9c) (task 4ead)."),
              world.event(ref, 60 * 9, "has reached a steady state.")]
    rolling = world.deployment(after, 4, 0, minutes=38, pendingCount=1, failedTasks=6, rolloutState="IN_PROGRESS",
                               rolloutStateReason="ECS deployment is in progress.", updatedAt=world.ago(1))
    leaving = world.deployment(before, 4, 2, status="ACTIVE")
    world.add_service(ref, before, (4, 2, 1), taskDefinition=after, deployments=[rolling, leaving], events=events,
                      loadBalancers=[{"targetGroupArn": f"arn:aws:elasticloadbalancing:{REGION}:{ACCOUNT}:targetgroup/"
                                                        "checkout/1", "containerName": "checkout-api",
                                      "containerPort": 8080}],
                      deploymentConfiguration={"maximumPercent": 200, "minimumHealthyPercent": 50})
    for number in range(6):
        task = world.add_task(ref, after, minutes=36 - number * 5, group="service:checkout-api")
        stopped = world.stop(task, minutes=32 - number * 5, code="EssentialContainerExited",
                             reason="Essential container in task exited", ended={"exitCode": 137,
                                                                                 "reason": OUT_OF_MEMORY})
        world.lines[stopped] = ["INFO  checkout-api 2.9.0 starting on port 8080", "INFO  warming the price cache",
                                "INFO  price cache holds 180,000 items (612 MB)", "INFO  serving",
                                "WARN  GC overhead: 71% of the last 10 s", "INFO  price cache holds 441,000 items (987 MB)"]
    world.usage[(PROD, "checkout-api")] = (34.0, 58.0, 71.0, 99.6)
    world.climbing.add((PROD, "checkout-api"))


def _no_room(world: World) -> None:
    ref = f"{PROD}/search-indexer"
    definition = world.define("search-indexer:7", (2048, 8192), [container("search-indexer",
                                                                          f"{IMAGES}/search-indexer:1.4.0")])
    says = ("was unable to place a task because no container instance met all of its requirements. The closest matching "
            "container-instance 9f2e has insufficient memory available.")
    world.add_service(ref, definition, (2, 0, 0), launchType="EC2",
                      events=[world.event(ref, minutes, says) for minutes in (4, 64, 124)])


def _failed_deployment(world: World) -> None:
    ref = f"{STAGING}/checkout-api"
    good = world.define("checkout-api-staging:88", (256, 512), [container("checkout-api",
                                                                         f"{IMAGES}/checkout-api:2.8.1")])
    bad = world.define("checkout-api-staging:89", (256, 512), [container("checkout-api",
                                                                        f"{IMAGES}/checkout-api:2.9.0-rc3")])
    failed = world.deployment(bad, 0, 0, minutes=44, status="ACTIVE", rolloutState="FAILED", failedTasks=3,
                              rolloutStateReason="ECS deployment circuit breaker: tasks failed to start.")
    world.add_service(ref, good, (1, 1, 0), deployments=[world.deployment(good, 1, 1), failed], events=[
        world.event(ref, 28, "has reached a steady state."),
        world.event(ref, 31, "(deployment ecs-svc/8842) deployment failed: tasks failed to start."),
        world.event(ref, 31, "rolling back to deployment ecs-svc/8817.")])
    image = f"{IMAGES}/checkout-api:2.9.0-rc3"
    for number in range(3):
        task = world.add_task(ref, bad, minutes=42 - number * 4, group="service:checkout-api")
        task.pop("startedAt")
        world.stop(task, minutes=41 - number * 4, code="TaskFailedToStart",
                   reason=f"CannotPullContainerError: pull image manifest has been retried 1 time(s): failed to resolve "
                          f"ref {image}: {image}: not found")
    world.usage[(STAGING, "checkout-api")] = (3.0, 9.0, 38.0, 41.0)


def _steady_services(world: World) -> None:
    worker = world.define("payments-worker:19", (1024, 2048), [
        container("payments-worker", f"{IMAGES}/payments-worker:5.2.0", healthCheck={"command": ["CMD", "./healthy"]},
                  secrets=[{"name": "STRIPE_KEY", "valueFrom": f"arn:aws:ssm:{REGION}:{ACCOUNT}:parameter/stripe"}])])
    world.add_service(f"{PROD}/payments-worker", worker, (3, 3, 0))
    service = world.services[-1]
    service.pop("launchType")
    service["capacityProviderStrategy"] = [{"capacityProvider": "FARGATE_SPOT", "weight": 1, "base": 0}]
    world.usage[(PROD, "payments-worker")] = (52.0, 74.0, 61.0, 68.0)
    web = world.define("storefront-web:112", (2048, 8192), [
        container("storefront-web", f"{IMAGES}/storefront-web:latest",
                  portMappings=[{"containerPort": 3000, "protocol": "tcp"}])])
    world.add_service(f"{PROD}/storefront-web", web, (6, 6, 0), loadBalancers=[
        {"targetGroupArn": f"arn:aws:elasticloadbalancing:{REGION}:{ACCOUNT}:targetgroup/web/1",
         "containerName": "storefront-web", "containerPort": 3000}])
    world.usage[(PROD, "storefront-web")] = (7.0, 14.0, 16.0, 19.0)


def _quiet_services(world: World) -> None:
    sender = world.define("email-sender:3", (256, 512), [
        container("email-sender", f"{IMAGES}/email-sender:0.9.2", logs=False,
                  environment=[{"name": "SMTP_PASSWORD", "value": "never-shown-anywhere"}],
                  healthCheck={"command": ["CMD", "true"]})],
        runtimePlatform={"cpuArchitecture": "ARM64", "operatingSystemFamily": "LINUX"})
    world.add_service(f"{PROD}/email-sender", sender, (1, 1, 0))
    world.usage[(PROD, "email-sender")] = (4.0, 12.0, 44.0, 47.0)
    reports = world.define("monthly-reports:5", (4096, 16384), [container("monthly-reports",
                                                                         f"{IMAGES}/monthly-reports:3.0.0")])
    world.add_service(f"{PROD}/monthly-reports", reports, (0, 0, 0))


def _lone_tasks(world: World) -> None:
    load = world.define("nightly-import:14", (1024, 4096), [container("nightly-import",
                                                                     f"{IMAGES}/nightly-import:1.1.0")])
    move = world.define("db-migrate:2", (256, 512), [container("db-migrate", f"{IMAGES}/db-migrate:2.9.0")])
    fine = world.add_task(f"{PROD}/", load, minutes=52, group="family:nightly-import")
    world.stop(fine, minutes=33, code="EssentialContainerExited", reason="Essential container in task exited",
               ended={"exitCode": 0})
    failed = world.add_task(f"{PROD}/", load, minutes=24, group="family:nightly-import")
    stopped = world.stop(failed, minutes=21, code="EssentialContainerExited",
                         reason="Essential container in task exited", ended={"exitCode": 1})
    world.lines[stopped] = ["reading s3://acme-raw/customers/2026-12-24.csv", "Traceback (most recent call last):",
                            '  File "/app/load.py", line 48, in <module>', "    amount = float(row['amount'])",
                            "ValueError: could not convert string to float: 'n/a'"]
    world.add_task(f"{PROD}/", move, minutes=2, group="family:db-migrate")


def acme(now: datetime | None = None) -> World:
    """
    acme's clusters, services and tasks as of `now`.
    """
    world = World(now or datetime.now(timezone.utc).replace(microsecond=0))
    for add in (_short_of_memory, _no_room, _failed_deployment, _steady_services, _quiet_services, _lone_tasks):
        add(world)
    return world


class FakeECS(_Checked):
    """
    ECS's read calls over a World.
    """

    service = "ecs"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _clusters(self) -> list[str]:
        arns = [each["clusterArn"] for each in [*self.world.services, *self.world.tasks]]
        return list(dict.fromkeys(arns))

    def _is_running(self, task: dict[str, Any]) -> bool:
        return task["lastStatus"] != "STOPPED"

    def _list_clusters(self, **params: Any) -> dict[str, Any]:
        return {"clusterArns": self._clusters()}

    def _describe_clusters(self, clusters: list[str], **params: Any) -> dict[str, Any]:
        assert len(clusters) <= _LIST_MOST
        found = [{"clusterArn": arn, "clusterName": arn.rsplit("/", 1)[-1], "status": "ACTIVE", "pendingTasksCount": 0,
                  "runningTasksCount": sum(task["clusterArn"] == arn and self._is_running(task)
                                           for task in self.world.tasks)} for arn in clusters]
        return {"clusters": found}

    def _in(self, items: list[dict[str, Any]], cluster: str) -> list[dict[str, Any]]:
        return [each for each in items if each["clusterArn"].rsplit("/", 1)[-1] == cluster]

    def _list_services(self, cluster: str, **params: Any) -> dict[str, Any]:
        return {"serviceArns": [each["serviceArn"] for each in self._in(self.world.services, cluster)]}

    def _describe_services(self, services: list[str], cluster: str, **params: Any) -> dict[str, Any]:
        assert len(services) <= 10, "DescribeServices takes 10 at a time"
        if cluster not in {arn.rsplit("/", 1)[-1] for arn in self._clusters()}:
            raise ClientError({"Error": {"Code": "ClusterNotFoundException", "Message": "Cluster not found."}},
                              "DescribeServices")
        wanted = {each.rsplit("/", 1)[-1] for each in services}
        return {"services": [each for each in self._in(self.world.services, cluster) if each["serviceName"] in wanted]}

    def _describe_task_definition(self, taskDefinition: str, **params: Any) -> dict[str, Any]:
        return {"taskDefinition": self.world.definitions[taskDefinition]}

    def _list_tasks(self, cluster: str, serviceName: str = "", desiredStatus: str = "RUNNING",
                    **params: Any) -> dict[str, Any]:
        wants_running = desiredStatus == "RUNNING"
        return {"taskArns": [task["taskArn"] for task in self._in(self.world.tasks, cluster)
                             if self._is_running(task) == wants_running
                             and (not serviceName or task["group"] == f"service:{serviceName}")]}

    def _describe_tasks(self, tasks: list[str], cluster: str, **params: Any) -> dict[str, Any]:
        assert len(tasks) <= _LIST_MOST, "DescribeTasks takes 100 at a time"
        wanted = {each.rsplit("/", 1)[-1] for each in tasks}
        return {"tasks": [task for task in self._in(self.world.tasks, cluster)
                          if task["taskArn"].rsplit("/", 1)[-1] in wanted]}


class FakeUsage(_Checked):
    """
    GetMetricData for AWS/ECS: a value an hour of each service's CPUUtilization and MemoryUtilization, up and down over
    the day around the World's numbers, or climbing to them over the last six hours.
    """

    service = "cloudwatch"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _value(self, key: tuple[str, str], place: int, hours_ago: int) -> float:
        most = self.world.usage[key][place]
        if key in self.world.climbing and place > 1:
            return max(most - hours_ago * 9.0, most * 0.45) if hours_ago < 6 else most * 0.45
        return most * (0.8 + 0.2 * math.cos(hours_ago * math.tau / 24))

    def _get_metric_data(self, MetricDataQueries: list[dict[str, Any]], StartTime: datetime, EndTime: datetime,
                         **params: Any) -> dict[str, Any]:
        this_hour = self.world.now.replace(minute=0, second=0, microsecond=0)
        results = []
        for query in MetricDataQueries:
            stat = query["MetricStat"]
            named = {each["Name"]: each["Value"] for each in stat["Metric"]["Dimensions"]}
            key = (named["ClusterName"], named["ServiceName"])
            place = 2 * (stat["Metric"]["MetricName"] == "MemoryUtilization") + (stat["Stat"] == "Maximum")
            hours = [ago for ago in range(_USAGE_HOURS) if StartTime <= this_hour - ago * _HOUR < EndTime]
            hours = hours if key in self.world.usage else []
            results.append({"Id": query["Id"], "Label": stat["Metric"]["MetricName"], "StatusCode": "Complete",
                            "Timestamps": [this_hour - ago * _HOUR for ago in hours],
                            "Values": [self._value(key, place, ago) for ago in hours]})
        return {"MetricDataResults": results}


class FakeTaskLogs(_Checked):
    """
    GetLogEvents over the lines each task wrote, a second apart up to when it stopped.
    """

    service = "logs"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world

    def _get_log_events(self, logStreamName: str, limit: int = 100, **params: Any) -> dict[str, Any]:
        identity = logStreamName.rsplit("/", 1)[-1]
        lines = self.world.lines.get(identity)
        if lines is None:
            raise ClientError({"Error": {"Code": "ResourceNotFoundException",
                                         "Message": "The specified log stream does not exist."}}, "GetLogEvents")
        task = next(each for each in self.world.tasks if each["taskArn"].endswith(identity))
        ended = int(task.get("stoppedAt", self.world.now).timestamp() * 1000)
        return {"events": [{"timestamp": ended - (len(lines) - at) * 1000, "message": line, "ingestionTime": ended}
                           for at, line in enumerate(lines)][-limit:]}


def clients(world: World) -> dict[str, Any]:
    """
    The clients ECSAnalyzer(clients=) takes, over one World.
    """
    return {"ecs": FakeECS(world), "cloudwatch": FakeUsage(world), "logs": FakeTaskLogs(world)}
