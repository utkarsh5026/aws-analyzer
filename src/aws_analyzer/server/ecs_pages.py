"""
An ECS service's page as data (GET /api/ecs/service?ref=&days=), read once with ECSAnalyzer.service() and turned into
what the page draws with the pure analysis in ecs/analysis/:

    verdict      one sentence on whether it's up, and if not why, with its tone
    numbers      the strip: tasks running and wanted, tasks that failed, CPU and memory at their highest, cost a month
    usage        CPU and memory an hour, the average and the highest, in percent of what a task has
    deployments  each version being run or given up on, with when it began
    findings     service_findings, worst first; `passing`, the checks it passed
    tasks        the running ones and those ECS still remembers, each stopped one with why
    events       what ECS wrote about it, newest first
    containers   its task definition's, the names of their environment variables and secrets, never a value
    answers      why its tasks don't stay up and whether that's serious (ecs/analysis/answers.py), none when they do

and a task's last log lines (GET /api/ecs/task-log?cluster=&task=&container=). A page is kept for PAGE_KEPT seconds per
service and window, so moving between its tabs reads nothing. Nothing here writes to AWS: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..ecs.analysis import CostPart, EventLine, ServiceNumbers, Verdict, event_lines, service_overview
from ..ecs.analysis.answers import serious_answer, why_answer
from ..ecs.analyzer import LONGEST_DAYS, PERMISSIONS, USAGE_DAYS
from ..ecs.helpers import last_part, size_words
from ..ecs.models import FARGATE_SPOT, ContainerDef, Deployment, ServiceFacts, TaskLog, UsagePoint
from .ecs_parts import PageTask, page_task
from .log_lines import WrittenLine, written_line
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "ecs"
PAGE_KEPT = 60
_ROLLOUTS = {"COMPLETED": ("Running", "ok"), "IN_PROGRESS": ("Rolling out", "warn"), "FAILED": ("Failed", "bad")}
_PART_WORDS = {"definition": "Its task definition", "tasks": "Its running tasks",
               "stopped": "The tasks that stopped", "usage": "Its CPU and memory"}


@dataclass
class PageService:
    """
    Which service the page is about, and how it's set up.
    """

    ref: str
    name: str
    cluster: str
    region: str
    arn: str
    launch: str
    size: str
    arch: str
    definition: str
    created: datetime | None
    is_daemon: bool
    target_groups: int
    has_circuit_breaker: bool
    rolls_back: bool
    subnets: list[str]
    security_groups: list[str]
    has_public_ip: bool
    network_mode: str
    task_role: str
    execution_role: str
    log_groups: list[str]


@dataclass
class PageDeployment:
    """
    One deployment: the version it runs, how it's going in words with a tone, its tasks and when it began.
    """

    id: str
    definition: str
    status: str
    tone: str
    is_newest: bool
    running: int
    desired: int
    failed: int
    reason: str
    created: datetime | None


@dataclass
class PageContainer:
    """
    One container of the task definition, as the Settings tab shows it.
    """

    name: str
    image: str
    size: str
    essential: bool
    log_group: str
    log_driver: str
    has_health_check: bool
    ports: list[int]
    env_names: list[str]
    secret_names: list[str]


@dataclass
class ServicePage:
    """
    The page (see the module's docstring).
    """

    service: PageService
    days: int
    until: date | None
    read_at: datetime
    verdict: Verdict
    numbers: ServiceNumbers
    usage: list[UsagePoint]
    deployments: list[PageDeployment]
    findings: list[PageFinding]
    passing: list[str]
    tasks: list[PageTask]
    events: list[EventLine]
    containers: list[PageContainer]
    cost: list[CostPart]
    cost_note: str
    notes: list[str]
    answers: list[PageAnswer] = field(default_factory=list)


def _page_service(facts: ServiceFacts) -> PageService:
    service, definition = facts.service, facts.definition
    return PageService(
        ref=service.ref, name=service.name, cluster=service.cluster, region=facts.region, arn=service.arn,
        launch=service.launch_words, size=definition.size if definition else "",
        arch="ARM" if definition and definition.arch == "ARM64" else "x86", definition=last_part(service.definition),
        created=service.created, is_daemon=service.is_daemon, target_groups=service.target_groups,
        has_circuit_breaker=service.has_circuit_breaker, rolls_back=service.rolls_back, subnets=service.subnets,
        security_groups=service.security_groups, has_public_ip=service.has_public_ip,
        network_mode=definition.network_mode if definition else "",
        task_role=definition.task_role if definition else "",
        execution_role=definition.execution_role if definition else "",
        log_groups=definition.log_groups if definition else [],
    )


def _page_deployment(deployment: Deployment) -> PageDeployment:
    words, tone = _ROLLOUTS.get(deployment.rollout, ("Running", ""))
    is_newest = deployment.status == "PRIMARY"
    is_settled = deployment.rollout not in ("FAILED", "IN_PROGRESS")
    if is_settled and deployment.running < deployment.desired:
        words, tone = "Short of tasks", "bad"
    if not is_newest and deployment.rollout != "FAILED":
        words, tone = "Being replaced", ""
    return PageDeployment(
        id=deployment.id, definition=last_part(deployment.definition), status=words, tone=tone, is_newest=is_newest,
        running=deployment.running, desired=deployment.desired, failed=deployment.failed, reason=deployment.reason,
        created=deployment.created,
    )


def _page_container(container: ContainerDef) -> PageContainer:
    return PageContainer(
        name=container.name, image=container.image, size=size_words(container.cpu, container.memory),
        essential=container.essential, log_group=container.log_group, log_driver=container.log_driver,
        has_health_check=container.has_health_check, ports=container.ports, env_names=container.env_names,
        secret_names=container.secret_names,
    )


def cost_note(facts: ServiceFacts) -> str:
    """
    What the cost leaves out, or why there's none.
    """
    if not facts.service.is_fargate:
        return "Its tasks run on your own instances, so it costs what they do. ECS itself is free."
    if facts.service.launch == FARGATE_SPOT:
        return "At the on-demand price, as if every task ran all month. Spot costs less, and changes by the day."
    return "As if the tasks it wants now ran all month, at Fargate's price. Load balancers and data aren't in it."


def _notes(facts: ServiceFacts) -> list[str]:
    return [f"{_PART_WORDS.get(section, section)} couldn't be read ({_why(code, PERMISSIONS[section])})."
            for section, code in facts.errors.items()]


def service_page(facts: ServiceFacts, prices: dict[str, float], read_at: datetime) -> ServicePage:
    """
    The page of one service, from what was read about it.
    """
    overview = service_overview(facts, prices)
    stopped = sorted(facts.stopped, key=lambda task: task.stopped.timestamp() if task.stopped else 0.0, reverse=True)
    containers = facts.definition.containers if facts.definition else []
    return ServicePage(
        service=_page_service(facts), days=facts.days, until=facts.until, read_at=read_at, verdict=overview.verdict,
        numbers=overview.numbers, usage=facts.usage,
        deployments=[_page_deployment(each) for each in facts.service.deployments],
        findings=page_findings(overview.findings), passing=overview.passing,
        tasks=[page_task(task) for task in [*facts.tasks, *stopped]], events=event_lines(facts.service.events),
        containers=[_page_container(each) for each in containers], cost=overview.cost, cost_note=cost_note(facts),
        notes=_notes(facts), answers=page_answers([why_answer(facts), serious_answer(facts)]),
    )


@dataclass
class TaskLogPage:
    """
    The last lines one container of a task wrote, each with its level, or why there are none.
    """

    container: str
    containers: list[str]
    group: str
    stream: str
    lines: list[WrittenLine]
    missing: str


def task_log_page(log: TaskLog) -> TaskLogPage:
    """
    A task's log as the page draws it.
    """
    lines = [written_line(at, text) for at, text in log.lines]
    return TaskLogPage(log.container, log.containers, log.group, log.stream, lines, log.missing)


class EcsPages:
    """
    The services' pages, each kept for PAGE_KEPT seconds.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[str, int, date | None], tuple[float, ServicePage]] = {}
        self._lock = threading.Lock()

    def page(self, ref: str, *, days: int = USAGE_DAYS, until: date | None = None, refresh: bool = False) -> ServicePage:
        """
        The page of the service `ref` ('cluster/service') over the last `days` (up to the day `until` when given).
        Raises ValueError for a window it can't read, and _Hint when there's no such service.
        """
        if not 1 <= days <= LONGEST_DAYS:
            raise ValueError(f"days= is 1 to {LONGEST_DAYS}; got {days}")
        key = (ref, days, until)
        with self._lock:
            read_before, page = self._kept.get(key, (0.0, None))
            if page is not None and not refresh and time.monotonic() - read_before < PAGE_KEPT:
                return page
            core: Any = self.runner.core(SERVICE)
            page = service_page(core.service(ref, days=days, until=until), core.prices, _utcnow())
            self._kept[key] = (time.monotonic(), page)
            return page

    def task_log(self, cluster: str, task: str, container: str) -> TaskLogPage:
        """
        The last lines one of a task's containers wrote.
        """
        return task_log_page(self.runner.core(SERVICE).task_log(cluster, task, container))
