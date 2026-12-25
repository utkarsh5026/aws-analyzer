"""
What ECSAnalyzer reads, as dataclasses: a service with its deployments and events, the task definition it runs, its
tasks (running, and the ones that stopped in about the last hour) and how much of their CPU and memory they use.
Environment variables are kept by name only, never their values.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .helpers import SERVICE_GROUP, last_part, size_words

FARGATE = "FARGATE"
FARGATE_SPOT = "FARGATE_SPOT"
EC2 = "EC2"
LAUNCH_WORDS = {FARGATE: "Fargate", FARGATE_SPOT: "Fargate Spot", EC2: "EC2", "EXTERNAL": "your own servers"}


@dataclass
class ContainerDef:
    """
    One container of a task definition: its image, whether the task stops when it does, its own CPU and memory limits,
    where it logs, whether it has a health check, its ports, and the names of its environment variables and secrets.
    """

    name: str
    image: str
    essential: bool = True
    cpu: int | None = None
    memory: int | None = None
    log_driver: str = ""
    log_group: str = ""
    log_prefix: str = ""
    log_region: str = ""
    has_health_check: bool = False
    ports: list[int] = field(default_factory=list)
    env_names: list[str] = field(default_factory=list)
    secret_names: list[str] = field(default_factory=list)


@dataclass
class TaskDefinition:
    """
    What a task is made from: its CPU units and memory (MB; None when only its containers say), platform, containers
    and roles.
    """

    arn: str
    family: str
    revision: int
    cpu: int | None = None
    memory: int | None = None
    arch: str = "X86_64"
    system: str = "LINUX"
    containers: list[ContainerDef] = field(default_factory=list)
    task_role: str = ""
    execution_role: str = ""
    storage_gb: int = 0
    network_mode: str = ""

    @property
    def label(self) -> str:
        return f"{self.family}:{self.revision}"

    @property
    def size(self) -> str:
        return size_words(self.cpu, self.memory)

    @property
    def log_groups(self) -> list[str]:
        return list(dict.fromkeys(c.log_group for c in self.containers if c.log_group))


@dataclass
class Deployment:
    """
    One version of a service being run: PRIMARY is the one it's moving to, ACTIVE one it's moving off.
    """

    id: str
    status: str
    definition: str
    desired: int
    running: int
    pending: int
    failed: int
    rollout: str
    reason: str
    created: datetime | None
    updated: datetime | None

    @property
    def definition_label(self) -> str:
        return last_part(self.definition)


@dataclass
class ServiceEvent:
    """
    One line ECS wrote about a service.
    """

    id: str
    time: datetime
    message: str


@dataclass
class EcsService:
    """
    A service: how many tasks it should run and does, on what, and its deployments and events, newest first.
    """

    name: str
    cluster: str
    arn: str
    status: str
    desired: int
    running: int
    pending: int
    launch: str
    definition: str
    is_daemon: bool = False
    created: datetime | None = None
    deployments: list[Deployment] = field(default_factory=list)
    events: list[ServiceEvent] = field(default_factory=list)
    has_circuit_breaker: bool = False
    rolls_back: bool = False
    controller: str = "ECS"
    target_groups: int = 0
    subnets: list[str] = field(default_factory=list)
    security_groups: list[str] = field(default_factory=list)
    has_public_ip: bool = False

    @property
    def ref(self) -> str:
        return f"{self.cluster}/{self.name}"

    @property
    def launch_words(self) -> str:
        return LAUNCH_WORDS.get(self.launch, self.launch)

    @property
    def is_fargate(self) -> bool:
        return self.launch in (FARGATE, FARGATE_SPOT)

    @property
    def primary(self) -> Deployment | None:
        return next((d for d in self.deployments if d.status == "PRIMARY"), None)


@dataclass
class TaskContainer:
    """
    How one container of a task is doing, or how it ended: its exit code and what ECS says about it.
    """

    name: str
    status: str
    exit_code: int | None = None
    reason: str = ""
    health: str = ""


@dataclass
class EcsTask:
    """
    One task: when it started and stopped, its health, and why it stopped, as ECS says it.
    """

    id: str
    arn: str
    cluster: str
    group: str
    definition: str
    status: str
    desired_status: str = ""
    health: str = ""
    launch: str = ""
    cpu: int | None = None
    memory: int | None = None
    zone: str = ""
    created: datetime | None = None
    started: datetime | None = None
    stopped: datetime | None = None
    stop_code: str = ""
    stop_reason: str = ""
    containers: list[TaskContainer] = field(default_factory=list)

    @property
    def service(self) -> str:
        """
        The service it belongs to, '' for a task run on its own.
        """
        return self.group.removeprefix(SERVICE_GROUP) if self.group.startswith(SERVICE_GROUP) else ""

    @property
    def is_stopped(self) -> bool:
        return self.status == "STOPPED"

    @property
    def definition_label(self) -> str:
        return last_part(self.definition)

    @property
    def seconds(self) -> float | None:
        """
        How long it ran, None when it never started or still runs.
        """
        return (self.stopped - self.started).total_seconds() if self.started and self.stopped else None


@dataclass
class UsagePoint:
    """
    An hour of a service: the average and highest share of their CPU and memory its tasks used, in percent.
    """

    time: datetime
    cpu: float | None = None
    cpu_most: float | None = None
    memory: float | None = None
    memory_most: float | None = None


@dataclass
class ServiceFacts:
    """
    Everything read about one service. `tasks` are those running or starting, `stopped` those ECS still remembers
    (about an hour). A part that couldn't be read is in `errors` with why.
    """

    service: EcsService
    region: str
    definition: TaskDefinition | None = None
    tasks: list[EcsTask] = field(default_factory=list)
    stopped: list[EcsTask] = field(default_factory=list)
    usage: list[UsagePoint] = field(default_factory=list)
    days: int = 7
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class RegionServices:
    """
    Every service in the region with what's needed to judge it, and the tasks run on their own (no service keeps
    them). `errors` holds what couldn't be read, by part.
    """

    region: str
    clusters: list[str]
    services: list[ServiceFacts]
    lone_tasks: list[EcsTask] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class TaskLog:
    """
    The last lines one container of a task wrote, oldest first, and where they are; `missing` says why there are none.
    """

    container: str
    containers: list[str]
    group: str = ""
    stream: str = ""
    lines: list[tuple[datetime, str]] = field(default_factory=list)
    missing: str = ""
