"""
How an SQS queue is watched: how many messages wait and how old the oldest is, a minute at a time from CloudWatch, and
the queue's own counts between those minutes (GetQueueAttributes, with its dead-letter queue's), so "empty in 3
minutes" and a message that just failed show within half a minute. Never ReceiveMessage: receiving hides a message
from its readers.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

from ..._kit.errors import _Hint
from ..._kit.fmt import _plural
from ...messaging import Queue, QueueSample, arn_name, backlog_trend, seconds_words
from .kinds import NotFound, WatchKind
from .model import BAD, CHART_MINUTES, OK, QUIET, WARN, Chart, Found, Link, Metric, Reading, Seen
from .waits import Begun, Checked, WaitKind

GROWING_MINUTES = 15
FEWEST_WAITING = 10
GROWN_BY = 1.5
OLD_SECONDS = 300
STUCK_SECONDS = 3600
EXPIRING_SHARE = 0.8
TREND_LOOKS = 10
EMPTY_LOOKS = 2


@dataclass(frozen=True)
class QueueThing:
    """
    What's kept about a watched queue: the queue as it was found, the queues whose failures it receives (it's their
    dead-letter queue), and its own dead-letter queue's address and name.
    """

    queue: Queue
    sources: list[str] = field(default_factory=list)
    dlq_url: str = ""
    dlq_name: str = ""


@dataclass(frozen=True)
class QueueLook:
    """
    The counts at one look: the queue's, and how many messages its dead-letter queue holds (None without one).
    """

    queue: Queue
    dead: int | None = None


def queue_page(name: str) -> str:
    """
    The address of a queue's page.
    """
    return f"#/messaging/@queue/{quote(name, safe='')}"


def _dead_letter_queue(core: Any, queue: Queue) -> tuple[str, str]:
    """
    The address and name of the queue its failed messages go to, ('', '') without one or when it can't be found.
    """
    if queue.redrive is None:
        return "", ""
    name = arn_name(queue.redrive.dlq_arn)
    try:
        return core.queue_url(name), name
    except _Hint:
        return "", ""


def _find(core: Any, name: str) -> Found:
    try:
        url = core.queue_url(name)
    except _Hint as exc:
        raise NotFound(f"There's no queue {name} in {core.region}.") from exc
    queue = core.read_queue(url)
    dlq_url, dlq_name = _dead_letter_queue(core, queue)
    thing = QueueThing(queue, core.sources_of(queue), dlq_url, dlq_name)
    return Found(queue.name, queue.region or core.region or "", thing)


def _metrics(found: Found) -> list[Metric]:
    whose = {"QueueName": found.name}
    metrics = [Metric("waiting", "AWS/SQS", "ApproximateNumberOfMessagesVisible", whose, "Maximum",
                      label="Waiting"),
               Metric("oldest", "AWS/SQS", "ApproximateAgeOfOldestMessage", whose, "Maximum", label="Oldest message",
                      unit="s"),
               Metric("arrived", "AWS/SQS", "NumberOfMessagesSent", whose, label="Arrived")]
    if found.thing.dlq_name:
        metrics.append(Metric("dead", "AWS/SQS", "ApproximateNumberOfMessagesVisible",
                              {"QueueName": found.thing.dlq_name}, "Maximum", label="In its dead-letter queue",
                              is_trouble=True))
    return metrics


def _look(core: Any, found: Found) -> QueueLook:
    queue = core.read_queue(found.thing.queue.url)
    dead = core.read_queue(found.thing.dlq_url).messages if found.thing.dlq_url else None
    return QueueLook(queue, dead)


def _words_and(first: str, *rest: str) -> str:
    return ". ".join(part for part in (first, *rest) if part)


@dataclass(frozen=True)
class _Backlog:
    """
    A queue's backlog now: messages waiting and being processed, the oldest one's age in seconds, how many waited
    GROWING_MINUTES ago, which way it's going, and how many arrived in the last hour.
    """

    waiting: int
    in_flight: int
    oldest: float
    before: float
    per_minute: float
    empty_in: float | None
    arrived: int

    @property
    def is_growing(self) -> bool:
        return self.per_minute > 0 or self.waiting > self.before


def _backlog(seen: Seen) -> _Backlog:
    now: QueueLook = seen.looks[-1][1]
    samples = [QueueSample(at, look.queue.visible, look.queue.in_flight, look.queue.delayed)
               for at, look in seen.looks[-TREND_LOOKS:]]
    trend = backlog_trend(samples)
    waited = seen.series.get("waiting", [])
    before = waited[-GROWING_MINUTES] if len(waited) >= GROWING_MINUTES else None
    return _Backlog(now.queue.visible, now.queue.in_flight, seen.last("oldest") or 0.0,
                    now.queue.visible if before is None else before, trend.per_minute or 0.0,
                    trend.empty_in_s, round(seen.total("arrived")))


def newly_dead(seen: Seen) -> int:
    """
    How many messages reached its dead-letter queue within the last hour: the count now over the fewest there were.
    """
    dead = seen.looks[-1][1].dead
    if dead is None:
        return 0
    earlier = [value for value in seen.series.get("dead", []) if value is not None]
    earlier += [look.dead for _, look in seen.looks if look.dead is not None]
    return max(0, round(dead - min(earlier, default=dead)))


def _judge_dead_letters(seen: Seen, backlog: _Backlog, chart: Chart, links: list[Link]) -> Reading:
    """
    A dead-letter queue's reading: anything in it is a message another queue's reader gave up on.
    """
    sources = ", ".join(seen.found.thing.sources)
    held = backlog.waiting + backlog.in_flight
    if not held:
        return Reading(OK, "Empty", f"No failed messages from {sources}", chart, links)
    age = f"The oldest has been waiting {seconds_words(backlog.oldest)}" if backlog.oldest else ""
    return Reading(BAD, f"{_plural(held, 'failed message')}", _words_and(f"From {sources}", age), chart, links)


def _judge_failures(seen: Seen, chart: Chart, links: list[Link]) -> Reading | None:
    """
    A queue whose readers just gave up on messages.
    """
    new = newly_dead(seen)
    if not new:
        return None
    dlq = seen.found.thing.dlq_name
    return Reading(BAD, f"{_plural(new, 'message')} failed", f"Moved to {dlq} in the last hour", chart,
                   [Link("See the failed ones", queue_page(dlq)), *links])


def _judge_backlog(seen: Seen, backlog: _Backlog, chart: Chart, links: list[Link]) -> Reading | None:
    """
    A queue that falls behind, sits still, or is about to lose messages; None when it keeps up.
    """
    waiting = f"{_plural(backlog.waiting, 'message')} waiting"
    age = f"the oldest for {seconds_words(backlog.oldest)}" if backlog.oldest >= 1 else ""
    detail = ", ".join(part for part in (waiting, age) if part)
    retention = seen.found.thing.queue.retention_s
    if backlog.waiting and retention and backlog.oldest >= EXPIRING_SHARE * retention:
        left = seconds_words(max(0, retention - backlog.oldest))
        return Reading(BAD, "About to lose messages", f"{detail}: SQS deletes it in {left}", chart, links)
    has_grown = backlog.waiting >= FEWEST_WAITING and backlog.waiting >= GROWN_BY * max(backlog.before, 1)
    if has_grown and backlog.is_growing and backlog.oldest >= OLD_SECONDS:
        return Reading(BAD, "Falling behind", _words_and(detail, _rate_words(backlog)), chart, links)
    if backlog.per_minute > 0 and backlog.waiting >= FEWEST_WAITING:
        return Reading(WARN, "Growing", _words_and(detail, _rate_words(backlog)), chart, links)
    if backlog.waiting and backlog.oldest >= STUCK_SECONDS and backlog.empty_in is None:
        return Reading(WARN, "Not moving", detail, chart, links)
    return None


def _rate_words(backlog: _Backlog) -> str:
    if backlog.per_minute <= 0:
        return f"It held {backlog.before:,.0f} {GROWING_MINUTES} minutes ago"
    return f"About {backlog.per_minute:,.0f} more a minute"


def _waiting_line(seen: Seen) -> list[float | None]:
    """
    The messages waiting, a minute at a time, each minute looked at as that look counted it: CloudWatch is a minute or
    two behind, and says nothing at all for a queue nobody has used for hours.
    """
    line = list(seen.series.get("waiting", [])) or [None] * CHART_MINUTES
    for at, look in seen.looks:
        ago = int((seen.now - at).total_seconds() // 60)
        if 0 <= ago < CHART_MINUTES:
            line[-1 - ago] = float(look.queue.visible)
    return line


def judge(seen: Seen, name: str) -> Reading:
    """
    What a queue's counts mean: failed messages first, then a backlog that grows or sits, then how soon it's empty.
    """
    chart = Chart("line", _waiting_line(seen), "messages waiting")
    links = [Link("Open the queue", queue_page(name))]
    if not seen.looks:
        return Reading(QUIET, "Quiet", "Its counts haven't been read yet", chart, links)
    backlog = _backlog(seen)
    if seen.found.thing.sources:
        return _judge_dead_letters(seen, backlog, chart, links)
    trouble = _judge_failures(seen, chart, links) or _judge_backlog(seen, backlog, chart, links)
    if trouble is not None:
        return trouble
    return _keeping_up(seen, backlog, chart, links)


def _keeping_up(seen: Seen, backlog: _Backlog, chart: Chart, links: list[Link]) -> Reading:
    arrived = f"{_plural(backlog.arrived, 'message')} arrived in the last hour"
    dead = seen.looks[-1][1].dead
    old_failures = f"{_plural(dead, 'older failure')} in {seen.found.thing.dlq_name}" if dead else ""
    if backlog.empty_in is not None:
        return Reading(OK, f"Empty in about {seconds_words(backlog.empty_in)}",
                       _words_and(f"{_plural(backlog.waiting, 'message')} waiting", old_failures), chart, links)
    if backlog.waiting:
        return Reading(OK, "Keeping up", _words_and(f"{_plural(backlog.waiting, 'message')} waiting", old_failures),
                       chart, links)
    if not backlog.arrived and not backlog.in_flight:
        return Reading(QUIET, "Empty", _words_and("Nothing arrived in the last hour", old_failures), chart, links)
    return Reading(OK, "Empty", _words_and(arrived, old_failures), chart, links)


def _begin_emptying(core: Any, found: Found, _about: str) -> Begun:
    if not core.read_queue(found.thing.queue.url).messages:
        raise ValueError(f"{found.name} is empty already.")
    return Begun({"empty_looks": 0})


def check_emptied(_core: Any, seen: Seen, state: dict[str, Any]) -> Checked:
    """
    Whether the queue holds nothing: waiting, being processed or delayed. SQS's counts are approximate and can dip to 0
    for a moment, so only EMPTY_LOOKS looks in a row count.
    """
    held = seen.looks[-1][1].queue.messages if seen.looks else None
    if held is None:
        return Checked(state)
    if held:
        empty_in = _backlog(seen).empty_in
        left = f", about {seconds_words(empty_in)} to go" if empty_in else ""
        return Checked({"empty_looks": 0}, f"{_plural(held, 'message')} left{left}")
    looks = state.get("empty_looks", 0) + 1
    if looks < EMPTY_LOOKS:
        return Checked({"empty_looks": looks}, "Looks empty, checking once more")
    return Checked({"empty_looks": looks}, "The queue is empty", is_done=True)


def make_kind() -> WatchKind:
    """
    SQS queues, as Watch reads them.
    """
    return WatchKind(key="queue", service="messaging", title="SQS queue", find=_find, metrics=_metrics,
                     page=queue_page, pages=("messaging/@queue", "messaging/queue_info"), judge=judge, look=_look,
                     waits=(WaitKind("empty", "it's empty", _begin_emptying, check_emptied),))
