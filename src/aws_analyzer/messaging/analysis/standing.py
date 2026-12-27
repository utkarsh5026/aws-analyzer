"""
How each queue, topic and rule stands, in a word or two and a tone, worst first: what the web page's lists put on
each line and what the sentence that opens a thing's own page is about. Worked out from the Overview already read;
nothing here reads AWS.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.days import over_days
from ..helpers import function_of
from ..models import Feeder, FunctionFacts, Overview, Queue, Rule, Topic
from .access import feeders_of, subscriber_allowed, target_allowed
from .policy import blocks_services
from .queues import _growing, _near_expiry

HOLDING, KEEPS_OUT, EXPIRING, OFF, UNREAD, BEHIND = "holding", "keeps_out", "expiring", "off", "unread", "behind"
EMPTY, KEEPS_UP, QUIET, UNKNOWN = "empty", "keeps_up", "quiet", "unknown"
FAILING, REFUSED, NO_ONE, PENDING, DELIVERING = "failing", "refused", "no_one", "pending", "delivering"

TONE_ORDER = ("bad", "warn", "", "ok")


@dataclass(frozen=True)
class Standing:
    """
    How one thing stands: the case it is (`key`), what a list says of it (`label`) and its tone ('bad', 'warn', 'ok',
    or '' when there's nothing to judge).
    """

    key: str
    label: str
    tone: str


def kept_out(overview: Overview, queue: Queue) -> list[Feeder]:
    """
    The topics and rules that send to a queue and can't get in: its policy, or its key, keeps them out.
    """
    is_locked = blocks_services(queue.kms_key)
    return [f for f in feeders_of(queue, overview.topics, overview.rules) if is_locked or f.allowed is False]


def caught_from(overview: Overview, queue: Queue) -> list[str]:
    """
    What a queue catches failures from: the queues that move messages to it, and the topics and rules whose failed
    deliveries go there. Empty for a queue that's nobody's dead-letter queue.
    """
    names = list(queue.sources)
    names += [t.name for t in overview.topics if any(s.dlq_arn == queue.arn for s in t.subscriptions)]
    names += [r.label for r in overview.rules if any(t.dlq_arn == queue.arn for t in r.targets)]
    return list(dict.fromkeys(names))


def _waiting_standing(overview: Overview, queue: Queue) -> Standing | None:
    """
    What's wrong with how a queue's messages are read, if anything is.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    if queue.visible and queue.consumers and not any(c.is_enabled for c in queue.consumers):
        return Standing(OFF, "reader turned off", "warn")
    if _near_expiry(queue, numbers):
        return Standing(EXPIRING, "about to expire", "warn")
    if queue.visible and not queue.consumers and not (numbers and numbers.received):
        return Standing(UNREAD, "no reader", "warn")
    if _growing(queue, numbers, over_days(overview.days, overview.until)):
        return Standing(BEHIND, "falling behind", "warn")
    return None


def queue_standing(overview: Overview, queue: Queue) -> Standing:
    """
    How a queue stands: a dead-letter queue holds failures or is empty; any other keeps its senders out, holds
    messages nobody reads in time, keeps up, or had nothing sent to it.
    """
    if kept_out(overview, queue):
        return Standing(KEEPS_OUT, "keeps senders out", "bad")
    if caught_from(overview, queue):
        return Standing(HOLDING, "holds failures", "bad") if queue.messages else Standing(EMPTY, "empty", "ok")
    waiting = _waiting_standing(overview, queue)
    if waiting:
        return waiting
    numbers = overview.queue_numbers.get(queue.arn)
    if numbers is None:
        return Standing(UNKNOWN, "not known", "")
    return Standing(KEEPS_UP, "keeps up", "ok") if numbers.sent else Standing(QUIET, "quiet", "")


def _can_receive(overview: Overview, arn: str, allowed: bool | None) -> bool:
    """
    Whether a receiver can get what's sent to it, as far as was read: its policy lets the sender in, its key does,
    and, for a function, it's still there.
    """
    queue = overview.queue(arn)
    facts: FunctionFacts | None = overview.functions.get(function_of(arn))
    is_locked = queue is not None and blocks_services(queue.kms_key)
    is_gone = facts is not None and not facts.exists
    return allowed is not False and not is_locked and not is_gone


def refusing(overview: Overview, sender: Topic | Rule) -> list[str]:
    """
    The names of what a topic or rule sends to that can't get it, each once, in its own order.
    """
    queues = {q.arn: q for q in overview.queues}
    functions = overview.functions
    if isinstance(sender, Topic):
        reached = [(s.endpoint, s.target, subscriber_allowed(s, queues=queues, functions=functions))
                   for s in sender.subscriptions]
    else:
        reached = [(t.arn, t.name, target_allowed(sender, t, queues=queues, functions=functions))
                   for t in sender.targets]
    names = [name for arn, name, allowed in reached if not _can_receive(overview, arn, allowed)]
    return list(dict.fromkeys(names))


def topic_standing(overview: Overview, topic: Topic) -> Standing:
    """
    How a topic stands: deliveries fail, or will; what it publishes goes to no one; a subscription waits to be
    confirmed; it delivers; or nothing was published to it.
    """
    numbers = overview.topic_numbers.get(topic.arn)
    if numbers and numbers.failed:
        return Standing(FAILING, "losing messages", "bad")
    if refusing(overview, topic):
        return Standing(REFUSED, "can't deliver", "bad")
    if numbers and numbers.published and not topic.subscriptions:
        return Standing(NO_ONE, "reaches no one", "warn")
    if topic.pending:
        return Standing(PENDING, "not confirmed", "warn")
    if numbers is None:
        return Standing(UNKNOWN, "not known", "")
    return Standing(DELIVERING, "delivers", "ok") if numbers.published else Standing(QUIET, "quiet", "")


def rule_standing(overview: Overview, rule: Rule) -> Standing:
    """
    How a rule stands: turned off, deliveries fail, or will; it has no targets; it delivers; or it matched nothing.
    """
    numbers = overview.rule_numbers.get(rule.arn)
    if numbers and numbers.failed:
        return Standing(FAILING, "losing events", "bad")
    if not rule.is_enabled:
        return Standing(OFF, "turned off", "warn")
    if refusing(overview, rule):
        return Standing(REFUSED, "can't deliver", "bad")
    if not rule.targets:
        return Standing(NO_ONE, "no targets", "warn")
    if numbers is None:
        return Standing(UNKNOWN, "not known", "")
    return Standing(DELIVERING, "delivers", "ok") if numbers.matched else Standing(QUIET, "matched nothing", "")


def worst_tone(standings: list[Standing]) -> str:
    """
    The worst tone among them: 'bad', 'warn', then 'ok' when any is fine, else ''.
    """
    tones = {standing.tone for standing in standings}
    return next((tone for tone in ("bad", "warn", "ok") if tone in tones), "")
