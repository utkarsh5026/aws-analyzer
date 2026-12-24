"""
A task as the ECS pages draw it, shared by the service list (ecs_list.py: tasks run on their own) and a service's page
(ecs_pages.py): what it's doing or why it stopped, in plain words, with the containers whose last lines can be read.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..ecs.analysis import explain_stop
from ..ecs.helpers import size_words
from ..ecs.models import EcsTask

_STATUS_WORDS = {"PROVISIONING": "Getting ready", "PENDING": "Starting", "ACTIVATING": "Starting",
                 "RUNNING": "Running", "DEACTIVATING": "Stopping", "STOPPING": "Stopping",
                 "DEPROVISIONING": "Stopping"}
UNHEALTHY = "UNHEALTHY"


@dataclass
class PageTask:
    """
    One task: `title` is what it's doing or why it stopped, `means` and `fix` that in a sentence each (stopped tasks
    only), `said` ECS's own words, `exits` how its containers ended ('app: exit code 1').
    """

    id: str
    cluster: str
    definition: str
    size: str
    zone: str
    title: str
    tone: str
    means: str
    fix: str
    said: str
    exits: list[str]
    containers: list[str]
    is_stopped: bool
    started: datetime | None
    stopped: datetime | None
    seconds: float | None


def _exits(task: EcsTask) -> list[str]:
    ended = []
    for container in task.containers:
        code = "" if container.exit_code is None else f"exit code {container.exit_code}"
        words = ", ".join(part for part in (code, container.reason) if part)
        if words:
            ended.append(f"{container.name}: {words}")
    return ended


def page_task(task: EcsTask) -> PageTask:
    """
    One task in words (see PageTask).
    """
    title, tone, means, fix = _STATUS_WORDS.get(task.status, task.status.title()), "", "", ""
    if task.is_stopped:
        stop = explain_stop(task)
        title, tone, means, fix = stop.title, stop.tone, stop.means, stop.fix
    elif task.health == UNHEALTHY:
        title, tone = "Running, but unhealthy", "bad"
    elif task.status == "RUNNING":
        tone = "ok"
    return PageTask(
        id=task.id, cluster=task.cluster, definition=task.definition_label, size=size_words(task.cpu, task.memory),
        zone=task.zone, title=title, tone=tone, means=means, fix=fix, said=task.stop_reason, exits=_exits(task),
        containers=[container.name for container in task.containers], is_stopped=task.is_stopped,
        started=task.started, stopped=task.stopped, seconds=task.seconds,
    )
