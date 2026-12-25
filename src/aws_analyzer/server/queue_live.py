"""
One SQS queue followed live, for its page's Right now panel (feeds.py's messaging/queue): each look is a
GetQueueAttributes for the queue and one for its dead-letter queue. Who reads it (ListEventSourceMappings) and how old
its oldest message is (one CloudWatch metric) are read when it starts and again every FACTS_SECONDS, since they change
slowly. Never ReceiveMessage: receiving a message hides it from its readers and counts as a try.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import asdict, replace
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.datasets import json_value
from .._kit.fmt import _utcnow
from ..messaging.analysis.live import LiveFacts, live_story
from ..messaging.models import Queue, QueueSample

LOOKS_KEPT = 180
FACTS_SECONDS = 60.0


def _or_else(read: Callable[[], Any], otherwise: Any) -> Any:
    """
    What a read returns, or `otherwise` when AWS refuses it: the counts still show without it.
    """
    try:
        return read()
    except (ClientError, BotoCoreError):
        return otherwise


class QueueWatch:
    """
    One queue's looks so far, taken by read(): `url` is its address and `core` the MessagingAnalyzer that reads it.
    """

    def __init__(self, core: Any, url: str):
        self.core = core
        self.url = url
        self.looks: list[QueueSample] = []
        self.oldest_s: float | None = None
        self._facts: LiveFacts | None = None
        self._facts_at = 0.0

    def _slow_facts(self, queue: Queue) -> LiveFacts:
        """
        What changes slowly, read again once it's FACTS_SECONDS old. Whose failures it catches is read once.
        """
        now = time.monotonic()
        if self._facts is not None and now - self._facts_at < FACTS_SECONDS:
            return self._facts
        sources = self._facts.sources if self._facts else _or_else(lambda: self.core.sources_of(queue), [])
        readers = _or_else(lambda: self.core.readers_of(queue), None)
        self.oldest_s = _or_else(lambda: self.core.oldest_age(queue), None)
        self._facts = LiveFacts(queue, sources, queue.redrive.dlq_name if queue.redrive else "", readers)
        self._facts_at = now
        return self._facts

    def _dead(self, queue: Queue) -> int | None:
        """
        How many messages its dead-letter queue holds; None without one, or when it can't be read.
        """
        if queue.redrive is None:
            return None
        dlq = _or_else(lambda: self.core.dead_letter_queue(queue), None)
        return dlq.messages if dlq and not dlq.errors else None

    def read(self) -> dict[str, Any]:
        """
        Looks once: the counts now, every look kept (for the chart), what they mean and who reads the queue.
        """
        queue = self.core.read_queue(self.url)
        facts = replace(self._slow_facts(queue), queue=queue)
        look = QueueSample(_utcnow(), queue.visible, queue.in_flight, queue.delayed, self._dead(queue))
        self.looks = [*self.looks, look][-LOOKS_KEPT:]
        return {
            "read_at": json_value(look.at), "queue": queue.name, "visible": look.visible, "in_flight": look.in_flight,
            "delayed": look.delayed, "dead": look.dead, "dead_letter_queue": facts.dlq_name,
            "oldest_s": self.oldest_s if queue.messages else None, "is_catcher": bool(facts.sources),
            "readers": [reader.function for reader in facts.readers or []],
            "story": asdict(live_story(facts, self.looks)), "history": json_value([asdict(s) for s in self.looks]),
        }


def queue_reader(core: Any, named: str) -> Callable[[], dict[str, Any]]:
    """
    The live feed's reader for a queue named by its name or its URL.
    """
    url = named if named.startswith("https://") else core.client.get_queue_url(QueueName=named)["QueueUrl"]
    return QueueWatch(core, url).read
