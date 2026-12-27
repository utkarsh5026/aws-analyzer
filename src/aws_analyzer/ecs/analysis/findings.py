"""
What to fix about a service, pure: ("warn" | "info", message) pairs, warnings first, each problem said once. A failing
stop explains why fewer tasks run than wanted, so when there is one the shortfall isn't a finding of its own.
"""

from __future__ import annotations

import shlex

from ..._kit.days import last_days
from ..._kit.fmt import _plural, human_money
from ..helpers import image_tag, looks_secret, memory_words
from ..models import FARGATE_SPOT, ContainerDef, Deployment, ServiceFacts
from .cost import peak, smaller_size
from .events import is_short_of_room
from .stops import OUT_OF_MEMORY, StopGroup, failing_stops

Finding = tuple[str, str]
MEMORY_HIGH, CPU_HIGH = 90.0, 85.0
_WORTH_SAVING = 5.0
_SHOWN_NAMES = 3
FAILED_ROLLOUT = "FAILED"


def update_command(facts: ServiceFacts, options: str) -> str:
    """
    The AWS CLI command that changes the service, with `options` after its name.
    """
    service = facts.service
    return (f"aws ecs update-service --cluster {shlex.quote(service.cluster)} --service {shlex.quote(service.name)} "
            f"{options}")


def _sentence(text: str) -> str:
    text = text.strip()
    return text if text.endswith(".") else f"{text}."


def _names(names: list[str]) -> str:
    more = len(names) - _SHOWN_NAMES
    shown = ", ".join(names[:_SHOWN_NAMES])
    return f"{shown} and {more} more" if more > 0 else shown


def _stop_finding(facts: ServiceFacts, group: StopGroup) -> Finding:
    stop = group.stop
    lead = f"{_plural(group.count, 'task')} {stop.title[0].lower()}{stop.title[1:]} in the last hour"
    size = memory_words(facts.definition.memory) if facts.definition else ""
    allowed = f" The task has {size}." if stop.kind == OUT_OF_MEMORY and size else ""
    return "warn", f"{lead}: {_sentence(stop.means)}{allowed} {_sentence(stop.fix)}"


def _stop_findings(facts: ServiceFacts) -> list[Finding]:
    return [_stop_finding(facts, group) for group in failing_stops(facts.stopped)]


def _shortfall_findings(facts: ServiceFacts) -> list[Finding]:
    service = facts.service
    no_room = is_short_of_room(service.events)
    if no_room is not None:
        advice = ("Fargate has none left in that zone for now: give the service subnets in more zones"
                  if service.is_fargate else
                  "Add an instance to the cluster, or ask for less CPU and memory in the task definition")
        said = no_room.says.partition(" because ")[2] or no_room.says
        return [("warn", f"ECS can't find room for a task: {_sentence(said)} {advice}.")]
    is_starting = service.pending or (service.primary and service.primary.rollout == "IN_PROGRESS")
    if service.running >= service.desired or is_starting or failing_stops(facts.stopped):
        return []
    return [("warn", f"{service.running} of {_plural(service.desired, 'task')} running: ECS starts the rest by itself, "
                     "so if this lasts, its Events say what stops them.")]


def failed_deployment(facts: ServiceFacts) -> Deployment | None:
    """
    The deployment ECS gave up on, None when there is none.
    """
    return next((each for each in facts.service.deployments if each.rollout == FAILED_ROLLOUT), None)


def _deployment_findings(facts: ServiceFacts) -> list[Finding]:
    service, failed = facts.service, failed_deployment(facts)
    if failed is not None:
        said = _sentence(failed.reason) if failed.reason else "ECS gave no reason."
        return [("warn", f"The last deployment failed: {said} Fix what stops its tasks, then deploy again "
                         f"({update_command(facts, '--force-new-deployment')}).")]
    if service.controller != "ECS" or service.has_circuit_breaker or service.is_daemon:
        return []
    options = "--deployment-configuration 'deploymentCircuitBreaker={enable=true,rollback=true}'"
    return [("info", "A bad deployment isn't rolled back: without the circuit breaker, ECS keeps starting tasks that "
                     f"fail for hours. Turn it on ({update_command(facts, options)}).")]


def _usage_findings(facts: ServiceFacts) -> list[Finding]:
    found: list[Finding] = []
    memory, busiest = peak(facts, "memory_most"), peak(facts, "cpu")
    ran_out = any(group.stop.kind == OUT_OF_MEMORY for group in failing_stops(facts.stopped))
    if memory is not None and memory >= MEMORY_HIGH and not ran_out:
        window = last_days(facts.days, facts.until)
        found.append(("warn", f"Memory reached {memory:.0f}% of what a task has in {window}: past 100% the "
                              "container is killed. Give the task more memory, or find what it holds on to."))
    if busiest is not None and busiest >= CPU_HIGH:
        found.append(("warn", f"CPU averaged {busiest:.0f}% in its busiest hour: requests wait when tasks have no CPU "
                              f"left. Run more tasks ({_one_more(facts)}), or give each more CPU."))
    return found


def _one_more(facts: ServiceFacts) -> str:
    return update_command(facts, f"--desired-count {facts.service.desired + 1}")


def _saving_findings(facts: ServiceFacts, prices: dict[str, float]) -> list[Finding]:
    smaller = smaller_size(facts, prices)
    if smaller is None or smaller.saves < _WORTH_SAVING or failing_stops(facts.stopped):
        return []
    on_spot = " at the on-demand price" if facts.service.launch == FARGATE_SPOT else ""
    window, now = last_days(facts.days, facts.until), facts.definition.size
    return [("info", f"A smaller task would do: {smaller.words} still leaves 40% to spare over the busiest hour of "
                     f"{window}, and saves about {human_money(smaller.saves)}/month{on_spot}. Set it in the task "
                     f"definition, now {now}.")]


def _secret_findings(containers: list[ContainerDef]) -> list[Finding]:
    names = sorted({name for container in containers for name in container.env_names if looks_secret(name)})
    if not names:
        return []
    return [("warn", f"{_names(names)} {'is' if len(names) == 1 else 'are'} set in plain text: anyone who can read the "
                     "task definition can read the value. Keep it in Secrets Manager and name it under the "
                     "container's secrets.")]


def _container_findings(facts: ServiceFacts) -> list[Finding]:
    containers = facts.definition.containers if facts.definition else []
    found = _secret_findings(containers)
    silent = [container.name for container in containers if container.essential and not container.log_driver]
    if silent:
        found.append(("warn", f"{_names(silent)} keeps no logs: when it fails, nothing says why. Add an awslogs log "
                              "configuration to its container definition."))
    latest = [container.name for container in containers if image_tag(container.image) == "latest"]
    if latest:
        found.append(("info", f"{_names(latest)} runs whatever 'latest' points at: a new task can run other code than "
                              "the ones beside it, and there's no version to go back to. Use a tag per build."))
    return found


def _resilience_findings(facts: ServiceFacts) -> list[Finding]:
    service = facts.service
    if not service.desired and not service.is_daemon:
        return [("info", "It's scaled to zero: nothing runs, and nothing is billed. Start it with "
                         f"{update_command(facts, '--desired-count 1')}.")]
    found: list[Finding] = []
    if service.desired == 1 and service.target_groups and not service.is_daemon:
        found.append(("info", "Only one task answers its load balancer: while it's replaced after a crash, nobody "
                              f"does. Run two ({update_command(facts, '--desired-count 2')})."))
    containers = facts.definition.containers if facts.definition else []
    if containers and not service.target_groups and not any(each.has_health_check for each in containers):
        found.append(("info", "Nothing checks that it works: with no load balancer and no container health check, a "
                              "task that hangs keeps running. Add a healthCheck to its container definition."))
    return found


def service_findings(facts: ServiceFacts, prices: dict[str, float]) -> list[Finding]:
    """
    What to fix about a service, warnings first.
    """
    found = [*_stop_findings(facts), *_shortfall_findings(facts), *_deployment_findings(facts),
             *_usage_findings(facts), *_container_findings(facts), *_resilience_findings(facts),
             *_saving_findings(facts, prices)]
    return sorted(found, key=lambda pair: pair[0] != "warn")
