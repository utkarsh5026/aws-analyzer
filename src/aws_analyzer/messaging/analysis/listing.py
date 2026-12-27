"""
The web page's lists, pure: every queue, topic and rule as a line (how it stands, its numbers, what's on either side
of it, what it costs), the ones that need a look first, and the sentence each list opens with. All of it comes from
the Overview already read.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.days import last_days
from ..._kit.fmt import _plural
from ..helpers import agree, seconds_words
from ..models import Overview, Queue, Rule, Topic
from .cost import queue_monthly, topic_monthly
from .region import RegionVerdict, _named, time_left
from .standing import (
    BEHIND, DELIVERING, EXPIRING, FAILING, HOLDING, KEEPS_OUT, KEEPS_UP, NO_ONE, OFF, PENDING, REFUSED, TONE_ORDER, UNREAD,
    Standing, caught_from, queue_standing, refusing, rule_standing, topic_standing, worst_tone,
)
from .words import describe_pattern


@dataclass
class ListedQueue:
    """
    One queue's line: how it stands, messages waiting and being worked on now, how old the oldest is and how long
    they're kept (seconds), what came in and was handled in the window (None when CloudWatch wasn't read, and for a
    dead-letter queue, whose arrivals CloudWatch doesn't count; `daily` is what came in a day at a time), how many senders it has, the functions that read it, its dead-letter queue and what
    it costs a month.
    """

    name: str
    kind: str
    status: str
    tone: str
    waiting: int
    in_flight: int
    oldest_s: float | None
    kept_s: int
    sent: int | None
    handled: int | None
    daily: list[int]
    senders: list[str]
    readers: list[str]
    dlq: str
    monthly: float | None


@dataclass
class ListedTopic:
    """
    One topic's line: how it stands, what it delivers to (`receivers`, and how many subscriptions wait to be
    confirmed), its numbers in the window (None when CloudWatch wasn't read) and what it costs a month.
    """

    name: str
    kind: str
    status: str
    tone: str
    receivers: list[str]
    pending: int
    published: int | None
    delivered: int | None
    failed: int | None
    filtered: int | None
    daily: list[int]
    monthly: float | None


@dataclass
class ListedRule:
    """
    One rule's line: how it stands, what it matches in words (or its schedule), what it sends to, and its numbers in
    the window (None when CloudWatch wasn't read).
    """

    name: str
    bus: str
    status: str
    tone: str
    matches: str
    is_schedule: bool
    receivers: list[str]
    matched: int | None
    sent: int | None
    failed: int | None
    daily: list[int]


@dataclass
class Listings:
    """
    The Queues, Topics and Rules lists, and the sentence each tab opens with, by the tab's key.
    """

    queues: list[ListedQueue] = field(default_factory=list)
    topics: list[ListedTopic] = field(default_factory=list)
    rules: list[ListedRule] = field(default_factory=list)
    verdicts: dict[str, RegionVerdict] = field(default_factory=dict)


def queue_kind(overview: Overview, queue: Queue) -> str:
    """
    'dead letters', 'FIFO' or 'standard'.
    """
    if caught_from(overview, queue):
        return "dead letters"
    return "FIFO" if queue.fifo else "standard"


def matches_words(rule: Rule) -> str:
    """
    What a rule matches: 'OrderPlaced events from shop.orders', or its schedule as written.
    """
    return rule.schedule or describe_pattern(rule.pattern)


def _listed_queue(overview: Overview, queue: Queue, prices: dict[str, float]) -> ListedQueue:
    numbers = overview.queue_numbers.get(queue.arn)
    is_catcher = bool(caught_from(overview, queue))
    traffic = None if is_catcher else numbers
    standing = queue_standing(overview, queue)
    senders = [t.name for t in overview.topics if any(s.endpoint == queue.arn for s in t.subscriptions)]
    senders += [r.label for r in overview.rules if any(t.arn == queue.arn for t in r.targets)]
    return ListedQueue(
        name=queue.name, kind=queue_kind(overview, queue), status=standing.label, tone=standing.tone,
        waiting=queue.messages if is_catcher else queue.visible, in_flight=queue.in_flight,
        oldest_s=numbers.oldest_now_s if numbers else None, kept_s=queue.retention_s,
        sent=traffic.sent if traffic else None, handled=traffic.deleted if traffic else None,
        daily=[sent for _, sent, _ in traffic.daily] if traffic else [], senders=senders,
        readers=[c.function for c in queue.consumers], dlq=queue.redrive.dlq_name if queue.redrive else "",
        monthly=queue_monthly(queue, numbers, overview.covered_days, prices),
    )


def _listed_topic(overview: Overview, topic: Topic, prices: dict[str, float]) -> ListedTopic:
    numbers = overview.topic_numbers.get(topic.arn)
    standing = topic_standing(overview, topic)
    return ListedTopic(
        name=topic.name, kind="FIFO" if topic.fifo else "standard", status=standing.label, tone=standing.tone,
        receivers=[s.target for s in topic.subscriptions], pending=len(topic.pending),
        published=numbers.published if numbers else None, delivered=numbers.delivered if numbers else None,
        failed=numbers.failed if numbers else None, filtered=numbers.filtered if numbers else None,
        daily=[published for _, published, _ in numbers.daily] if numbers else [],
        monthly=topic_monthly(topic, numbers, overview.covered_days, prices),
    )


def _listed_rule(overview: Overview, rule: Rule) -> ListedRule:
    numbers = overview.rule_numbers.get(rule.arn)
    standing = rule_standing(overview, rule)
    return ListedRule(
        name=rule.label, bus=rule.bus, status=standing.label, tone=standing.tone, matches=matches_words(rule),
        is_schedule=bool(rule.schedule), receivers=[t.name for t in rule.targets],
        matched=numbers.matched if numbers else None, sent=numbers.invocations if numbers else None,
        failed=numbers.failed if numbers else None,
        daily=[matched for _, matched, _ in numbers.daily] if numbers else [],
    )


def _worst_first(tone: str, *busyness: int | None) -> tuple[int, ...]:
    return (TONE_ORDER.index(tone), *(-(count or 0) for count in busyness))


def _verb(names: list[str], one: str, many: str) -> str:
    return f"{_named(names)} {agree(len(names), one, many)}"


def _quiet_verdict(what: str, overview: Overview) -> RegionVerdict:
    if _nothing_read(overview):
        return RegionVerdict(f"CloudWatch couldn't be read, so how busy each {what} is can't be told", "", "")
    return RegionVerdict(f"No {what} was used in {last_days(overview.days, overview.until)}", "", "")


def _nothing_read(overview: Overview) -> bool:
    return "metrics" in overview.errors


def _need_a_look(standings: dict[str, Standing], what: str) -> str:
    count = sum(1 for standing in standings.values() if standing.tone in ("bad", "warn"))
    return f"{count} of {_plural(len(standings), what)} {agree(count, 'needs', 'need')} a look"


def _with(standings: dict[str, Standing], *keys: str) -> list[str]:
    return [name for name, standing in standings.items() if standing.key in keys]


def queues_verdict(overview: Overview) -> RegionVerdict:
    """
    What the Queues list opens with: how many need a look and why each kind does, or that they keep up.
    """
    if not overview.queues:
        return RegionVerdict(f"No queues in {overview.region}", "", "")
    standings = {q.name: queue_standing(overview, q) for q in overview.queues}
    tone = worst_tone(list(standings.values()))
    if tone in ("", "ok"):
        busy = _with(standings, KEEPS_UP)
        if not busy:
            return _quiet_verdict("queue", overview)
        return RegionVerdict("Every queue keeps up", f"{_verb(busy, 'gets', 'get')} messages and they're handled as "
                             "they come.", "ok")
    holding = [q for q in overview.queues if standings[q.name].key == HOLDING]
    said = [f"{q.name} holds {_plural(q.messages, 'failed message')}." for q in holding]
    for keys, one, many in (((KEEPS_OUT,), "keeps its senders out", "keep their senders out"),
                            ((UNREAD, OFF), "has messages and nothing reading them",
                             "have messages and nothing reading them"),
                            ((EXPIRING,), "is about to lose its oldest messages", "are about to lose their oldest "
                             "messages"), ((BEHIND,), "is falling behind", "are falling behind")):
        names = _with(standings, *keys)
        if names:
            said.append(f"{_verb(names, one, many)}.")
    return RegionVerdict(_need_a_look(standings, "queue"), " ".join(said), tone)


def _sender_sentences(overview: Overview, senders: list[Topic | Rule], standings: dict[str, Standing]) -> list[str]:
    """
    For each topic or rule whose deliveries fail or will: who turns it away.
    """
    said = []
    for sender in senders:
        name = sender.name if isinstance(sender, Topic) else sender.label
        if standings[name].key not in (FAILING, REFUSED):
            continue
        refused = refusing(overview, sender)
        who = f"{_verb(refused, 'turns', 'turn')} it away" if refused else "some deliveries fail for good"
        said.append(f"{name}: {who}.")
    return said


def topics_verdict(overview: Overview) -> RegionVerdict:
    """
    What the Topics list opens with: which lose messages and to whom, which reach no one, or that they deliver.
    """
    if not overview.topics:
        return RegionVerdict(f"No topics in {overview.region}", "", "")
    standings = {t.name: topic_standing(overview, t) for t in overview.topics}
    tone = worst_tone(list(standings.values()))
    if tone in ("", "ok"):
        busy = _with(standings, DELIVERING)
        return RegionVerdict("Every message published got through", f"{_named(busy)}.", "ok") if busy \
            else _quiet_verdict("topic", overview)
    said = _sender_sentences(overview, list(overview.topics), standings)
    unheard, pending = _with(standings, NO_ONE), _with(standings, PENDING)
    if unheard:
        said.append(f"What's published to {_named(unheard)} goes to no one.")
    if pending:
        said.append(f"{_verb(pending, 'waits', 'wait')} for a subscription to be confirmed.")
    return RegionVerdict(_need_a_look(standings, "topic"), " ".join(said), tone)


def rules_verdict(overview: Overview) -> RegionVerdict:
    """
    What the Rules list opens with: which lose events and to whom, which are off, or that they deliver.
    """
    rules = [r for r in overview.rules if not r.managed_by]
    if not rules:
        return RegionVerdict(f"No EventBridge rules in {overview.region}", "", "")
    standings = {r.label: rule_standing(overview, r) for r in rules}
    tone = worst_tone(list(standings.values()))
    if tone in ("", "ok"):
        busy = _with(standings, DELIVERING)
        return RegionVerdict("Every event matched was delivered", f"{_named(busy)}.", "ok") if busy \
            else _quiet_verdict("rule", overview)
    said = _sender_sentences(overview, list(rules), standings)
    off, aimless = _with(standings, OFF), _with(standings, NO_ONE)
    if off:
        said.append(f"{_verb(off, 'is', 'are')} turned off.")
    if aimless:
        said.append(f"{_verb(aimless, 'has', 'have')} no targets.")
    return RegionVerdict(_need_a_look(standings, "rule"), " ".join(said), tone)


def dead_letters_verdict(overview: Overview, dead: list[Queue]) -> RegionVerdict:
    """
    What the Dead letters tab opens with: how many messages failed for good and how long until the first goes, or
    that none did; and, with no dead-letter queue at all, what that means.
    """
    if not dead:
        if not overview.queues:
            return RegionVerdict(f"No queues in {overview.region}", "", "")
        return RegionVerdict("No queue, subscription or rule here has a dead-letter queue", "A message that keeps "
                             "failing is retried until it expires, then lost.", "warn")
    holding = [q for q in dead if q.messages]
    if not holding:
        return RegionVerdict("Nothing failed for good", f"{_verb([q.name for q in dead], 'is', 'are')} empty.", "ok")
    total = sum(q.messages for q in holding)
    lefts = [(left, q.name) for q in holding if (left := time_left(overview, q)) is not None]
    soonest = f" The oldest, in {min(lefts)[1]}, is deleted in {seconds_words(min(lefts)[0])}." if lefts else ""
    return RegionVerdict(f"{_plural(total, 'message')} failed for good and "
                         f"{agree(total, 'waits', 'wait')} in {_named([q.name for q in holding])}",
                         f"Each is work that never happened.{soonest}", "bad")


def listings(overview: Overview, dead: list[Queue], prices: dict[str, float]) -> Listings:
    """
    The three lists, the ones that need a look first and then the busiest, and each tab's sentence (`dead` being the
    region's dead-letter queues).
    """
    queues = [_listed_queue(overview, q, prices) for q in overview.queues]
    topics = [_listed_topic(overview, t, prices) for t in overview.topics]
    rules = [_listed_rule(overview, r) for r in overview.rules if not r.managed_by]
    return Listings(
        queues=sorted(queues, key=lambda q: (_worst_first(q.tone, q.waiting, q.sent), q.name)),
        topics=sorted(topics, key=lambda t: (_worst_first(t.tone, t.failed, t.published), t.name)),
        rules=sorted(rules, key=lambda r: (_worst_first(r.tone, r.failed, r.matched), r.name)),
        verdicts={"queues": queues_verdict(overview), "topics": topics_verdict(overview),
                  "rules": rules_verdict(overview), "dead_letters": dead_letters_verdict(overview, dead)},
    )
