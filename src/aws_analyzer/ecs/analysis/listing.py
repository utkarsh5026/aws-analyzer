"""
What a list of services says about each one, pure: its status in a word or two with why, and where it goes in a
"problems first" order.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.fmt import _plural
from ..models import EcsTask, ServiceFacts
from .cost import peak
from .events import is_short_of_room
from .findings import CPU_HIGH, MEMORY_HIGH, Finding, failed_deployment
from .stops import explain_stop, failing_stops

_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}


@dataclass
class ServiceStatus:
    """
    A service's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok' or 'idle') and
    why, in a few words.
    """

    label: str
    tone: str
    why: str


def is_rolling_out(facts: ServiceFacts) -> bool:
    """
    Whether a deployment is under way.
    """
    primary = facts.service.primary
    return primary is not None and primary.rollout == "IN_PROGRESS"


def shortfall_reason(facts: ServiceFacts) -> str:
    """
    Why fewer tasks run than wanted, in a few words: how the last ones failed, or no room; '' when it isn't known.
    """
    failing = failing_stops(facts.stopped)
    if failing:
        title = failing[0].stop.title
        return f"{title[0].lower()}{title[1:]}"
    return "no room for its tasks" if is_short_of_room(facts.service.events) else ""


def _running_status(facts: ServiceFacts) -> ServiceStatus | None:
    service, why = facts.service, shortfall_reason(facts)
    if service.desired and not service.running:
        if is_rolling_out(facts) and not why:
            return ServiceStatus("Starting", "warn", "no task is up yet")
        return ServiceStatus("Down", "bad", why or f"0 of {_plural(service.desired, 'task')} running")
    if service.running < service.desired and (why or not is_rolling_out(facts)):
        return ServiceStatus("Short of tasks", "bad", why or f"{service.running} of {service.desired} running")
    if failed_deployment(facts) is not None:
        return ServiceStatus("Deployment failed", "bad", why or "still on the version before")
    failing = failing_stops(facts.stopped)
    if failing:
        count = sum(group.count for group in failing)
        return ServiceStatus("Tasks keep failing", "bad", f"{count} in the last hour, {why}")
    return ServiceStatus("Deploying", "warn", "a new version is rolling out") if is_rolling_out(facts) else None


def _usage_status(facts: ServiceFacts) -> ServiceStatus | None:
    memory, cpu = peak(facts, "memory_most"), peak(facts, "cpu")
    if memory is not None and memory >= MEMORY_HIGH:
        return ServiceStatus("Low on memory", "warn", f"reached {memory:.0f}%")
    if cpu is not None and cpu >= CPU_HIGH:
        return ServiceStatus("Short of CPU", "warn", f"averaged {cpu:.0f}% in an hour")
    return None


def service_status(facts: ServiceFacts, found: list[Finding]) -> ServiceStatus:
    """
    What a service's line says about it, the worst first.
    """
    status = _running_status(facts) or _usage_status(facts)
    if status is not None:
        return status
    if not facts.service.desired:
        return ServiceStatus("Scaled to zero", "idle", "nothing runs")
    warnings = sum(level == "warn" for level, _ in found)
    if warnings:
        return ServiceStatus("Worth fixing", "warn", _plural(warnings, "thing"))
    return ServiceStatus("Healthy", "ok", "")


def problem_rank(status: ServiceStatus, facts: ServiceFacts) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a service: its tone, then the tasks missing, those that failed, and its
    size.
    """
    service = facts.service
    failures = sum(group.count for group in failing_stops(facts.stopped))
    return (_TONE_RANKS.get(status.tone, 0), int(service.desired > 0 and not service.running),
            max(service.desired - service.running, 0), failures, service.desired)


def lone_task_rank(task: EcsTask) -> tuple[int, float]:
    """
    Tasks run on their own: the ones that failed first, then the newest.
    """
    moment = task.stopped or task.started or task.created
    failed = task.is_stopped and explain_stop(task).is_failure
    return int(failed), moment.timestamp() if moment else 0.0
