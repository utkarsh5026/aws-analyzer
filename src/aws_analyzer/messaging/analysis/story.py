"""
What one queue's, topic's or rule's page says, pure: the sentence it opens with, its strip of numbers, the checks it
passed, its settings in plain words, and what's on either side of it (who sends to it, what reads it, what it
delivers to), each line naming the command that opens it. All of it comes from the Overview already read, so a page
opened from the region's reads nothing more.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ..._kit.days import last_days, over_days
from ..._kit.fmt import _plural
from ..helpers import agree, arn_name, seconds_words
from ..models import Consumer, Overview, Queue, QueueNumbers, Rule, RuleNumbers, Topic, TopicNumbers
from .access import Blocked, access_fixes, feeders_of, subscriber_allowed, target_allowed
from .cost import queue_monthly, topic_monthly
from .listing import matches_words
from .queues import EXPIRY_SHARE, _tries
from .region import RegionVerdict, _named, opening_of, time_left
from .standing import (
    BEHIND, DELIVERING, EMPTY, EXPIRING, FAILING, HOLDING, KEEPS_OUT, KEEPS_UP, NO_ONE, OFF, PENDING, REFUSED, UNREAD,
    Standing, caught_from, kept_out, queue_standing, refusing, rule_standing, topic_standing,
)
from .words import describe_filter, describe_pattern

COUNT, SECONDS, MONEY = "count", "seconds", "money"
DEFAULT_RETRIES = 185
DEFAULT_RETRY_AGE_S = 86_400


@dataclass
class StripNumber:
    """
    One of the strip's numbers: its label, its value (None when it wasn't read), what it counts (COUNT, SECONDS or
    MONEY), a few words beside it, its tone, and a value a day for a small line.
    """

    label: str
    value: float | None
    unit: str = COUNT
    note: str = ""
    tone: str = ""
    daily: list[int] = field(default_factory=list)


@dataclass
class Setting:
    """
    One setting in plain words: its name, its value and what it means for a message.
    """

    name: str
    value: str
    meaning: str


@dataclass
class Neighbour:
    """
    Something on one side of a queue, topic or rule: what it is (`kind`) and its name, how it stands (`status`) and in
    what tone, facts about the link ((label, value) pairs), the filter's or pattern's JSON, and the command that opens
    it (empty for something the page can't open).
    """

    kind: str
    name: str
    status: str
    tone: str
    facts: list[tuple[str, str]] = field(default_factory=list)
    source: dict[str, Any] | None = None
    opens: dict[str, Any] = field(default_factory=dict)


@dataclass
class DaySides:
    """
    One UTC day's two numbers: what came in (or was published, or matched) and what came of it.
    """

    day: Any
    first: int
    second: int


@dataclass
class ThingStory:
    """
    One queue, topic or rule as its page tells it (see the module's docstring). `first` and `second` name the two
    numbers of `daily`, `second_is_bad` saying that the second counts failures; `before` and `after` are what's on
    either side, `about` a sentence on what it is, and `source` the rule's pattern.
    """

    kind_words: str
    about: str
    verdict: RegionVerdict
    strip: list[StripNumber]
    passing: list[str]
    settings: list[Setting]
    before: list[Neighbour]
    after: list[Neighbour]
    first: str
    second: str
    second_is_bad: bool
    daily: list[DaySides]
    source: dict[str, Any] | None = None


def _window(overview: Overview) -> str:
    return f"in {last_days(overview.days, overview.until)}"


def _day_sides(numbers: QueueNumbers | TopicNumbers | RuleNumbers | None) -> list[DaySides]:
    return [DaySides(day, first, second) for day, first, second in numbers.daily] if numbers else []


def _worth_a_look(warnings: int, fine: str, detail: str) -> RegionVerdict:
    """
    The sentence for something that works but has warnings its case doesn't name.
    """
    return RegionVerdict(f"{fine}, with {_plural(warnings, 'thing')} worth a look", detail, "warn")


def _traffic(overview: Overview, numbers: QueueNumbers | None) -> str:
    if numbers is None:
        return "CloudWatch couldn't be read, so its traffic isn't known."
    return f"{numbers.sent:,} messages came in {_window(overview)} and {numbers.deleted:,} were handled."


def _holding_verdict(overview: Overview, queue: Queue) -> RegionVerdict:
    left = time_left(overview, queue)
    soon = f" The oldest is deleted in {seconds_words(left)}." if left is not None else \
        f" Each is deleted {seconds_words(queue.retention_s)} after it was first sent."
    return RegionVerdict(f"{_plural(queue.messages, 'message')} failed for good and {agree(queue.messages, 'waits', 'wait')} here",
                         f"They came from {_named(caught_from(overview, queue))}, and each is work that never happened.{soon}", "bad")


def _readers_words(queue: Queue) -> str:
    return _named([consumer.function for consumer in queue.consumers])


def _trouble(overview: Overview, queue: Queue, key: str) -> RegionVerdict | None:
    """
    The sentence for a queue whose own standing is a problem; None when it isn't.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    waiting = _plural(queue.visible, "message")
    traffic = _traffic(overview, numbers)
    left = time_left(overview, queue)
    if key == KEEPS_OUT:
        names = _named(list(dict.fromkeys(f.name for f in kept_out(overview, queue))))
        return RegionVerdict(f"It keeps {names} out, so what they send it is lost",
                             "Its policy or its key doesn't let them in.", "bad")
    if key == HOLDING:
        return _holding_verdict(overview, queue)
    sentences = {
        EMPTY: ("Nothing failed for good", f"It catches failures from {_named(caught_from(overview, queue))}, and it's empty.", "ok"),
        UNREAD: (f"{waiting} {agree(queue.visible, 'waits', 'wait')} here with no reader", f"No Lambda function reads it, and nothing else "
                 f"received a message {_window(overview)}.", "warn"),
        OFF: (f"{waiting} {agree(queue.visible, 'waits', 'wait')} here because its reader is turned off",
              f"The trigger that hands them to {_readers_words(queue)} is disabled.", "warn"),
        EXPIRING: (f"Its oldest message is deleted unread in {seconds_words(left)}", traffic, "warn"),
        BEHIND: ("It's falling behind: more comes in than is handled", f"{traffic} {waiting} {agree(queue.visible, 'waits', 'wait')} now.", "warn"),
    }
    return RegionVerdict(*sentences[key]) if key in sentences else None


def _queue_verdict(overview: Overview, queue: Queue, warnings: int) -> RegionVerdict:
    standing = queue_standing(overview, queue)
    trouble = _trouble(overview, queue, standing.key)
    if trouble:
        return trouble
    numbers = overview.queue_numbers.get(queue.arn)
    dlq = overview.queue(queue.redrive.dlq_arn) if queue.redrive else None
    if dlq and dlq.messages and (numbers is None or numbers.sent or len(dlq.sources) == 1):
        return RegionVerdict(f"It keeps up, but messages that failed for good wait in {dlq.name}",
                             f"{dlq.name} holds {dlq.messages:,}. {_traffic(overview, numbers)}", "warn")
    if warnings:
        return _worth_a_look(warnings, "It works", _traffic(overview, numbers))
    if standing.key == KEEPS_UP:
        return RegionVerdict("It keeps up with what's sent to it", _traffic(overview, numbers), "ok")
    if numbers is None:
        return RegionVerdict(f"{_plural(queue.visible, 'message')} {agree(queue.visible, 'waits', 'wait')} now", _traffic(overview, numbers), "")
    return RegionVerdict(f"Nothing was sent to it {_window(overview)}", "It's empty, and nothing is wrong with how "
                         "it's set up.", "")


def _waiting_numbers(overview: Overview, queue: Queue, standing: Standing) -> list[StripNumber]:
    """
    How many messages wait, and how old the oldest is.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    oldest = numbers.oldest_now_s if numbers else None
    is_old = bool(oldest and oldest >= EXPIRY_SHARE * queue.retention_s)
    is_stuck = standing.key in (HOLDING, UNREAD, OFF, BEHIND, EXPIRING)
    return [
        StripNumber("Waiting now", queue.messages if caught_from(overview, queue) else queue.visible,
                    note=f"{queue.in_flight:,} being worked on" if queue.in_flight else "messages",
                    tone=standing.tone if is_stuck else ""),
        StripNumber("Oldest message", oldest or None, SECONDS, f"kept {seconds_words(queue.retention_s)}",
                    "warn" if is_old else ""),
    ]


def _queue_strip(overview: Overview, queue: Queue, prices: dict[str, float]) -> list[StripNumber]:
    """
    The strip. A dead-letter queue shows how long the oldest has left in place of what came in: CloudWatch doesn't
    count a message SQS moves there after its last try.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    strip = _waiting_numbers(overview, queue, queue_standing(overview, queue))
    dlq = overview.queue(queue.redrive.dlq_arn) if queue.redrive else None
    if caught_from(overview, queue):
        left = time_left(overview, queue)
        strip.append(StripNumber("First one deleted in", left, SECONDS, tone="bad" if left is not None else ""))
    else:
        strip += [StripNumber(f"Came in, {over_days(overview.days, overview.until)}", numbers.sent if numbers else None,
                              daily=[sent for _, sent, _ in numbers.daily] if numbers else []),
                  StripNumber(f"Handled, {over_days(overview.days, overview.until)}", numbers.deleted if numbers else None)]
    if dlq is not None:
        strip.append(StripNumber("Failed for good", dlq.messages, note=f"in {dlq.name}",
                                 tone="bad" if dlq.messages else ""))
    strip.append(StripNumber("Cost a month", queue_monthly(queue, numbers, overview.covered_days, prices), MONEY, "estimate"))
    return strip


def _queue_passing(overview: Overview, queue: Queue) -> list[str]:
    numbers = overview.queue_numbers.get(queue.arn)
    dlq = overview.queue(queue.redrive.dlq_arn) if queue.redrive else None
    feeders = feeders_of(queue, overview.topics, overview.rules)
    checks = [
        (bool(dlq) and not dlq.messages, "Its dead-letter queue is empty"),
        (bool(queue.redrive), "Messages that keep failing are kept"),
        (bool(queue.consumers) and all(c.is_enabled for c in queue.consumers), "Its reader is on"),
        (bool(feeders) and not kept_out(overview, queue), "Everything that sends to it can get in"),
        (bool(queue.wait_s), "Readers wait for messages (long polling)"),
        (bool(queue.encryption), "Encrypted"),
        (bool(numbers and numbers.sent) and not queue.messages, "Nothing waits"),
    ]
    return [label for passed, label in checks if passed]


def queue_settings_words(queue: Queue) -> list[Setting]:
    """
    A queue's settings, each with what it means for a message.
    """
    redrive = queue.redrive
    settings = [
        Setting("Kind", "FIFO" if queue.fifo else "Standard", "In order, and each message once." if queue.fifo else
                "Fast; a message can arrive twice, or out of order."),
        Setting("Visibility timeout", seconds_words(queue.visibility_s), "A message being worked on stays hidden this "
                "long, then comes back unless it was deleted."),
        Setting("Kept for", seconds_words(queue.retention_s), "A message not handled by then is deleted."),
        Setting("Delivery delay", seconds_words(queue.delay_s) if queue.delay_s else "None",
                "How long a new message waits before anyone can read it."),
        Setting("Receive wait", seconds_words(queue.wait_s) if queue.wait_s else "None",
                "How long a reader waits for a message before it gets an empty answer."
                if queue.wait_s else "Short polling: a reader asks again at once, and pays for each empty answer."),
        Setting("After failing", f"{_tries(redrive.max_receives)}, then {redrive.dlq_name}" if redrive else
                "Tried until it expires", "A message that keeps failing is moved there to look at." if redrive else
                "There's no dead-letter queue, so nothing keeps it to look at."),
        Setting("Encryption", queue.encryption or "None", f"With the key {queue.kms_key}." if queue.kms_key else ""),
    ]
    return settings


def _sender(overview: Overview, queue: Queue) -> list[Neighbour]:
    """
    The topics and rules that send to a queue, and the queues whose failures it catches.
    """
    out = {feeder.arn for feeder in kept_out(overview, queue)}
    senders = []
    for feeder in feeders_of(queue, overview.topics, overview.rules):
        is_out = feeder.arn in out
        status = "kept out" if is_out else ("gets in" if feeder.allowed else "")
        rule = overview.rule(feeder.arn)
        detail = f"on a schedule: {rule.schedule}" if rule and rule.schedule else feeder.detail
        senders.append(Neighbour(feeder.kind, feeder.name, status, "bad" if is_out else "ok" if feeder.allowed else "",
                                 [("Sends", detail)], opens=_sender_opening(overview, feeder.arn)))
    for source in overview.queues:
        if source.redrive and source.redrive.dlq_arn == queue.arn:
            facts = [("Sends", f"a message that failed {_tries(source.redrive.max_receives)}")]
            senders.append(Neighbour("SQS queue", source.name, "", "", facts, opens=opening_of(overview, source.arn)))
    return senders + _failed_delivery_senders(overview, queue)


def _sender_opening(overview: Overview, arn: str) -> dict[str, Any]:
    rule = overview.rule(arn)
    if rule is None:
        return opening_of(overview, arn)
    return {"service": "messaging", "command": "rule_info", "args": {"name": rule.name, "bus": rule.bus}}


def _failed_delivery_senders(overview: Overview, queue: Queue) -> list[Neighbour]:
    """
    The subscriptions and targets whose failed deliveries a queue catches.
    """
    caught = [("SNS topic", t.name, t.arn, s.target) for t in overview.topics for s in t.subscriptions
              if s.dlq_arn == queue.arn]
    caught += [("EventBridge rule", r.label, r.arn, t.name) for r in overview.rules for t in r.targets
               if t.dlq_arn == queue.arn]
    return [Neighbour(kind, name, "", "", [("Sends", f"what it couldn't deliver to {target}")],
                      opens=_sender_opening(overview, arn)) for kind, name, arn, target in caught]


def _reader(overview: Overview, consumer: Consumer) -> Neighbour:
    state = "on" if consumer.is_enabled else consumer.state.lower()
    facts = [("Batch", _plural(consumer.batch_size or 1, "message")),
             ("Function's timeout", seconds_words(consumer.timeout_s)),
             ("One bad message", "only it is retried" if consumer.reports_failures or consumer.batch_size <= 1
              else "the whole batch is retried")]
    return Neighbour("Lambda", consumer.function, state, "ok" if consumer.is_enabled else "warn", facts,
                     opens=opening_of(overview, consumer.function_arn))


def queue_story(overview: Overview, queue: Queue, warnings: int, prices: dict[str, float]) -> ThingStory:
    """
    A queue's page: `warnings` is how many warnings its findings hold.
    """
    is_catcher = bool(caught_from(overview, queue))
    kind = "dead-letter queue" if is_catcher else "FIFO queue" if queue.fifo else "queue"
    return ThingStory(
        kind_words=f"SQS {kind}", about=queue.url, verdict=_queue_verdict(overview, queue, warnings),
        strip=_queue_strip(overview, queue, prices),
        passing=_queue_passing(overview, queue), settings=queue_settings_words(queue),
        before=_sender(overview, queue), after=[_reader(overview, c) for c in queue.consumers],
        first="Came in", second="Handled", second_is_bad=False,
        daily=[] if is_catcher else _day_sides(overview.queue_numbers.get(queue.arn)),
    )


def _failed_words(failed: int, tried: int, who: list[str]) -> str:
    """
    'partner-webhooks and audit-events turn its messages away', or the share that failed when nothing says why.
    """
    if who:
        return f"{_named(who)} {'turns' if len(who) == 1 else 'turn'} away everything it sends"
    return f"{failed / tried:.1%} of its deliveries failed for good" if tried else "Deliveries failed for good"


def _topic_verdict(overview: Overview, topic: Topic, warnings: int) -> RegionVerdict:
    numbers, standing = overview.topic_numbers.get(topic.arn), topic_standing(overview, topic)
    refused = refusing(overview, topic)
    published = f"{numbers.published:,} messages were published {_window(overview)}" if numbers else \
        "CloudWatch couldn't be read, so its traffic isn't known"
    if standing.key == FAILING:
        tried = numbers.delivered + numbers.failed
        return RegionVerdict(_failed_words(numbers.failed, tried, refused),
                             f"{published}; {numbers.failed:,} of {tried:,} deliveries failed for good.", "bad")
    if standing.key == REFUSED:
        return RegionVerdict(_failed_words(0, 0, refused), f"{published}.", "bad")
    if standing.key == NO_ONE:
        return RegionVerdict("What's published here goes to no one", f"{published}, and it has no subscription.", "warn")
    if standing.key == PENDING:
        names = _named([s.target for s in topic.pending])
        return RegionVerdict(f"{names} {agree(len(topic.pending), 'gets', 'get')} nothing until confirmed", f"{published}.", "warn")
    if warnings:
        return _worth_a_look(warnings, "It delivers", f"{published}.")
    if standing.key == DELIVERING:
        return RegionVerdict("Every delivery got through", f"{published}.", "ok")
    if numbers is None:
        return RegionVerdict(f"It has {_plural(len(topic.subscriptions), 'subscription')}", f"{published}.", "")
    return RegionVerdict(f"Nothing was published to it {_window(overview)}", "If messages are missing downstream, the "
                         "publisher never sent them.", "")


def _topic_strip(overview: Overview, topic: Topic, prices: dict[str, float]) -> list[StripNumber]:
    numbers = overview.topic_numbers.get(topic.arn)
    pending = len(topic.pending)
    return [
        StripNumber(f"Published, {over_days(overview.days, overview.until)}", numbers.published if numbers else None,
                    daily=[published for _, published, _ in numbers.daily] if numbers else []),
        StripNumber("Deliveries that got through", numbers.delivered if numbers else None),
        StripNumber("Failed for good", numbers.failed if numbers else None, note="after SNS's retries",
                    tone="bad" if numbers and numbers.failed else ""),
        StripNumber("Dropped by filters", numbers.filtered if numbers else None, note="on purpose"),
        StripNumber("Subscriptions", len(topic.subscriptions), note=f"{pending} not confirmed" if pending else "",
                    tone="warn" if pending else ""),
        StripNumber("Cost a month", topic_monthly(topic, numbers, overview.covered_days, prices), MONEY, "estimate"),
    ]


def _receiver_status(allowed: bool | None, *, can_receive: bool, pending: bool = False) -> tuple[str, str]:
    """
    How a receiver stands and its tone: it can't get what's sent, waits to be confirmed, or gets it.
    """
    if not can_receive:
        return "turns it away" if allowed is not None else "can't get it", "bad"
    if pending:
        return "not confirmed", "warn"
    return ("gets in", "ok") if allowed else ("", "")


def _subscribers(overview: Overview, topic: Topic) -> list[Neighbour]:
    queues = {q.arn: q for q in overview.queues}
    refused = set(refusing(overview, topic))
    found = []
    for subscription in topic.subscriptions:
        allowed = subscriber_allowed(subscription, queues=queues, functions=overview.functions)
        status, tone = _receiver_status(allowed, can_receive=subscription.target not in refused,
                                        pending=subscription.pending)
        facts = [("Gets", describe_filter(subscription.filter_policy, subscription.filter_scope)),
                 ("What fails", f"goes to {arn_name(subscription.dlq_arn)}" if subscription.dlq_arn else "is dropped")]
        found.append(Neighbour(subscription.kind, subscription.target, status, tone, facts,
                               subscription.filter_policy, opening_of(overview, subscription.endpoint)))
    return sorted(found, key=lambda each: each.tone not in ("bad", "warn"))


def _topic_passing(overview: Overview, topic: Topic) -> list[str]:
    numbers = overview.topic_numbers.get(topic.arn)
    checks = [
        (bool(numbers and numbers.delivered) and not numbers.failed, "Every delivery got through"),
        (bool(topic.subscriptions) and not refusing(overview, topic), "Every subscriber lets it in"),
        (bool(topic.subscriptions) and not topic.pending, "Every subscription is confirmed"),
        (bool(topic.subscriptions) and all(s.dlq_arn for s in topic.subscriptions), "Every failure is kept"),
        (bool(topic.logged), f"Logs its deliveries to {', '.join(topic.logged)}"),
        (bool(topic.kms_key), "Encrypted"),
    ]
    return [label for passed, label in checks if passed]


def _topic_settings(topic: Topic) -> list[Setting]:
    return [
        Setting("Kind", "FIFO" if topic.fifo else "Standard", "In order, and each message once." if topic.fifo else
                "Fast; a message can be delivered twice, or out of order."),
        Setting("Delivery logs", ", ".join(topic.logged) or "None", "CloudWatch Logs says why a delivery failed."
                if topic.logged else "Without them, SNS doesn't say why a delivery failed."),
        Setting("Encryption", "On" if topic.kms_key else "None", f"With the key {topic.kms_key}." if topic.kms_key
                else ""),
    ]


def topic_story(overview: Overview, topic: Topic, warnings: int, prices: dict[str, float]) -> ThingStory:
    """
    A topic's page: `warnings` is how many warnings its findings hold.
    """
    return ThingStory(
        kind_words=f"SNS {'FIFO ' if topic.fifo else ''}topic", about=topic.arn,
        verdict=_topic_verdict(overview, topic, warnings), strip=_topic_strip(overview, topic, prices),
        passing=_topic_passing(overview, topic), settings=_topic_settings(topic), before=[],
        after=_subscribers(overview, topic), first="Published", second="Failed deliveries", second_is_bad=True,
        daily=_day_sides(overview.topic_numbers.get(topic.arn)),
    )


def _rule_verdict(overview: Overview, rule: Rule, warnings: int) -> RegionVerdict:
    numbers, standing = overview.rule_numbers.get(rule.arn), rule_standing(overview, rule)
    refused = refusing(overview, rule)
    matched = f"It matched {_plural(numbers.matched, 'event')} {_window(overview)}" if numbers else \
        "CloudWatch couldn't be read, so its traffic isn't known"
    if rule.schedule and numbers:
        matched = f"It ran {_plural(numbers.matched, 'time')} {_window(overview)}"
    if standing.key == OFF:
        return RegionVerdict("It's turned off, so it sends nothing", f"When it's on, it sends to "
                             f"{_named([t.name for t in rule.targets]) or 'nothing'}.", "warn")
    if standing.key == FAILING:
        tried = max(numbers.invocations, numbers.failed)
        return RegionVerdict(_failed_words(numbers.failed, tried, refused),
                             f"{matched}; {numbers.failed:,} deliveries failed for good.", "bad")
    if standing.key == REFUSED:
        return RegionVerdict(_failed_words(0, 0, refused), f"{matched}.", "bad")
    if standing.key == NO_ONE:
        return RegionVerdict("The events it matches go nowhere", f"{matched}, and it has no targets.", "warn")
    if warnings:
        return _worth_a_look(warnings, "It delivers", f"{matched}.")
    if standing.key == DELIVERING:
        return RegionVerdict("Every event it matched was delivered", f"{matched}.", "ok")
    if numbers is None:
        return RegionVerdict(f"It sends to {_plural(len(rule.targets), 'target')}", f"{matched}.", "")
    return RegionVerdict(f"It matched nothing {_window(overview)}", f"It waits for {matches_words(rule)}.", "")


def _rule_strip(overview: Overview, rule: Rule) -> list[StripNumber]:
    numbers = overview.rule_numbers.get(rule.arn)
    first = "Ran" if rule.schedule else "Events matched"
    return [
        StripNumber(f"{first}, {over_days(overview.days, overview.until)}", numbers.matched if numbers else None,
                    daily=[matched for _, matched, _ in numbers.daily] if numbers else []),
        StripNumber("Sent to targets", numbers.invocations if numbers else None),
        StripNumber("Failed for good", numbers.failed if numbers else None, note="after EventBridge's retries",
                    tone="bad" if numbers and numbers.failed else ""),
        StripNumber("Kept in a dead-letter queue", numbers.to_dlq if numbers else None, note="of the failed"),
        StripNumber("Targets", len(rule.targets), tone="" if rule.targets else "warn"),
    ]


def _targets(overview: Overview, rule: Rule) -> list[Neighbour]:
    queues = {q.arn: q for q in overview.queues}
    refused = set(refusing(overview, rule))
    found = []
    for target in rule.targets:
        allowed = target_allowed(rule, target, queues=queues, functions=overview.functions)
        status, tone = _receiver_status(allowed, can_receive=target.name not in refused)
        attempts = DEFAULT_RETRIES if target.max_attempts is None else target.max_attempts
        age = DEFAULT_RETRY_AGE_S if target.max_age_s is None else target.max_age_s
        facts = [("Gets", "the event, reshaped" if target.reshaped else "the event as it is"),
                 ("Tries again", f"up to {attempts} times over {seconds_words(age)}"),
                 ("What fails", f"goes to {arn_name(target.dlq_arn)}" if target.dlq_arn else "is dropped")]
        found.append(Neighbour(target.kind, target.name, status, tone, facts, opens=opening_of(overview, target.arn)))
    return sorted(found, key=lambda each: each.tone not in ("bad", "warn"))


def _rule_passing(overview: Overview, rule: Rule) -> list[str]:
    numbers = overview.rule_numbers.get(rule.arn)
    checks = [
        (rule.is_enabled, "Turned on"),
        (bool(numbers and numbers.matched and rule.targets) and not numbers.failed, "Every event was delivered"),
        (bool(rule.targets) and not refusing(overview, rule), "Every target lets it in"),
        (bool(rule.targets) and all(t.dlq_arn for t in rule.targets), "Every failure is kept"),
    ]
    return [label for passed, label in checks if passed]


def _rule_settings(overview: Overview, rule: Rule) -> list[Setting]:
    bus = next((b for b in overview.buses if b.name == rule.bus), None)
    archives = ", ".join(bus.archives) if bus else ""
    waits = Setting("Schedule", rule.schedule, "It runs on its own, whatever happens on the bus.") if rule.schedule \
        else Setting("Waits for", describe_pattern(rule.pattern), "Every other event on the bus is ignored.")
    return [
        waits,
        Setting("State", "On" if rule.is_enabled else "Off", "" if rule.is_enabled else "It sends nothing until it's on."),
        Setting("Bus", rule.bus, "AWS services send their events to the default bus." if rule.bus == "default"
                else "Your own bus: only what your code sends to it arrives."),
        Setting("Archive", archives or "None", "Its events can be replayed from there." if archives else
                "Events aren't kept, so ones it missed can't be replayed."),
    ]


def rule_story(overview: Overview, rule: Rule, warnings: int) -> ThingStory:
    """
    A rule's page: `warnings` is how many warnings its findings hold.
    """
    return ThingStory(
        kind_words="EventBridge rule", about=rule.description or rule.arn,
        verdict=_rule_verdict(overview, rule, warnings), strip=_rule_strip(overview, rule),
        passing=_rule_passing(overview, rule), settings=_rule_settings(overview, rule), before=[],
        after=_targets(overview, rule), first="Ran" if rule.schedule else "Matched", second="Failed",
        second_is_bad=True, daily=_day_sides(overview.rule_numbers.get(rule.arn)), source=rule.pattern,
    )


def fixes_for(overview: Overview, thing: Queue | Topic | Rule) -> list[Blocked]:
    """
    The commands that let in the senders kept out on either side of a queue, topic or rule. They're the region's own,
    each naming every sender it lets in, because a queue's command replaces its whole policy.
    """
    fixes = access_fixes(topics=overview.topics, rules=overview.rules, queues={q.arn: q for q in overview.queues},
                         functions=overview.functions)
    if isinstance(thing, Queue):
        return [fix for fix in fixes if fix.receiver == thing.name and fix.receiver_kind == "SQS queue"]
    reached = set(refusing(overview, thing))
    label = thing.name if isinstance(thing, Topic) else thing.label
    return [fix for fix in fixes if fix.receiver in reached and label in fix.sender.split(" and ")]
