"""
How an ECS service is watched: whether as many of its tasks run as it wants, why they stop when they keep stopping, and
how its deployment goes, read from ECS itself between CloudWatch's minutes (DescribeServices and its stopped tasks,
free), with its tasks' CPU and memory a minute at a time from CloudWatch. While its tasks crash, the last line one of
them wrote is read too.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote, urlencode

from botocore.exceptions import ClientError

from ..._kit.errors import _error_code, _Hint
from ..._kit.fmt import _plural
from ..._kit.text import _clip
from ...ecs import (
    CPU_HIGH, MEMORY_HIGH, Deployment, EcsService, EcsTask, ServiceFacts, StopGroup, failed_deployment, failing_stops,
    is_rolling_out, is_short_of_room,
)
from .kinds import NotFound, WatchKind
from .model import BAD, OK, QUIET, WARN, Began, Chart, Found, Link, Metric, Reading, Seen
from .waits import Begun, Checked, WaitKind

STARTING_FOR = timedelta(minutes=5)
FAILING_WITHIN = timedelta(minutes=15)
REMEMBERED = timedelta(minutes=50)
FEWEST_FAILED = 2
FEWEST_KNOWN = 3
USE_MINUTES = 5
CAUSE_CHARS = 160
DELETING = "DRAINING"
FAILED = "FAILED"
COMPLETED = "COMPLETED"
ROLLING_BACK = "rolling back"
SAID_BY_ITS_LINES = ("exit", "crash", "killed")


def service_page(name: str, **options: str) -> str:
    """
    The address of a service's page ('prod/checkout-api'), on a tab with tab=.
    """
    query = f"?{urlencode(options)}" if options else ""
    return f"#/ecs/@service/{quote(name, safe='')}{query}"


def _read_service(core: Any, name: str) -> ServiceFacts:
    try:
        return core.service_now(name)
    except _Hint as exc:
        raise NotFound(str(exc)) from exc
    except ClientError as exc:
        if _error_code(exc) == "ClusterNotFoundException":
            raise NotFound(f"There's no cluster {name.rpartition('/')[0]} in {core.region}.") from exc
        raise


def _find(core: Any, name: str) -> Found:
    facts = _read_service(core, name)
    return Found(facts.service.ref, core.region or "", facts)


def _metrics(found: Found) -> list[Metric]:
    service: EcsService = found.thing.service
    whose = {"ClusterName": service.cluster, "ServiceName": service.name}
    return [Metric("memory", "AWS/ECS", "MemoryUtilization", whose, "Maximum", label="Memory, highest task", unit="%"),
            Metric("cpu", "AWS/ECS", "CPUUtilization", whose, "Average", label="CPU, average", unit="%")]


def _facts(seen: Seen) -> ServiceFacts:
    """
    The service as the last look saw it.
    """
    return seen.looks[-1][1] if seen.looks else seen.found.thing


def _is_short(service: EcsService) -> bool:
    return service.running < service.desired


@dataclass(frozen=True)
class Shortage:
    """
    How long a service has run fewer tasks than it wants: since when, and how it was in the look before that (None
    when it was short in every look there is).
    """

    since: datetime
    before: EcsService | None


def _shortage(seen: Seen) -> Shortage:
    since = seen.now
    for moment, facts in reversed(seen.looks):
        if not _is_short(facts.service):
            return Shortage(since, facts.service)
        since = moment
    return Shortage(since, None)


def _failed_tasks(facts: ServiceFacts) -> list[EcsTask]:
    """
    The tasks ECS remembers that failed, newest first; those from before the deployment it runs now don't count once
    that has finished.
    """
    primary = facts.service.primary
    is_settled = primary is not None and primary.rollout == COMPLETED and primary.created is not None
    failed = [task for group in failing_stops(facts.stopped) for task in group.tasks if task.stopped is not None
              and (not is_settled or task.stopped >= primary.created)]
    return sorted(failed, key=lambda task: task.stopped, reverse=True)


def _recent_failures(seen: Seen, facts: ServiceFacts) -> list[StopGroup]:
    """
    The tasks that failed in the last FAILING_WITHIN, by why: what decides whether it's failing now.
    """
    return failing_stops([task for task in _failed_tasks(facts) if seen.now - task.stopped <= FAILING_WITHIN])


def _spell(seen: Seen, facts: ServiceFacts) -> list[StopGroup]:
    """
    Every task that failed in the trouble there is now, by why: back from now until none failed for FAILING_WITHIN.
    """
    spell, later = [], seen.now
    for task in _failed_tasks(facts):
        if later - task.stopped > FAILING_WITHIN:
            break
        spell.append(task)
        later = task.stopped
    return failing_stops(spell)


def _failed_count(groups: list[StopGroup]) -> int:
    return sum(group.count for group in groups)


def _lowered(text: str) -> str:
    return f"{text[:1].lower()}{text[1:]}"


def why_words(facts: ServiceFacts, groups: list[StopGroup], last_line: str = "") -> str:
    """
    Why tasks don't stay up, in a line: '6 tasks ran out of memory', the last line one wrote after
    it, or why there's no room; '' when nothing says.
    """
    if groups:
        lead, more = groups[0], len(groups) - 1
        others = f" and {_plural(more, 'other cause')}" if more else ""
        says = f"{_plural(lead.count, 'task')} {_lowered(lead.stop.title)}{others}"
        return _clip(f"{says}: {last_line}", CAUSE_CHARS) if last_line else says
    no_room = is_short_of_room(facts.service.events)
    if no_room is None:
        return ""
    said = no_room.says.partition(" because ")[2] or no_room.says
    return _clip(f"No room for a task: {said}", CAUSE_CHARS)


def _links(name: str, groups: list[StopGroup]) -> list[Link]:
    events = Link("See its events", service_page(name, tab="events"))
    if not groups:
        return [events]
    return [Link("See why", service_page(name, tab="tasks", task=groups[0].tasks[0].id)), events]


def _failures_began(seen: Seen, groups: list[StopGroup]) -> Began | None:
    """
    When the first of the tasks known to have failed stopped; ECS remembers them for about an hour, so one from that
    long ago wasn't the first for sure.
    """
    stopped = [task.stopped for group in groups for task in group.tasks if task.stopped is not None]
    if not stopped:
        return None
    first = min(stopped)
    return Began(first, is_older=seen.now - first >= REMEMBERED)


def _shortage_began(seen: Seen, shortage: Shortage, groups: list[StopGroup]) -> Began | None:
    """
    When it ran short: as the looks saw it, else since its tasks began to fail. None when it was short already when
    Watch first looked and nothing says since when.
    """
    if shortage.before is not None:
        return Began(shortage.since)
    return _failures_began(seen, groups)


def _is_starting(seen: Seen, service: EcsService, shortage: Shortage, *, is_rolling: bool) -> bool:
    """
    Whether missing tasks are only on their way: it was just scaled up, or a new version is taking over. One that was
    up and lost every task at once isn't, and neither is one that takes longer than STARTING_FOR, unless the
    deployment is replacing its tasks a few at a time.
    """
    if is_rolling and service.running:
        return True
    if seen.now - shortage.since >= STARTING_FOR:
        return False
    if shortage.before is None:
        return bool(service.pending) or is_rolling
    return bool(service.running) or not shortage.before.desired or is_rolling


def _unexplained(facts: ServiceFacts) -> str:
    """
    What to say when nothing read tells why tasks are missing.
    """
    refused = facts.errors.get("stopped")
    return f"The tasks that stopped couldn't be read ({refused})" if refused else "ECS hasn't said why. Its events may"


def _judge_short(seen: Seen, facts: ServiceFacts, name: str, chart: Chart) -> Reading:
    """
    Fewer tasks than wanted: failing when they keep stopping, there's no room for them or they take too long, a
    warning while they start.
    """
    service, shortage = facts.service, _shortage(seen)
    recent = _recent_failures(seen, facts)
    enough = FEWEST_FAILED if service.running else 1
    has_cause = _failed_count(recent) >= enough or is_short_of_room(service.events) is not None
    says = f"{service.running} of {_plural(service.desired, 'task')} running"
    if not has_cause and _is_starting(seen, service, shortage, is_rolling=is_rolling_out(facts)):
        failed = why_words(facts, recent)
        more = f"{failed}, and is being replaced" if failed else _rollout_words(service) or "The rest are starting"
        return Reading(WARN, says, more, chart, _links(name, recent))
    groups = _spell(seen, facts) or failing_stops(facts.stopped)
    lead = f"Down: {says}" if not service.running else f"Short of tasks: {says}"
    more = why_words(facts, groups, seen.cause or "") or _unexplained(facts)
    return Reading(BAD, lead, more, chart, _links(name, groups), _shortage_began(seen, shortage, groups))


def _judge_failing(seen: Seen, facts: ServiceFacts, name: str, chart: Chart) -> Reading | None:
    """
    As many tasks as wanted, but a deployment that failed, or tasks that keep failing and being replaced; a warning
    for a single one.
    """
    recent, failed = _recent_failures(seen, facts), failed_deployment(facts)
    if failed is not None:
        groups = _spell(seen, facts) or failing_stops(facts.stopped)
        more = why_words(facts, groups, seen.cause or "") or failed.reason or "ECS gave no reason"
        began = Began(failed.updated) if failed.updated else None
        return Reading(BAD, f"Deployment of {failed.definition_label} failed", more, chart, _links(name, groups), began)
    if not recent:
        return None
    if _failed_count(recent) < FEWEST_FAILED:
        return Reading(WARN, "A task failed", f"{why_words(facts, recent)}, and was replaced", chart,
                       _links(name, recent))
    minutes = round(FAILING_WITHIN.total_seconds() / 60)
    spell = _spell(seen, facts)
    return Reading(BAD, f"Tasks keep failing: {_failed_count(recent)} in {minutes} minutes",
                   why_words(facts, spell, seen.cause or ""), chart, _links(name, spell), _failures_began(seen, spell))


def _use(seen: Seen, key: str) -> float | None:
    """
    The average share used over the last USE_MINUTES minutes, None when too few of them say.
    """
    known = [value for value in seen.series.get(key, [])[-USE_MINUTES:] if value is not None]
    return sum(known) / len(known) if len(known) >= FEWEST_KNOWN else None


def _judge_use(seen: Seen, name: str, chart: Chart) -> Reading | None:
    """
    A warning when its tasks are about to run out of memory, or have no CPU left.
    """
    memory, cpu = _use(seen, "memory"), _use(seen, "cpu")
    links = [Link("See what it uses", service_page(name))]
    if memory is not None and memory >= MEMORY_HIGH:
        return Reading(WARN, "Low on memory", f"A task uses {memory:.0f}% of its memory: at 100% it's killed", chart,
                       links)
    if cpu is not None and cpu >= CPU_HIGH:
        line = Chart("line", seen.series.get("cpu", []), "percent of its tasks' CPU")
        return Reading(WARN, "Short of CPU", f"Its tasks use {cpu:.0f}% of their CPU, so requests wait", line, links)
    return None


def _rollout_words(service: EcsService) -> str:
    """
    '1 of 4 tasks on checkout-api:42, 3 failed' while a deployment is under way, '' otherwise.
    """
    primary = service.primary
    if primary is None or primary.rollout != "IN_PROGRESS":
        return ""
    failed = f", {primary.failed} failed" if primary.failed else ""
    return f"{primary.running} of {_plural(primary.desired, 'task')} on {primary.definition_label}{failed}"


def _use_words(seen: Seen) -> str:
    shares = [f"{what} {share:.0f}%" for what, share in (("memory", _use(seen, "memory")), ("CPU", _use(seen, "cpu")))
              if share is not None]
    return f", {', '.join(shares)}" if shares else ""


def judge(seen: Seen, name: str) -> Reading:
    """
    What a service's tasks mean: down, short of tasks, a deployment that failed, tasks that keep failing, low on
    memory or CPU, deploying, fine, or scaled to zero.
    """
    facts = _facts(seen)
    service = facts.service
    chart = Chart("line", seen.series.get("memory", []), "percent of a task's memory")
    if service.status == DELETING:
        return Reading(QUIET, "Being deleted", f"{_plural(service.running, 'task')} still running", chart)
    if not service.desired:
        return Reading(QUIET, "Scaled to zero", "It's set to run no tasks", chart)
    if _is_short(service):
        return _judge_short(seen, facts, name, chart)
    trouble = _judge_failing(seen, facts, name, chart) or _judge_use(seen, name, chart)
    if trouble is not None:
        return trouble
    if is_rolling_out(facts):
        return Reading(OK, "Deploying", _rollout_words(service), chart)
    running = f"{service.running} of {_plural(service.desired, 'task')} running"
    return Reading(OK, "Fine", f"{running}{_use_words(seen)}", chart)


def _worth_reading(groups: list[StopGroup]) -> EcsTask | None:
    """
    The newest task whose own last lines say why it stopped: one that crashed, not one ECS says it all about.
    """
    is_said_there = bool(groups) and groups[0].stop.kind in SAID_BY_ITS_LINES
    return groups[0].tasks[0] if is_said_there else None


def _dig(core: Any, seen: Seen) -> str:
    """
    The last line a crashed task wrote, '' when it wrote none or its lines wouldn't say more.
    """
    facts = _facts(seen)
    groups = _spell(seen, facts) or failing_stops(facts.stopped)
    task = _worth_reading(groups)
    if task is None:
        return ""
    try:
        log = core.task_log(facts.service.cluster, task.id, groups[0].stop.container)
    except _Hint:
        return ""
    written = [" ".join(text.split()) for _, text in log.lines if text.strip()]
    return written[-1] if written else ""


def _log_groups(found: Found) -> list[str]:
    """
    The log groups its containers write to, in its own region.
    """
    definition = found.thing.definition
    if definition is None:
        return []
    return list(dict.fromkeys(each.log_group for each in definition.containers
                              if each.log_group and each.log_region in ("", found.region)))


def _changed(found: Found) -> datetime | None:
    primary = found.thing.service.primary
    return primary.created if primary else None


def _begin_deployed(core: Any, found: Found, _about: str) -> Begun:
    facts = _read_service(core, found.name)
    primary = facts.service.primary
    if primary is None or not is_rolling_out(facts):
        raise ValueError(f"{found.name} isn't being deployed now.")
    return Begun({"deployment": primary.id})


def _is_rollback(primary: Deployment) -> bool:
    return ROLLING_BACK in primary.reason.lower()


def _deployment_ended(service: EcsService, primary: Deployment, waited: str) -> tuple[str, bool]:
    """
    How the deployment waited for ended, and whether badly; '' while it's under way.
    """
    own = next((each for each in service.deployments if each.id == waited), None)
    if own is not None and own.rollout == FAILED:
        return f"The deployment of {own.definition_label} failed", True
    if own is None and _is_rollback(primary):
        return f"The deployment failed, and it went back to {primary.definition_label}", True
    if primary.rollout == COMPLETED:
        return f"{primary.definition_label} is running: {_plural(primary.running, 'task')}", False
    return "", False


def check_deployed(_core: Any, seen: Seen, state: dict[str, Any]) -> Checked:
    """
    Whether the deployment under way has finished, and how. A newer one started meanwhile is waited for in its place.
    """
    service = _facts(seen).service
    primary = service.primary
    if not seen.looks or primary is None:
        return Checked(state)
    says, is_bad = _deployment_ended(service, primary, state["deployment"])
    if says:
        return Checked(state, says, is_done=True, is_bad=is_bad)
    followed = state if _is_rollback(primary) else {"deployment": primary.id}
    return Checked(followed, _rollout_words(service))


def _begin_running(core: Any, found: Found, _about: str) -> Begun:
    service = _read_service(core, found.name).service
    if not service.desired:
        raise ValueError(f"{found.name} is scaled to zero: it's set to run no tasks.")
    if not _is_short(service):
        raise ValueError(f"{found.name} runs all {_plural(service.desired, 'task')} already.")
    return Begun()


def check_running(_core: Any, seen: Seen, state: dict[str, Any]) -> Checked:
    """
    Whether every task it wants is running.
    """
    if not seen.looks:
        return Checked(state)
    service = _facts(seen).service
    if not service.desired:
        return Checked(state, "It was scaled to zero", is_done=True)
    says = f"{service.running} of {_plural(service.desired, 'task')} running"
    return Checked(state, says, is_done=not _is_short(service))


def make_kind() -> WatchKind:
    """
    ECS services, as Watch reads them.
    """
    return WatchKind(key="ecs service", service="ecs", title="ECS service", find=_find, metrics=_metrics,
                     page=service_page, pages=("ecs/@service",), judge=judge,
                     look=lambda core, found: _read_service(core, found.name), dig=_dig, logs=_log_groups,
                     changed=_changed,
                     waits=(WaitKind("deployed", "its deployment has finished", _begin_deployed, check_deployed),
                            WaitKind("running", "all its tasks are running", _begin_running, check_running)))
