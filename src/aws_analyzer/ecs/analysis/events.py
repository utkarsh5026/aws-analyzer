"""
What a service's events say, pure: each of the lines ECS writes as a kind and a tone, without the '(service ...)' every
one starts with. ECS keeps a service's newest 100.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime

from ..models import ServiceEvent

_WHO = re.compile(r"^\(service [^)]+\)\s*")
_KINDS: tuple[tuple[str, str, str], ...] = (
    (r"unable to consistently start", "failing", "bad"),
    (r"unable to place a task|Capacity is unavailable", "no room", "bad"),
    (r"deployment \S+ (?:deployment )?failed|rolling back", "deployment", "bad"),
    (r"unhealthy|failed (?:ELB|container) health checks", "health", "warn"),
    (r"deployment completed", "deployment", "ok"),
    (r"steady state", "steady", "ok"),
    (r"has started \d+ tasks?", "started", ""),
    (r"has (?:stopped|begun draining)", "stopped", ""),
    (r"\bregistered\b|deregistered", "load balancer", ""),
)


@dataclass
class EventLine:
    """
    One event: when, its kind in a word or two, its tone ('bad', 'warn', 'ok' or '') and what it says.
    """

    time: datetime
    kind: str
    tone: str
    says: str


def event_line(event: ServiceEvent) -> EventLine:
    """
    One event read (see EventLine).
    """
    says = _WHO.sub("", event.message)
    for pattern, kind, tone in _KINDS:
        if re.search(pattern, says, re.IGNORECASE):
            return EventLine(event.time, kind, tone, says)
    return EventLine(event.time, "event", "", says)


def event_lines(events: list[ServiceEvent]) -> list[EventLine]:
    """
    A service's events, newest first.
    """
    return [event_line(event) for event in sorted(events, key=lambda each: each.time, reverse=True)]


def is_short_of_room(events: list[ServiceEvent]) -> EventLine | None:
    """
    The event saying a task couldn't be placed, when nothing newer says the service has settled.
    """
    for line in event_lines(events):
        if line.kind == "steady":
            return None
        if line.kind == "no room":
            return line
    return None
