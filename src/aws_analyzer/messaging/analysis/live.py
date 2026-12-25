"""
What a queue is doing right now, from the looks its page's live panel takes every few seconds: messages just failed,
nothing takes them, the backlog grows, drains (and when it's empty), or holds. SQS's counts are approximate and settle
within a minute, so a direction is only named once the looks cover SETTLING_SECONDS. Pure: no AWS calls.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from itertools import combinations
from statistics import median

from ..._kit.fmt import _plural
from ..helpers import agree, seconds_words
from ..models import Consumer, Queue, QueueSample
from .trend import MINUTE, STEADY_PER_MINUTE


TREND_SECONDS = 120

SETTLING_SECONDS = 20

IDLE_SECONDS = 30

STEADY_SHARE = 0.001


@dataclass(frozen=True)
class LiveFacts:
    """
    What's known about a watched queue besides its counts: the queues whose failures it catches (`sources`), its own
    dead-letter queue's name, and the Lambda functions that read it (None when they couldn't be read).
    """

    queue: Queue
    sources: list[str]
    dlq_name: str = ""
    readers: list[Consumer] | None = None


@dataclass(frozen=True)
class LiveStory:
    """
    The live panel's sentence, the detail under it and its tone ('bad', 'warn', 'ok' or ''), with how many messages
    reached the dead-letter queue over the looks kept, the change in messages waiting a minute (None before it's known)
    and in how many seconds the queue is empty at that rate (None unless it's draining).
    """

    headline: str
    detail: str
    tone: str
    failed: int = 0
    per_minute: float | None = None
    empty_in_s: float | None = None


def _seconds_covered(samples: list[QueueSample]) -> float:
    return (samples[-1].at - samples[0].at).total_seconds() if samples else 0.0


def recent_looks(samples: list[QueueSample]) -> list[QueueSample]:
    """
    The looks of the last TREND_SECONDS: a backlog that grew ten minutes ago and drains now is draining.
    """
    if not samples:
        return []
    since = samples[-1].at - timedelta(seconds=TREND_SECONDS)
    return [sample for sample in samples if sample.at >= since]


def rate_per_minute(looks: list[QueueSample]) -> float:
    """
    How many more messages wait each minute (negative while it drains): the median of the rates between every two
    looks, so a batch that lands at once counts as one jump and the draining after it still reads as draining.
    """
    rates = [(later.visible - earlier.visible) * MINUTE / (later.at - earlier.at).total_seconds()
             for earlier, later in combinations(looks, 2) if later.at > earlier.at]
    return median(rates) if rates else 0.0


def failed_since_first(samples: list[QueueSample]) -> int:
    """
    How many more messages the dead-letter queue holds now than at its lowest over the looks.
    """
    dead = [sample.dead for sample in samples if sample.dead is not None]
    return dead[-1] - min(dead) if dead else 0


def _joined(names: list[str]) -> str:
    return " and ".join([", ".join(names[:-1]), names[-1]]) if len(names) > 1 else "".join(names)


def _is_idle(looks: list[QueueSample]) -> bool:
    """
    Whether messages waited at every look for IDLE_SECONDS or more and none was being worked on.
    """
    return _seconds_covered(looks) >= IDLE_SECONDS and all(s.visible and not s.in_flight for s in looks)


def _why_idle(facts: LiveFacts) -> str:
    """
    What to check when nobody takes a queue's messages.
    """
    if facts.readers is None:
        return "Check that what reads it is running."
    if not facts.readers:
        return "No Lambda function reads it: if a server or a container should, check that it's running."
    off = [reader.function for reader in facts.readers if not reader.is_enabled]
    if len(off) == len(facts.readers):
        return f"{_joined(off)} should read it, but {agree(len(off), 'its trigger is', 'their triggers are')} off."
    names = _joined([reader.function for reader in facts.readers if reader.is_enabled])
    return f"{names} should be reading it: look at its errors, its throttles and its concurrency limit."


def _catcher_story(facts: LiveFacts, samples: list[QueueSample]) -> LiveStory:
    """
    A dead-letter queue: what waits in it is expected to wait, so only a change says something.
    """
    first, last = samples[0], samples[-1]
    held = last.visible + last.in_flight + last.delayed
    change = held - (first.visible + first.in_flight + first.delayed)
    span = seconds_words(_seconds_covered(samples))
    if change > 0:
        return LiveStory(f"{_plural(change, 'more message')} just failed",
                         f"From {_joined(facts.sources)}, in the last {span}. It holds {held:,} now.", "bad")
    if change < 0:
        return LiveStory(f"{_plural(-change, 'message')} left it", f"In the last {span}. It holds {held:,} now.", "ok")
    if not held:
        return LiveStory("Empty: nothing has failed", f"It catches what fails in {_joined(facts.sources)}.", "ok")
    return LiveStory("Nothing new has failed", f"It holds {held:,}, the same as when this started looking.", "")


def _backlog_story(facts: LiveFacts, looks: list[QueueSample]) -> LiveStory:
    """
    An ordinary queue whose looks cover SETTLING_SECONDS: idle, growing, draining, level or empty.
    """
    last = looks[-1]
    waiting = f"{_plural(last.visible, 'message')} {agree(last.visible, 'waits', 'wait')}"
    working = f"{last.in_flight:,} {agree(last.in_flight, 'is', 'are')} being worked on"
    per_minute = rate_per_minute(looks)
    steady = max(STEADY_PER_MINUTE, STEADY_SHARE * last.visible)
    if not last.visible:
        coming = f"{_plural(last.delayed, 'delayed message')} still to come. " if last.delayed else ""
        return LiveStory("Nothing waits", f"{coming}{working if last.in_flight else 'None is being worked on'}.", "ok")
    if per_minute <= -steady:
        empty_in = last.visible / -per_minute * MINUTE
        return LiveStory(f"Draining: empty in about {seconds_words(empty_in)}",
                         f"{-per_minute:,.0f} fewer a minute. {waiting}, {working}.", "ok",
                         per_minute=per_minute, empty_in_s=empty_in)
    if _is_idle(looks):
        return LiveStory("Nothing is taking its messages", f"{waiting}, and none was being worked on for "
                         f"{seconds_words(_seconds_covered(looks))}. {_why_idle(facts)}", "warn")
    if per_minute >= steady:
        return LiveStory(f"Growing by {per_minute:,.0f} a minute", f"Messages come in faster than they're handled. "
                         f"{waiting}, {working}.", "warn", per_minute=per_minute)
    return LiveStory("Holding level", f"Messages are handled about as fast as they come in. {waiting}, {working}.", "",
                     per_minute=per_minute)


def live_story(facts: LiveFacts, samples: list[QueueSample]) -> LiveStory:
    """
    What a queue is doing right now, from its looks (at least one, oldest first): messages that just failed come
    first, then which way the backlog goes.
    """
    if facts.sources:
        return _catcher_story(facts, samples)
    failed = failed_since_first(samples)
    if failed > 0:
        span = seconds_words(_seconds_covered(samples))
        return LiveStory(f"{_plural(failed, 'message')} just failed", f"Moved to {facts.dlq_name} in the last {span}, "
                         f"after the last try. {samples[-1].visible:,} still "
                         f"{agree(samples[-1].visible, 'waits', 'wait')}.", "bad", failed)
    looks = recent_looks(samples)
    last = looks[-1]
    if last.visible and _seconds_covered(looks) < SETTLING_SECONDS:
        return LiveStory(f"{_plural(last.visible, 'message')} {agree(last.visible, 'waits', 'wait')}",
                         f"Which way it's going shows after about {SETTLING_SECONDS} seconds of looking.", "")
    return _backlog_story(facts, looks)
