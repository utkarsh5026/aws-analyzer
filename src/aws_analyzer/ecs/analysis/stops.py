"""
Why a task stopped, from what ECS says about it: a stop code, a reason in its own words, and each container's exit
code. `explain_stop` turns that into a Stop, in plain words with what to do; `stop_groups` puts the tasks that stopped
for the same reason together, the ones that failed first.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

from ..models import EcsTask, TaskContainer

FAILED = "bad"
ROUTINE = ""
OUT_OF_MEMORY = "memory"
SEGFAULT, KILLED, TERMINATED = 139, 137, 143
_NETWORK_WORDS = ("timeout", "timed out", "deadline exceeded", "connection refused", "connection issue", "i/o")
_ROUTINE_REASONS = ("Scaling activity initiated by",)


@dataclass
class Stop:
    """
    Why one task stopped: the kind, a few words for it, what that means, what to do about it, and whether it's a
    failure (`tone` 'bad') or routine ('').
    """

    kind: str
    title: str
    means: str
    fix: str = ""
    tone: str = FAILED
    container: str = ""

    @property
    def is_failure(self) -> bool:
        return self.tone == FAILED


@dataclass
class StopGroup:
    """
    The tasks that stopped for one reason, newest first.
    """

    stop: Stop
    tasks: list[EcsTask] = field(default_factory=list)

    @property
    def count(self) -> int:
        return len(self.tasks)

    @property
    def newest(self) -> datetime | None:
        return self.tasks[0].stopped if self.tasks else None


def _is_network(text: str) -> bool:
    return any(word in text.lower() for word in _NETWORK_WORDS)


def _never_got_there(what: str) -> str:
    return (f"The task couldn't reach {what} from its subnet. Give the subnet a way out (a NAT gateway, or VPC "
            "endpoints for ECR, S3, CloudWatch Logs and Secrets Manager), or a public IP in a public subnet; the VPC's "
            "page shows which subnets get out")


def _pull_failed(reason: str) -> Stop:
    title = "Couldn't pull the image"
    means = "The task never started, because its container image couldn't be downloaded"
    if _is_network(reason):
        return Stop("image", title, means, _never_got_there("the image's registry"))
    if re.search(r"not found|does not exist|manifest unknown", reason, re.IGNORECASE):
        fix = "The registry has no image by that name and tag. Push it, or point the task definition at one that's there"
        return Stop("image", title, means, fix)
    fix = ("Check that the image name is right and that the task's execution role may pull it "
           "(AmazonECSTaskExecutionRolePolicy)")
    return Stop("image", title, means, fix)


def _setup_failed(reason: str) -> Stop:
    lowered = reason.lower()
    if "logger" in lowered or "log group" in lowered or "log stream" in lowered:
        fix = ("Create the log group its containers write to, or let the execution role create it "
               "(logs:CreateLogGroup with awslogs-create-group set to true)")
        return Stop("logs", "Couldn't set up its logs", "The task never started, because its log group isn't there or "
                                                        "couldn't be reached", fix)
    if "secret" in lowered or "ssm" in lowered or "registry auth" in lowered:
        title, means = "Couldn't read its secrets", ("The task never started, because the secrets or registry login "
                                                     "it needs couldn't be read")
        if _is_network(reason):
            return Stop("secrets", title, means, _never_got_there("Secrets Manager or ECR"))
        return Stop("secrets", title, means, "Check that the secret is still there, and that the execution role may read "
                                             "it (secretsmanager:GetSecretValue or ssm:GetParameters)")
    return Stop("setup", "Couldn't get ready to start", "ECS couldn't set the task up, so it never started",
                "What ECS says about it, on the task below, names the part that failed")


def _health_failed(reason: str) -> Stop:
    if "elb" in reason.lower() or "target-group" in reason:
        fix = ("Check the path and port the load balancer asks, and that the app answers there in time. An app that's slow "
               "to start needs a longer health check grace period on the service")
        return Stop("health", "Failed the load balancer's health check", "The app didn't answer its load balancer, so ECS "
                                                                         "replaced the task", fix)
    return Stop("health", "Failed its container health check", "The container's own health check kept failing, so ECS "
                                                               "replaced the task",
                "Run the health check's command inside the container, and give a slow app a longer startPeriod")


def _culprit(task: EcsTask) -> TaskContainer | None:
    """
    The container that ended the task: the one out of memory, else one that exited with an error, else the first that
    exited.
    """
    exited = [c for c in task.containers if c.exit_code is not None or c.reason]
    out_of_memory = [c for c in exited if "OutOfMemory" in c.reason]
    failing = [c for c in exited if c.exit_code and c.exit_code != TERMINATED]
    return next(iter(out_of_memory or failing or exited), None)


def _out_of_memory(name: str) -> Stop:
    return Stop(OUT_OF_MEMORY, "Ran out of memory",
                f"{name or 'A container'} used all the memory it's allowed and was killed",
                "Give the task more memory, or find what it holds on to", container=name)


def _exited(task: EcsTask) -> Stop:
    culprit = _culprit(task)
    name = culprit.name if culprit else ""
    who, code = name or "Its main container", culprit.exit_code if culprit else None
    if code == 0:
        if not task.service:
            return Stop("done", "Finished", f"{who} did its work and exited", tone=ROUTINE, container=name)
        return Stop("exit", "Exited by itself", f"{who} ended without an error (exit code 0), but a service's task is "
                                                "meant to keep running, so ECS starts another each time",
                    "Run work that ends as a task of its own or on a schedule, or keep the main process in the "
                    "foreground", container=name)
    if code == KILLED:
        return Stop("killed", "Was killed (exit code 137)", f"{who} was killed from outside: most often it used more "
                                                            "memory than the task has, or didn't stop within 30 seconds "
                                                            "of being asked",
                    "Look at the memory chart: near 100% means it needs more", container=name)
    if code == SEGFAULT:
        return Stop("crash", "Crashed (exit code 139)", f"{who} read memory it shouldn't have (a segmentation fault), "
                                                        "usually in a native library",
                    "Check that the image was built for the task's CPU, ARM or x86", container=name)
    if code is None:
        return Stop("exit", "Its main container stopped", "An essential container ended, which stops the whole task",
                    "The last lines it wrote say why", container=name)
    return Stop("exit", f"Crashed (exit code {code})", f"{who} ended with an error, which stops the whole task",
                "The last lines it wrote, on the task below, say why", container=name)


def _by_reason(reason: str) -> Stop | None:
    if "CannotPull" in reason:
        return _pull_failed(reason)
    if "ResourceInitializationError" in reason:
        return _setup_failed(reason)
    if "health check" in reason.lower():
        return _health_failed(reason)
    if reason.startswith(_ROUTINE_REASONS):
        return Stop("scaled", "Replaced or scaled in", "ECS stopped it for a deployment, or because fewer tasks were "
                                                       "wanted", tone=ROUTINE)
    return None


def explain_stop(task: EcsTask) -> Stop:
    """
    Why a stopped task stopped (see Stop). A container killed for memory counts first, whatever else ECS says; a reason
    this doesn't know is given in ECS's own words.
    """
    out_of_memory = next((c for c in task.containers if "OutOfMemory" in c.reason), None)
    if out_of_memory is not None or "OutOfMemory" in task.stop_reason:
        return _out_of_memory(out_of_memory.name if out_of_memory else "")
    known = _by_reason(" ".join([task.stop_reason, *(c.reason for c in task.containers)]).strip())
    if known is not None:
        return known
    if task.stop_code == "UserInitiated":
        return Stop("user", "Stopped by someone", "A person or another program asked ECS to stop it", tone=ROUTINE)
    if task.stop_code in ("SpotInterruption", "TerminationNotice"):
        return Stop("spot", "Taken back by Spot", "AWS needed the capacity back, which happens to Spot tasks",
                    tone=ROUTINE)
    if task.stop_code == "EssentialContainerExited" or task.stop_reason.startswith("Essential container"):
        return _exited(task)
    said = task.stop_reason or "ECS gave no reason"
    return Stop("other", "Stopped", said, tone=FAILED if task.stop_code == "TaskFailedToStart" else ROUTINE)


def stop_groups(tasks: list[EcsTask]) -> list[StopGroup]:
    """
    Stopped tasks by why they stopped: the failures first, then the largest group.
    """
    groups: dict[tuple[str, str, str], StopGroup] = {}
    newest_first = sorted(tasks, key=lambda task: task.stopped.timestamp() if task.stopped else 0.0, reverse=True)
    for task in newest_first:
        stop = explain_stop(task)
        groups.setdefault((stop.kind, stop.title, stop.container), StopGroup(stop)).tasks.append(task)
    return sorted(groups.values(), key=lambda group: (not group.stop.is_failure, -group.count))


def failing_stops(tasks: list[EcsTask]) -> list[StopGroup]:
    """
    Only the groups that are failures.
    """
    return [group for group in stop_groups(tasks) if group.stop.is_failure]
