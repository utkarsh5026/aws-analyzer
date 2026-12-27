"""
The region's ECS services for the web page (GET /api/ecs/services), read in two steps as the VPC list is (vpc_list.py),
so the list shows at once and fills in:

    list   every service of every cluster with its deployments, task definition and the tasks that stopped in about the
           last hour, and the tasks run on their own (services())
    usage  how much of their CPU and memory each service's tasks used over the last USAGE_DAYS, from CloudWatch (add_usage())

Each step answers the whole list as far as it's read, each line worked out by the same pure analysis the service's page
draws (service_overview), so a line and its page say the same. What's read is kept for LIST_KEPT seconds.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..ecs.analysis import lone_task_rank, problem_rank, service_overview
from ..ecs.analyzer import LONGEST_DAYS, PERMISSIONS, USAGE_DAYS
from ..ecs.models import RegionServices, ServiceFacts
from .list_windows import ListWindow, WindowReads, list_window
from .ecs_parts import PageTask, page_task
from .page_parts import PageFinding, page_findings

STEPS = ("list", "usage")
LIST_KEPT = 120.0
LONE_TASKS_MOST = 50
_PART_WORDS = {"services": "services", "definition": "task definitions", "tasks": "running tasks",
               "stopped": "tasks that stopped", "usage": "CPU and memory used"}


@dataclass
class ListedService:
    """
    One service's line in the list. `ref` ('cluster/name') opens its page; `status` / `tone` / `why` are its pill and
    the few words under it. `cpu_peak` and `memory_peak` are None until the usage is read, `monthly_cost` when there's
    no price for it (EC2). `rank` is its place in a "problems first" order (higher first).
    """

    ref: str
    name: str
    cluster: str
    launch: str
    size: str
    definition: str
    running: int
    desired: int
    pending: int
    failed: int
    status: str
    tone: str
    why: str
    findings: list[PageFinding]
    cpu_peak: float | None
    memory_peak: float | None
    monthly_cost: float | None
    rank: list[float]


@dataclass
class ListNote:
    """
    A note above the list (a part that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class ServiceListing:
    """
    The services in `region` as far as `steps` have read them, the tasks no service keeps, the notes above them, how
    many CloudWatch metrics the usage took and what that cost (USD), and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    clusters: list[str]
    services: list[ListedService]
    lone_tasks: list[PageTask]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime


def listed_service(facts: ServiceFacts, prices: dict[str, float]) -> ListedService:
    """
    What the list says about one service.
    """
    overview, service, definition = service_overview(facts, prices), facts.service, facts.definition
    status, numbers = overview.status, overview.numbers
    return ListedService(
        ref=service.ref, name=service.name, cluster=service.cluster, launch=service.launch_words,
        size=definition.size if definition else "", definition=definition.label if definition else "",
        running=service.running, desired=service.desired, pending=service.pending, failed=numbers.failed,
        status=status.label, tone=status.tone, why=status.why, findings=page_findings(overview.findings),
        cpu_peak=numbers.cpu_peak, memory_peak=numbers.memory_peak, monthly_cost=numbers.monthly,
        rank=list(problem_rank(status, facts)),
    )


def list_notes(found: RegionServices) -> list[ListNote]:
    """
    A note above the list for each part that couldn't be read, with the permission it needs.
    """
    errors = dict(found.errors)
    for facts in found.services:
        errors.update(facts.errors)
    notes = []
    for section, code in errors.items():
        message = (f"Couldn't read the {_PART_WORDS.get(section, section)} in {found.region} "
                   f"({_why(code, PERMISSIONS[section])}), so the list says less about each service.")
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's services as far as they're read, the steps done, when, and the metrics the second took.
    """

    found: RegionServices
    steps: list[str]
    seconds_at: float
    read_at: datetime
    metrics_read: int = 0


class ServiceLister:
    """
    The service list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = USAGE_DAYS,
             until: date | None = None) -> ServiceListing:
        """
        The region's services read up to `step` ('list' or 'usage'), the list made first when it wasn't; refresh=True
        reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            if kept is None:
                kept = self._reads.keep(window, _Kept(core.services(), ["list"], time.monotonic(), _utcnow()))
            if step == "usage" and step not in kept.steps:
                before = core.metrics_read
                core.add_usage(kept.found.services, days=days, until=until)
                kept.metrics_read = core.metrics_read - before
                kept.steps.append(step)
            return self._answer(core, kept, window)

    @staticmethod
    def _answer(core: Any, kept: _Kept, window: ListWindow) -> ServiceListing:
        found = kept.found
        lone = sorted(found.lone_tasks, key=lone_task_rank, reverse=True)[:LONE_TASKS_MOST]
        return ServiceListing(
            region=found.region, steps=list(kept.steps), days=window.days, until=window.until, clusters=found.clusters,
            services=[listed_service(facts, core.prices) for facts in found.services],
            lone_tasks=[page_task(task) for task in lone], notes=list_notes(found), metrics_read=kept.metrics_read,
            read_cost=kept.metrics_read * core.prices["metric_read"], read_at=kept.read_at,
        )
