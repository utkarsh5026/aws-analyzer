"""
A service's answer in one place, pure: is it up, and if not why (the verdict, worst first), the few numbers that matter,
what to fix, the checks it passed and what it costs, worked out once from a ServiceFacts by `service_overview`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _plural
from ..helpers import image_tag, looks_secret
from ..models import ServiceFacts
from .cost import CostPart, monthly_cost, peak, service_cost
from .findings import CPU_HIGH, MEMORY_HIGH, Finding, failed_deployment, service_findings
from .listing import ServiceStatus, is_rolling_out, service_status, shortfall_reason
from .stops import StopGroup, failing_stops, stop_groups


@dataclass
class Verdict:
    """
    The service's answer in one sentence, the facts behind it, and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


@dataclass
class ServiceNumbers:
    """
    The strip of numbers: tasks running and wanted, tasks that failed in the last hour, the highest share of a task's
    CPU and memory used in the window (None with no numbers), and the cost a month (None when there's no price).
    """

    running: int
    desired: int
    failed: int
    cpu_peak: float | None
    memory_peak: float | None
    monthly: float | None


@dataclass
class ServiceOverview:
    """
    Everything worked out about one service.
    """

    facts: ServiceFacts
    findings: list[Finding]
    status: ServiceStatus
    verdict: Verdict
    numbers: ServiceNumbers
    stops: list[StopGroup]
    cost: list[CostPart]
    passing: list[str] = field(default_factory=list)


def _reason(facts: ServiceFacts, otherwise: str) -> str:
    failing = failing_stops(facts.stopped)
    if not failing:
        return otherwise
    group = failing[0]
    return f"{_plural(group.count, 'task')} stopped that way in the last hour. {group.stop.means}."


def _missing_verdict(facts: ServiceFacts) -> Verdict | None:
    service, why = facts.service, shortfall_reason(facts)
    because = f": its tasks {why}" if failing_stops(facts.stopped) else f": ECS finds {why}" if why else ""
    if service.desired and not service.running:
        if is_rolling_out(facts) and not why:
            return Verdict("It's starting, and no task is up yet", "ECS is still starting its first tasks.", "warn")
        return Verdict(f"It's down{because}", _reason(facts, "None of the tasks it should run is running. The Events "
                                                             "tab has ECS's own words."), "bad")
    if service.running < service.desired and (why or not is_rolling_out(facts)):
        return Verdict(f"Only {service.running} of {_plural(service.desired, 'task')} running{because}",
                       _reason(facts, "ECS keeps trying to start the rest. The Events tab has its own words."), "bad")
    return None


def _all_up(tasks: int) -> str:
    return "Its one task is up" if tasks == 1 else f"All {tasks} tasks are up"


def _trouble_verdict(facts: ServiceFacts) -> Verdict | None:
    service, failing, why = facts.service, failing_stops(facts.stopped), shortfall_reason(facts)
    if failed_deployment(facts) is not None:
        because = f": its tasks {why}" if why else ""
        return Verdict(f"It's up, but its last deployment failed{because}",
                       "The tasks running are still the version before.", "bad")
    if failing:
        count = sum(group.count for group in failing)
        return Verdict(f"{_all_up(service.desired)}, but {count} failed in the last hour", _reason(facts, ""), "bad")
    if is_rolling_out(facts):
        primary = service.primary
        return Verdict("A new version is rolling out", f"{primary.running} of {_plural(primary.desired, 'new task')} "
                                                       "up so far.", "warn")
    return None


def service_verdict(facts: ServiceFacts, found: list[Finding]) -> Verdict:
    """
    One sentence on whether the service is up, worst first: down, fewer tasks than wanted, tasks that keep failing, a
    failed deployment, one under way, then things worth fixing, else that it's healthy.
    """
    service = facts.service
    if not service.desired and not service.running:
        return Verdict("It's scaled to zero", "Nothing runs, and nothing is billed, until its desired count goes up.", "")
    verdict = _missing_verdict(facts) or _trouble_verdict(facts)
    if verdict is not None:
        return verdict
    up = _all_up(service.running)
    warnings = sum(level == "warn" for level, _ in found)
    if warnings:
        return Verdict(f"{up}, with {_plural(warnings, 'thing')} worth fixing",
                       "It runs as many tasks as it should. The fixes below are about keeping it that way.", "warn")
    unread = "" if "stopped" not in facts.errors else " Tasks that stopped couldn't be read, so failures may be missing."
    settled = "None failed in the last hour, and none is short of CPU or memory."
    return Verdict(f"{up} and nothing is failing", unread.strip() or settled, "ok")


def _definition_checks(facts: ServiceFacts) -> list[str]:
    containers = facts.definition.containers if facts.definition else []
    if not containers:
        return []
    passed = []
    if all(each.log_driver for each in containers if each.essential):
        passed.append("Its containers keep logs")
    if not any(looks_secret(name) for each in containers for name in each.env_names):
        passed.append("No environment variable is named like a secret")
    if all(image_tag(each.image) != "latest" for each in containers):
        passed.append("Every image has a version of its own")
    return passed


def passing_checks(facts: ServiceFacts) -> list[str]:
    """
    The checks the service passed, leaving out any that couldn't be read.
    """
    service, passed = facts.service, []
    if service.desired and service.running >= service.desired:
        passed.append("As many tasks run as it should have")
    if "stopped" not in facts.errors and not failing_stops(facts.stopped):
        passed.append("No task failed in the last hour")
    memory, cpu = peak(facts, "memory_most"), peak(facts, "cpu")
    if memory is not None and cpu is not None and memory < MEMORY_HIGH and cpu < CPU_HIGH:
        passed.append("CPU and memory have room to spare")
    if service.has_circuit_breaker and service.rolls_back:
        passed.append("A bad deployment is rolled back by itself")
    return [*passed, *_definition_checks(facts)]


def service_overview(facts: ServiceFacts, prices: dict[str, float]) -> ServiceOverview:
    """
    Everything the page draws about a service, worked out once (see ServiceOverview).
    """
    found = service_findings(facts, prices)
    service = facts.service
    failed = sum(group.count for group in failing_stops(facts.stopped))
    numbers = ServiceNumbers(service.running, service.desired, failed, peak(facts, "cpu_most"),
                             peak(facts, "memory_most"), monthly_cost(facts, prices))
    return ServiceOverview(facts=facts, findings=found, status=service_status(facts, found),
                           verdict=service_verdict(facts, found), numbers=numbers, stops=stop_groups(facts.stopped),
                           cost=service_cost(facts, prices), passing=passing_checks(facts))
