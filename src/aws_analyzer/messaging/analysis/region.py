"""
What a region's messaging page says first, pure: the verdict (one sentence, the numbers behind it and its tone), the
checks it passed, and the whole region as one map in three columns (what sends, where it lands, what reads it or
catches its failures), each link marked when every message on it fails. All of it comes from the Overview already
read; nothing here reads AWS.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any

from ..._kit.days import last_days
from ..._kit.fmt import _plural
from ..helpers import arn_name, arn_service, function_of, seconds_words
from ..models import Overview, Queue, Rule, Topic
from .access import access_fixes, subscriber_allowed, target_allowed
from .policy import blocks_services
from .queues import _tries

SENDS, LANDS, READS = 0, 1, 2
KEEPS_UP_SECONDS = 300
MOST_NAMED = 3
MOST_PER_COLUMN = 14
NO_READS = "metrics"


@dataclass
class RegionVerdict:
    """
    The page's first sentence (`headline`), the numbers behind it (`detail`) and its tone: 'bad', 'warn', 'ok', or ''
    when there's nothing to judge.
    """

    headline: str
    detail: str
    tone: str


@dataclass
class MapBox:
    """
    One thing on the map: its column (SENDS, LANDS or READS) and place in it (`row`, from 0, fractional where it sits
    between the things it links), what it is (`kind`, in words) and its name, one line about it, its tone ('bad',
    'warn', 'quiet' or ''), and the command that opens it (`opens`: service, command and arguments; empty for
    something the page can't open, such as an HTTPS endpoint). `stuck` counts the messages a dead-letter queue holds, and
    `is_here` marks the thing a map is about (thing_map).
    """

    key: str
    column: int
    row: float
    kind: str
    name: str
    detail: str
    tone: str = ""
    opens: dict[str, Any] = field(default_factory=dict)
    stuck: int = 0
    is_here: bool = False


@dataclass
class MapWire:
    """
    A link between two boxes: 'bad' when every message on it fails, 'quiet' when nothing went along it in the window,
    with a few words on it when it only carries some messages (a filter) or failures (after N tries). `messages` is how
    many went along it in the window, at most, since a filter's own count isn't known; None when it wasn't read.
    """

    source: str
    target: str
    tone: str = ""
    label: str = ""
    messages: int | None = None


@dataclass
class RegionMap:
    """
    The region as boxes in three columns and the wires between them; `left_out` counts what didn't fit in a column.
    """

    boxes: list[MapBox]
    wires: list[MapWire]
    left_out: int = 0


def _named(names: list[str]) -> str:
    """
    'a', 'a and b', 'a, b and c', or 'a, b and 3 more'.
    """
    if len(names) > MOST_NAMED:
        return f"{', '.join(names[:MOST_NAMED - 1])} and {len(names) - MOST_NAMED + 1} more"
    if len(names) > 1:
        return f"{', '.join(names[:-1])} and {names[-1]}"
    return names[0] if names else ""


def failed_deliveries(overview: Overview) -> int:
    """
    The deliveries SNS and EventBridge gave up on in the window.
    """
    failed = sum(numbers.failed for numbers in overview.topic_numbers.values())
    return failed + sum(numbers.failed for numbers in overview.rule_numbers.values())


def holding_dlqs(overview: Overview) -> list[Queue]:
    """
    The dead-letter queues holding messages, the fullest first.
    """
    return sorted((q for q in overview.queues if q.is_dlq and q.messages), key=lambda q: (-q.messages, q.name))


def time_left(overview: Overview, queue: Queue) -> float | None:
    """
    How long until a queue's oldest message is deleted, in seconds; None when its age wasn't read.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    oldest = numbers.oldest_now_s if numbers else None
    return max(queue.retention_s - oldest, 0) if oldest else None


def unread_queues(overview: Overview) -> list[Queue]:
    """
    Queues with messages waiting and nothing reading them (no Lambda reads them through an event source mapping).
    """
    return [q for q in overview.queues if q.visible and not q.consumers and not q.is_dlq]


def _dlq_sentence(overview: Overview, dead: list[Queue]) -> str:
    count = sum(q.messages for q in dead)
    sentence = f"{_plural(count, 'message')} wait in {_named([q.name for q in dead])}"
    left = time_left(overview, dead[0])
    if left is not None:
        sentence += f": the oldest is deleted in {seconds_words(left)}"
    return f"{sentence}."


def _blocked_sentence(overview: Overview) -> str:
    blocked = access_fixes(topics=overview.topics, rules=overview.rules,
                           queues={q.arn: q for q in overview.queues}, functions=overview.functions)
    if not blocked:
        return ""
    receivers = _named(list(dict.fromkeys(b.receiver for b in blocked)))
    clauses = "; ".join(f"{b.receiver} keeps {b.sender} out" for b in blocked)
    return f"Every message sent to {receivers} fails: {clauses}."


def _troubled(overview: Overview, failed: int, dead: list[Queue]) -> RegionVerdict:
    if failed:
        headline = f"Messages are being lost: {failed:,} deliveries failed in {last_days(overview.days, overview.until)}"
    else:
        headline = f"{_plural(sum(q.messages for q in dead), 'message')} failed for good and wait in a dead-letter queue"
    detail = " ".join(part for part in (_blocked_sentence(overview), _dlq_sentence(overview, dead) if dead else "")
                      if part)
    return RegionVerdict(headline, detail, "bad")


def region_verdict(overview: Overview, warnings: int) -> RegionVerdict:
    """
    One sentence on whether messages get where they're going, worst case first: deliveries that failed or messages
    stuck in a dead-letter queue (bad), then messages nobody reads or `warnings` other warnings (warn), else that
    everything got through. Says so when CloudWatch couldn't be read, since failures can't be told then.
    """
    if not (overview.queues or overview.topics or overview.rules):
        return RegionVerdict(f"No queues, topics or rules in {overview.region}", "They're regional: pick another "
                             "region to look there.", "")
    failed, dead = failed_deliveries(overview), holding_dlqs(overview)
    if failed or dead:
        return _troubled(overview, failed, dead)
    unread = unread_queues(overview)
    if unread:
        waiting = sum(q.visible for q in unread)
        return RegionVerdict(f"{_plural(waiting, 'message')} wait with nothing reading them",
                             f"{_named([q.name for q in unread])} {'has' if len(unread) == 1 else 'have'} no reader. "
                             "Nothing failed otherwise.", "warn")
    if warnings:
        return RegionVerdict("Messages get through, with " + _plural(warnings, "thing") + " worth a look",
                             "Nothing failed and no dead-letter queue holds messages.", "warn")
    if NO_READS in overview.errors:
        return RegionVerdict("No dead-letter queue holds messages", "CloudWatch couldn't be read, so failed "
                             "deliveries can't be told.", "")
    moved = sum(n.sent for n in overview.queue_numbers.values())
    return RegionVerdict(f"Every message got where it was going in {last_days(overview.days, overview.until)}",
                         f"{moved:,} messages arrived in queues, nothing failed and nothing waits unread.", "ok")


def _keeping_up(overview: Overview) -> list[str]:
    names = []
    for queue in overview.queues:
        numbers = overview.queue_numbers.get(queue.arn)
        is_busy = bool(numbers and numbers.sent) and bool(queue.consumers)
        if is_busy and (numbers.oldest_now_s or 0) < KEEPS_UP_SECONDS:
            names.append(queue.name)
    return names


def passing_checks(overview: Overview) -> list[str]:
    """
    The checks the region passed, as short labels, only for what was read: queues that keep up, empty dead-letter
    queues, confirmed subscriptions, readers that all have a dead-letter queue, deliveries that all got through.
    """
    passed = []
    keeping_up = _keeping_up(overview)
    if keeping_up:
        passed.append(f"{_named(keeping_up)} keep{'s' if len(keeping_up) == 1 else ''} up")
    empty = [q.name for q in overview.queues if q.is_dlq and not q.messages]
    if empty:
        passed.append(f"{_named(empty)} {'is' if len(empty) == 1 else 'are'} empty")
    if overview.topics and not any(t.pending for t in overview.topics):
        passed.append("Every subscription is confirmed")
    read = [q for q in overview.queues if q.consumers]
    if read and all(q.redrive for q in read):
        passed.append("Every queue with a reader has a dead-letter queue")
    if NO_READS not in overview.errors and (overview.topics or overview.rules) and not failed_deliveries(overview):
        passed.append("Every delivery got through")
    return passed


class _RegionBuilder:
    """
    Puts the map's boxes in their columns, each thing once per column, and the wires between them.
    """

    def __init__(self, overview: Overview) -> None:
        self.overview = overview
        self.queues = {q.arn: q for q in overview.queues}
        self.boxes: dict[str, MapBox] = {}
        self.wires: list[MapWire] = []

    def box(self, column: int, arn: str, make: Any) -> str:
        key = f"{column}:{arn}"
        if key not in self.boxes:
            self.boxes[key] = make(key)
        return key

    def wire(self, source: str, target: str, *, tone: str = "", label: str = "", messages: int | None = None) -> None:
        if not any(w.source == source and w.target == target for w in self.wires):
            self.wires.append(MapWire(source, target, tone, label, messages))

    def queue_box(self, column: int, queue: Queue) -> str:
        def make(key: str) -> MapBox:
            return MapBox(key, column, 0, *_queue_face(self.overview, queue),
                          opens=_opens("queue_info", name=queue.name), stuck=queue.messages if queue.is_dlq else 0)
        return self.box(column, queue.arn, make)

    def function_box(self, column: int, arn: str, detail: str) -> str:
        name = arn_name(arn)
        facts = self.overview.functions.get(function_of(arn))
        tone = "bad" if facts is not None and not facts.exists else ""
        detail = "isn't there" if tone else detail

        def make(key: str) -> MapBox:
            return MapBox(key, column, 0, "Lambda", name, detail, tone,
                          opens={"service": "lambda_functions", "command": "function_info", "args": {"name": name}})
        return self.box(column, arn, make)

    def receiver(self, arn: str, *, kind: str, name: str, detail: str, tone: str = "") -> str:
        if arn in self.queues:
            return self.queue_box(LANDS, self.queues[arn])
        if arn_service(arn) == "lambda":
            facts = self.overview.functions.get(function_of(arn))
            timeout = f"{facts.timeout_s} s timeout" if facts and facts.timeout_s else "runs on each message"
            return self.function_box(LANDS, arn, timeout)
        return self.box(LANDS, arn, lambda key: MapBox(key, LANDS, 0, kind, name, detail, tone))


def _opens(command: str, **args: str) -> dict[str, Any]:
    return {"service": "messaging", "command": command, "args": args}


def opening_of(overview: Overview, arn: str) -> dict[str, Any]:
    """
    The command that opens what an ARN names (service, command and arguments), as a MapBox's `opens`: a queue or topic
    of the region, or a Lambda function; empty for anything else.
    """
    if arn_service(arn) == "lambda":
        return {"service": "lambda_functions", "command": "function_info", "args": {"name": arn_name(function_of(arn))}}
    if overview.queue(arn):
        return _opens("queue_info", name=arn_name(arn))
    return _opens("topic_info", name=arn_name(arn)) if overview.topic(arn) else {}


def _queue_face(overview: Overview, queue: Queue) -> tuple[str, str, str, str]:
    """
    A queue's kind, name, line and tone on the map.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    if queue.is_dlq:
        left = time_left(overview, queue)
        gone = f" · gone in {seconds_words(left)}" if left is not None else ""
        detail = f"{queue.messages:,} waiting{gone}" if queue.messages else "empty"
        return "Dead letters", queue.name, detail, "bad" if queue.messages else ""
    arrived = f"{numbers.sent:,} in · " if numbers else ""
    kind = "FIFO queue" if queue.fifo else "Queue"
    if queue.visible and not queue.consumers:
        return kind, queue.name, f"{queue.visible:,} waiting · no reader", "warn"
    tone = "quiet" if numbers is not None and not numbers.sent and not queue.visible else ""
    return kind, queue.name, f"{arrived}{queue.visible:,} waiting", tone


def _topic_face(overview: Overview, topic: Topic) -> MapBox:
    numbers = overview.topic_numbers.get(topic.arn)
    published = numbers.published if numbers else 0
    failed = numbers.failed if numbers else 0
    if not topic.subscriptions:
        detail, tone = f"{published:,} published → no one", "warn" if published else "quiet"
    elif failed:
        detail, tone = f"{published:,} published · {failed:,} failed", "bad"
    else:
        detail, tone = f"{published:,} published", "" if published or numbers is None else "quiet"
    return MapBox("", SENDS, 0, "SNS topic", topic.name, detail, tone, opens=_opens("topic_info", name=topic.name))


def _rule_face(overview: Overview, rule: Rule) -> MapBox:
    numbers = overview.rule_numbers.get(rule.arn)
    matched = numbers.matched if numbers else 0
    failed = numbers.failed if numbers else 0
    if not rule.is_enabled:
        detail, tone = "turned off", "quiet"
    elif failed:
        detail, tone = f"{matched:,} matched · {failed:,} failed", "bad"
    elif rule.schedule:
        detail, tone = f"{matched:,} runs · on a schedule", ""
    else:
        detail, tone = (f"{matched:,} matched", "") if matched else ("nothing matched", "quiet")
    args = {"name": rule.name} if rule.bus == "default" else {"name": rule.name, "bus": rule.bus}
    return MapBox("", SENDS, 0, "Rule", rule.label, detail, tone, opens=_opens("rule_info", **args))



def _subscriber_line(pending: bool, dlq_arn: str) -> tuple[str, str]:
    """
    An endpoint's line and tone on the map: waiting to be confirmed, else where its failures go.
    """
    if pending:
        return "waiting to be confirmed", "warn"
    if dlq_arn:
        return f"failures go to {arn_name(dlq_arn)}", ""
    return "no dead-letter queue", ""


def _is_kept_out(builder: _RegionBuilder, receiver: str, allowed: bool | None) -> bool:
    queue = builder.queues.get(receiver)
    return allowed is False or (queue is not None and blocks_services(queue.kms_key))


def _add_topic(builder: _RegionBuilder, topic: Topic) -> None:
    face = _topic_face(builder.overview, topic)
    source = builder.box(SENDS, topic.arn, lambda key: replace(face, key=key))
    numbers = builder.overview.topic_numbers.get(topic.arn)
    published = numbers.published if numbers else None
    for subscription in topic.subscriptions:
        detail, tone = _subscriber_line(subscription.pending, subscription.dlq_arn)
        target = builder.receiver(subscription.endpoint, kind=subscription.kind, name=subscription.target,
                                  detail=detail, tone=tone)
        allowed = subscriber_allowed(subscription, queues=builder.queues, functions=builder.overview.functions)
        tone = "bad" if _is_kept_out(builder, subscription.endpoint, allowed) else ("quiet" if face.tone == "quiet" else "")
        builder.wire(source, target, tone=tone, label="filtered" if subscription.filter_policy else "",
                     messages=published)


def _add_rule(builder: _RegionBuilder, rule: Rule) -> None:
    face = _rule_face(builder.overview, rule)
    source = builder.box(SENDS, rule.arn, lambda key: replace(face, key=key))
    numbers = builder.overview.rule_numbers.get(rule.arn)
    for target in rule.targets:
        receiver = builder.receiver(target.arn, kind=target.kind, name=target.name,
                                    detail=_subscriber_line(False, target.dlq_arn)[0])
        allowed = target_allowed(rule, target, queues=builder.queues, functions=builder.overview.functions)
        tone = "bad" if _is_kept_out(builder, target.arn, allowed) else ("quiet" if face.tone == "quiet" else "")
        builder.wire(source, receiver, tone=tone, messages=numbers.matched if numbers else None)


def _add_readers(builder: _RegionBuilder, queue: Queue) -> None:
    source = builder.queue_box(LANDS, queue)
    numbers = builder.overview.queue_numbers.get(queue.arn)
    arrived = numbers.sent if numbers else None
    for consumer in queue.consumers:
        reader = builder.function_box(READS, consumer.function_arn, f"reads it · batch {consumer.batch_size or 1}")
        builder.wire(source, reader, tone="" if consumer.is_enabled else "quiet",
                     messages=arrived if consumer.is_enabled else 0)
    dlq = builder.queues.get(queue.redrive.dlq_arn) if queue.redrive else None
    if dlq is not None:
        target = builder.queue_box(READS, dlq)
        tone = "" if dlq.messages else "quiet"
        builder.wire(source, target, tone=tone, label=f"after {_tries(queue.redrive.max_receives)}",
                     messages=dlq.messages)


def _mark_refused(builder: _RegionBuilder) -> None:
    """
    A box whose policy or key keeps a sender out is 'bad', its line saying who it keeps out.
    """
    for box in builder.boxes.values():
        refused = [builder.boxes[w.source].name for w in builder.wires if w.target == box.key and w.tone == "bad"]
        if refused:
            box.tone, box.detail = "bad", f"keeps {_named(refused)} out"


def _senders_first(overview: Overview) -> list[Topic | Rule]:
    """
    The topics and rules, the ones failing deliveries first, then the busiest.
    """
    def weight(sender: Topic | Rule) -> tuple[int, int, str]:
        if isinstance(sender, Topic):
            numbers = overview.topic_numbers.get(sender.arn)
            return (-(numbers.failed if numbers else 0), -(numbers.published if numbers else 0), sender.name)
        numbers = overview.rule_numbers.get(sender.arn)
        return (-(numbers.failed if numbers else 0), -(numbers.matched if numbers else 0), sender.label)

    senders: list[Topic | Rule] = [*overview.topics, *(r for r in overview.rules if not r.managed_by)]
    return sorted(senders, key=weight)


def _spread(wanted: list[float]) -> list[float]:
    """
    Places in a column as close to `wanted` as they can be, in order, at least one apart and none above 0.
    """
    placed: list[float] = []
    for place in wanted:
        lowest = placed[-1] + 1 if placed else 0.0
        placed.append(max(place, lowest))
    return placed


def _place(builder: _RegionBuilder) -> None:
    """
    The middle column in the order things were reached; each sender beside the middle of what it sends to, each
    reader beside what it reads, then spread so no two overlap.
    """
    middle = [b for b in builder.boxes.values() if b.column == LANDS]
    for row, box in enumerate(middle):
        box.row = float(row)
    for column, linked in ((SENDS, "target"), (READS, "source")):
        boxes = [b for b in builder.boxes.values() if b.column == column]
        wanted = []
        for box in boxes:
            ends = [builder.boxes[getattr(w, linked)].row for w in builder.wires
                    if (w.source if linked == "target" else w.target) == box.key]
            wanted.append(sum(ends) / len(ends) if ends else (wanted[-1] + 1 if wanted else 0.0))
        ordered = sorted(zip(wanted, range(len(boxes))))
        for (_, index), row in zip(ordered, _spread([place for place, _ in ordered])):
            boxes[index].row = row


def _trimmed(builder: _RegionBuilder) -> int:
    """
    At most MOST_PER_COLUMN boxes in a column, the ones with a tone kept first; returns how many were left out.
    """
    left_out = 0
    for column in (SENDS, LANDS, READS):
        boxes = [b for b in builder.boxes.values() if b.column == column]
        if len(boxes) <= MOST_PER_COLUMN:
            continue
        kept = sorted(boxes, key=lambda b: b.tone in ("", "quiet") and not b.is_here)[:MOST_PER_COLUMN]
        for box in boxes:
            if box not in kept:
                del builder.boxes[box.key]
                left_out += 1
    builder.wires = [w for w in builder.wires if w.source in builder.boxes and w.target in builder.boxes]
    return left_out


def _everything(overview: Overview) -> _RegionBuilder:
    """
    Every topic and rule (failing first), every subscriber, target and queue they reach and the queues nothing sends
    to here, then each queue's readers and dead-letter queue, not yet placed.
    """
    builder = _RegionBuilder(overview)
    for sender in _senders_first(overview):
        if isinstance(sender, Topic):
            _add_topic(builder, sender)
        else:
            _add_rule(builder, sender)
    for queue in overview.queues:
        if not queue.is_dlq:
            _add_readers(builder, queue)
    return builder


def _finished(builder: _RegionBuilder) -> RegionMap:
    _mark_refused(builder)
    left_out = _trimmed(builder)
    _place(builder)
    return RegionMap(list(builder.boxes.values()), builder.wires, left_out)


def region_map(overview: Overview) -> RegionMap:
    """
    The region as one map: what sends (failing first), what it lands in, then each queue's readers and dead-letter
    queue. A link a policy or key keeps out is 'bad'.
    """
    return _finished(_everything(overview))


def _add_failed_deliveries(builder: _RegionBuilder, dlq: Queue) -> None:
    """
    A wire to a dead-letter queue from each topic and rule whose failed deliveries it catches, named unless a queue's
    failures land there too and its wire already is.
    """
    overview = builder.overview
    senders = [topic.arn for topic in overview.topics if any(s.dlq_arn == dlq.arn for s in topic.subscriptions)]
    senders += [rule.arn for rule in overview.rules if any(t.dlq_arn == dlq.arn for t in rule.targets)]
    for sender in senders:
        source = f"{SENDS}:{sender}"
        if source not in builder.boxes:
            continue
        target = builder.queue_box(READS, dlq)
        is_named = any(wire.target == target and wire.label for wire in builder.wires)
        numbers = overview.topic_numbers.get(sender) or overview.rule_numbers.get(sender)
        builder.wire(source, target, tone="" if numbers and numbers.failed else "quiet",
                     label="" if is_named else "failed deliveries")


def _reached(wires: list[MapWire], start: set[str], *, downstream: bool) -> set[str]:
    """
    The boxes reached from `start` along the wires, the way messages go or back against it.
    """
    found, looking = set(start), list(start)
    while looking:
        key = looking.pop()
        for wire in wires:
            here, there = (wire.source, wire.target) if downstream else (wire.target, wire.source)
            if here == key and there not in found:
                found.add(there)
                looking.append(there)
    return found


def thing_map(overview: Overview, arn: str) -> RegionMap:
    """
    The part of the region's map about one queue, topic or rule: everything upstream that sends to it and everything
    a message reaches from it (for a dead-letter queue, also the topics and rules whose failed deliveries it
    catches). Its own box is marked `is_here`; empty when the map has nothing named `arn`.
    """
    builder = _everything(overview)
    queue = builder.queues.get(arn)
    if queue is not None:
        _add_failed_deliveries(builder, queue)
    here = {key for key in builder.boxes if key.partition(":")[2] == arn}
    if queue is not None and not here:
        here = {builder.queue_box(READS if queue.is_dlq else LANDS, queue)}
    kept = _reached(builder.wires, here, downstream=True) | _reached(builder.wires, here, downstream=False)
    _mark_refused(builder)
    builder.boxes = {key: box for key, box in builder.boxes.items() if key in kept}
    builder.wires = [w for w in builder.wires if w.source in kept and w.target in kept]
    for key in here:
        builder.boxes[key].is_here = True
    left_out = _trimmed(builder)
    _place(builder)
    return RegionMap(list(builder.boxes.values()), builder.wires, left_out)
