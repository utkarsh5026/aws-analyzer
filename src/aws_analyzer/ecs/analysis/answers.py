"""
Answers to what someone asks next once a service's page says its tasks don't stay up, pure: why (how the last ones
stopped, or why none could start) and whether that's serious (who still answers). Only while something is wrong: a
healthy service, or one that's just rolling out, is asked nothing.
"""

from __future__ import annotations

from ..._kit.answers import SERIOUS, WHY, QuickAnswer
from ..._kit.fmt import _plural
from ..helpers import memory_words
from ..models import ServiceFacts
from .events import is_short_of_room
from .findings import _sentence, failed_deployment
from .listing import is_rolling_out
from .stops import OUT_OF_MEMORY, StopGroup, failing_stops


def _is_troubled(facts: ServiceFacts) -> bool:
    is_short = facts.service.running < facts.service.desired and not is_rolling_out(facts)
    return (is_short or bool(failing_stops(facts.stopped)) or failed_deployment(facts) is not None
            or is_short_of_room(facts.service.events) is not None)


def _stopped_answer(facts: ServiceFacts, groups: list[StopGroup]) -> QuickAnswer:
    """
    Why tasks stop, from the most common reason of the last hour, all ECS remembers.
    """
    group, total = groups[0], sum(each.count for each in groups)
    stop = group.stop
    count = f"All {total}" if group.count == total else f"{group.count} of the {total}"
    share = f"{count} tasks that failed in the last hour" if total > 1 else "The one task that failed in the last hour"
    where = f", in the container {stop.container}" if stop.container else ""
    points = [_sentence(stop.means), f"{share} stopped this way{where}."]
    if stop.kind == OUT_OF_MEMORY and facts.definition and facts.definition.memory:
        points.append(f"Each task has {memory_words(facts.definition.memory)}.")
    points.append(_sentence(stop.fix) if stop.fix else "")
    if stop.container:
        points.append("Its log, under Tasks, holds the last thing it wrote before it stopped.")
    return QuickAnswer(WHY, _sentence(stop.title), [p for p in points if p], "bad")


def why_answer(facts: ServiceFacts) -> QuickAnswer | None:
    """
    Why a service's tasks don't stay up: how they stopped, no room for them, or the reason its deployment failed. None
    when nothing is wrong.
    """
    if not _is_troubled(facts):
        return None
    groups = failing_stops(facts.stopped)
    if groups:
        return _stopped_answer(facts, groups)
    no_room = is_short_of_room(facts.service.events)
    if no_room is not None:
        fix = ("Give the service subnets in more zones: Fargate runs out in one at a time." if facts.service.is_fargate
               else "Add an instance to the cluster, or ask for less CPU and memory in the task definition.")
        said = no_room.says.partition(" because ")[2] or no_room.says
        return QuickAnswer(WHY, "There's no room to start its tasks.", [f"ECS says: {_sentence(said)}", fix], "bad")
    failed = failed_deployment(facts)
    if failed is not None:
        said = [f"ECS says: {_sentence(failed.reason)}"] if failed.reason else []
        return QuickAnswer(WHY, "Its last deployment never settled, so ECS gave up on it.",
                           [*said, "ECS forgets a stopped task after about an hour, so how its tasks failed isn't "
                                   "known any more. Deploy again and watch the first one."], "warn")
    return QuickAnswer(WHY, "ECS doesn't say yet.",
                       ["Fewer tasks run than it wants, but none is known to have failed. ECS keeps starting the rest: "
                        "if this lasts, its Events say what stops them."], "warn")


def _still_up(facts: ServiceFacts) -> QuickAnswer:
    """
    What troubled tasks mean while the service has as many as it wants: a version that didn't take, or restarts.
    """
    if failed_deployment(facts) is not None:
        return QuickAnswer(SERIOUS, "Not for its users: the version before is still running.",
                           ["What you deployed isn't live, though. Its tasks never came up, so nobody has seen it."],
                           "warn")
    return QuickAnswer(SERIOUS, "It can be: it's up, but its tasks keep being replaced.",
                       ["ECS starts a new task for each one that stops, so the count looks right. Whatever a task was "
                        "doing when it stopped is cut off."], "warn")


def serious_answer(facts: ServiceFacts) -> QuickAnswer | None:
    """
    Whether a service's trouble is serious, from how many of the tasks it wants are running. None when nothing is wrong.
    """
    service = facts.service
    if not _is_troubled(facts):
        return None
    if service.desired and not service.running:
        caller = ("Its load balancer has nobody to send requests to, so callers get a 503."
                  if service.target_groups else "Whatever it does isn't being done.")
        return QuickAnswer(SERIOUS, "Yes: nothing is running.",
                           [caller, "ECS keeps trying to start its tasks, so it comes back by itself once the cause is "
                                    "fixed."], "bad")
    if service.running < service.desired:
        return QuickAnswer(SERIOUS, f"Partly: {service.running} of {_plural(service.desired, 'task')} still work.",
                           ["Those carry the work of all of them, so it's slower, and one more loss hurts more."], "bad")
    return _still_up(facts)
