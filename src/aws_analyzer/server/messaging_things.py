"""
A queue's, topic's or EventBridge rule's own page as data (GET /api/messaging/thing?kind=&name=&days=), worked out from
the region's Overview messaging_pages.py keeps, so opening one after another reads nothing more:

    story      the sentence it opens with, its strip of numbers, the checks it passed, its settings in plain words,
               what's on either side of it and its numbers a day at a time (messaging/analysis/story.py)
    map        everything upstream that sends to it and everything a message reaches from it (region.py's thing_map)
    findings   its own findings, worst first
    let_in     the commands that let in the senders kept out on either side of it
    answers    why something is wrong with it and whether anything is lost (messaging/analysis/answers.py); none when
               nothing is

Nothing here reads a message: receiving one hides it from its readers and counts as a try.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from .._kit.errors import _Hint
from ..messaging.analysis import (
    queue_findings, queue_report_from, rule_findings, rule_report_from, topic_findings,
    topic_report_from,
)
from ..messaging.analysis.answers import thing_answers
from ..messaging.analysis.region import RegionMap, thing_map
from ..messaging.analysis.story import ThingStory, fixes_for, queue_story, rule_story, topic_story
from ..messaging.models import Overview, Queue, Rule, Topic
from .page_parts import LetIn, PageAnswer, PageFinding, let_in_of, page_answers, page_findings

ANY_KIND = "any"
THING_KINDS = ("queue", "topic", "rule")


@dataclass
class RegionRead:
    """
    The region as it was read: the Overview, when, and the notes on what couldn't be read.
    """

    overview: Overview
    read_at: datetime
    notes: list[str]


@dataclass
class ThingPage:
    """
    The page (see the module's docstring): `kind` is 'queue', 'topic' or 'rule', and `name` what addresses call it
    ('shop/order-placed' for a rule on a bus of its own).
    """

    kind: str
    name: str
    arn: str
    region: str
    days: int
    until: date | None
    read_at: datetime
    story: ThingStory
    map: RegionMap
    findings: list[PageFinding]
    let_in: list[LetIn]
    notes: list[str]
    answers: list[PageAnswer] = field(default_factory=list)


def _found(overview: Overview, core: Any, kind: str, name: str) -> Queue | Topic | Rule:
    """
    The thing of that kind (ANY_KIND: whichever has the name) the name, URL, ARN or console link means; a _Hint with
    the closest names when none does.
    """
    if kind == ANY_KIND:
        kind = core.locate(overview, name)[0]
        if kind not in THING_KINDS:
            raise _Hint(f"{name} is an event bus: the Rules tab lists its rules.")
    if kind not in THING_KINDS:
        raise ValueError(f"kind must be one of {', '.join(THING_KINDS)}, not {kind!r}.")
    named = {"queue": [(q.name, q) for q in overview.queues], "topic": [(t.name, t) for t in overview.topics],
             "rule": [(r.label, r) for r in overview.rules]}[kind]
    exact = next((thing for label, thing in named if label == name), None)
    if exact is not None:
        return exact
    found, _, arn = core.locate(overview, name)
    if found != kind:
        raise _Hint(f"{name} is a {found}, not a {kind}.")
    return next(thing for _, thing in named if thing.arn == arn)


def _kind_of(thing: Queue | Topic | Rule) -> str:
    if isinstance(thing, Queue):
        return "queue"
    return "topic" if isinstance(thing, Topic) else "rule"


def _told(overview: Overview, thing: Queue | Topic | Rule,
          prices: dict[str, float]) -> tuple[ThingStory, list[tuple[str, str]]]:
    """
    The thing's story and its findings.
    """
    if isinstance(thing, Queue):
        findings = queue_findings(queue_report_from(overview, thing), prices)
        return queue_story(overview, thing, _warnings(findings), prices), findings
    if isinstance(thing, Topic):
        findings = topic_findings(topic_report_from(overview, thing), prices)
        return topic_story(overview, thing, _warnings(findings), prices), findings
    findings = rule_findings(rule_report_from(overview, thing))
    return rule_story(overview, thing, _warnings(findings)), findings


def _warnings(findings: list[tuple[str, str]]) -> int:
    return sum(1 for level, _ in findings if level == "warn")


def thing_page(read: RegionRead, core: Any, *, kind: str, name: str) -> ThingPage:
    """
    The page of the queue, topic or rule named `name` in a region already read (`core`, the analyzer, holds the
    prices and finds a name).
    """
    overview = read.overview
    thing = _found(overview, core, kind, name)
    story, findings = _told(overview, thing, core.prices)
    return ThingPage(
        kind=_kind_of(thing), name=thing.label if isinstance(thing, Rule) else thing.name, arn=thing.arn, region=overview.region,
        days=overview.days, until=overview.until, read_at=read.read_at, story=story, map=thing_map(overview, thing.arn),
        findings=page_findings(findings), let_in=let_in_of(fixes_for(overview, thing)),
        notes=read.notes, answers=page_answers(thing_answers(overview, thing)),
    )
