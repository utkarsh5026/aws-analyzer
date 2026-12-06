"""
SQS, SNS and EventBridge's page as data (GET /api/messaging/overview?days=), read once with MessagingAnalyzer.overview()
and turned into what the page draws with the pure analysis in messaging/analysis/:

    verdict      one sentence on whether messages get where they're going, the numbers behind it and its tone
                 (region.py's region_verdict)
    numbers      the strip: messages that arrived (and a line a day), deliveries that failed, messages in dead-letter
                 queues and how long until the oldest goes, messages nobody reads, the cost a month
    map          the region as boxes in three columns and the wires between them (region_map)
    findings     overview_findings, worst first; `passing`, the checks it passed (passing_checks)
    let_in       the senders a queue's or function's policy keeps out, with the command that lets them in
    dead_letters every dead-letter queue, how old its oldest message is and how long until it's deleted
    waiting      the queues with messages waiting, the fullest first
    cost         what each queue and topic costs a month, the dearest first
    tables       the Queues, Topics, Rules and Dead letters tabs, as report blocks the page draws

What it read is kept for OVERVIEW_KEPT seconds, so moving between the page's tabs reads nothing. Nothing here writes to
AWS: every fix is a command to copy.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .._kit.blockjson import _report_json
from .._kit.blocks import _Findings, _Note
from .._kit.fmt import _utcnow
from .._kit.themes import _theme_name
from ..messaging.analysis import (
    access_fixes, dead_letters_from, dlq_holding, dlq_too_short, move_back_command, overview_findings,
    queue_monthly, topic_monthly,
)
from ..messaging.analysis.region import (
    RegionMap, RegionVerdict, failed_deliveries, passing_checks, region_map, region_verdict, time_left,
    unread_queues,
)
from ..messaging.models import Overview
from ..messaging.style import _LOOK
from ..messaging.view.messaging_view import _CANT_PEEK
from ..messaging.view.tables import dead_letters_table, queues_table, rules_table, topics_table
from .page_parts import PageFinding, page_findings
from .runner import ReportRunner

SERVICE = "messaging"
OVERVIEW_KEPT = 120
MOST_DAYS = 90
TABLE_ROWS = 500
MOST_COST_PARTS = 4


@dataclass
class DayCount:
    """
    One UTC day and how many messages arrived in the region's queues that day.
    """

    day: datetime
    arrived: int


@dataclass
class RegionNumbers:
    """
    The strip's numbers: how many queues, topics and rules; messages that arrived in queues in the window (and a day
    at a time); deliveries SNS and EventBridge gave up on, of how many tried (`attempted`, None when CloudWatch
    couldn't be read); messages in dead-letter queues and seconds until the oldest is deleted; messages waiting with
    no reader and the fullest such queue.
    """

    queues: int
    topics: int
    rules: int
    arrived: int
    daily: list[DayCount]
    failed: int | None
    attempted: int | None
    dead: int
    dead_left_s: float | None
    unread: int
    unread_queue: str


@dataclass
class LetIn:
    """
    A receiver whose policy keeps senders out: who it keeps out, what it is, the command that lets them in, and what
    else keeps them out (a queue's key).
    """

    senders: str
    receiver: str
    receiver_kind: str
    command: str
    note: str


@dataclass
class DeadLetterRow:
    """
    One dead-letter queue: how many failed messages it holds, how old the oldest is, how long they're kept and until
    the oldest goes (seconds; None when its age wasn't read), what it catches failures from, and the command that moves
    them back.
    """

    name: str
    messages: int
    oldest_s: float | None
    kept_s: int
    left_s: float | None
    catches: list[str]
    move_back: str


@dataclass
class WaitingRow:
    """
    A queue with messages waiting: how many, how many are being worked on, how old the oldest is, and whether
    anything reads it.
    """

    name: str
    waiting: int
    in_flight: int
    oldest_s: float | None
    has_reader: bool
    is_dlq: bool


@dataclass
class CostPart:
    """
    What one queue or topic costs a month, at list prices.
    """

    label: str
    monthly: float


@dataclass
class MessagingPage:
    """
    The page (see the module's docstring).
    """

    region: str
    days: int
    read_at: datetime
    verdict: RegionVerdict
    numbers: RegionNumbers
    map: RegionMap
    findings: list[PageFinding]
    passing: list[str]
    let_in: list[LetIn]
    dead_letters: list[DeadLetterRow]
    waiting: list[WaitingRow]
    cost: list[CostPart]
    monthly: float | None
    notes: list[str]
    errors: dict[str, str]
    tables: dict[str, dict[str, Any]]


def _daily(overview: Overview) -> list[DayCount]:
    by_day: dict[datetime, int] = {}
    for numbers in overview.queue_numbers.values():
        for day, sent, _ in numbers.daily:
            by_day[day] = by_day.get(day, 0) + sent
    return [DayCount(day, by_day[day]) for day in sorted(by_day)]


def _attempted(overview: Overview) -> int | None:
    if "metrics" in overview.errors:
        return None
    tried = sum(n.delivered + n.failed for n in overview.topic_numbers.values())
    return tried + sum(n.invocations for n in overview.rule_numbers.values())


def region_numbers(overview: Overview) -> RegionNumbers:
    """
    The strip's numbers, from the Overview already read.
    """
    dead = [q for q in overview.queues if q.is_dlq and q.messages]
    lefts = [left for left in (time_left(overview, q) for q in dead) if left is not None]
    unread = sorted(unread_queues(overview), key=lambda q: -q.visible)
    has_numbers = "metrics" not in overview.errors
    return RegionNumbers(
        queues=len(overview.queues), topics=len(overview.topics),
        rules=len([r for r in overview.rules if not r.managed_by]),
        arrived=sum(n.sent for n in overview.queue_numbers.values()), daily=_daily(overview),
        failed=failed_deliveries(overview) if has_numbers else None, attempted=_attempted(overview),
        dead=sum(q.messages for q in dead), dead_left_s=min(lefts) if lefts else None,
        unread=sum(q.visible for q in unread), unread_queue=unread[0].name if unread else "",
    )


def _dead_rows(overview: Overview) -> list[DeadLetterRow]:
    rows = []
    for dead in dead_letters_from(overview):
        queue, numbers = dead.queue, dead.numbers
        rows.append(DeadLetterRow(queue.name, queue.messages, numbers.oldest_now_s if numbers else None,
                                  queue.retention_s, time_left(overview, queue), dead.catches,
                                  move_back_command(queue.arn)))
    return rows


def _waiting_rows(overview: Overview) -> list[WaitingRow]:
    waiting = sorted((q for q in overview.queues if q.messages), key=lambda q: (-q.messages, q.name))
    rows = []
    for queue in waiting:
        numbers = overview.queue_numbers.get(queue.arn)
        rows.append(WaitingRow(queue.name, queue.messages, queue.in_flight, numbers.oldest_now_s if numbers else None,
                               bool(queue.consumers), queue.is_dlq))
    return rows


def _cost(overview: Overview, prices: dict[str, float]) -> tuple[list[CostPart], float | None]:
    """
    The dearest queues and topics, the rest as one part, and the whole; None when nothing could be priced.
    """
    parts = []
    for queue in overview.queues:
        monthly = queue_monthly(queue, overview.queue_numbers.get(queue.arn), overview.days, prices)
        if monthly is not None:
            parts.append(CostPart(queue.name, monthly))
    for topic in overview.topics:
        monthly = topic_monthly(topic, overview.topic_numbers.get(topic.arn), overview.days, prices)
        if monthly is not None:
            parts.append(CostPart(topic.name, monthly))
    if not parts:
        return [], None
    parts.sort(key=lambda part: -part.monthly)
    whole = sum(part.monthly for part in parts)
    shown, rest = parts[:MOST_COST_PARTS - 1], parts[MOST_COST_PARTS - 1:]
    if len(rest) == 1:
        shown += rest
    elif rest:
        shown.append(CostPart(f"the other {len(rest)}", sum(part.monthly for part in rest)))
    return shown, whole


def _notes(overview: Overview, core: Any) -> list[str]:
    notes = [f"The {part} couldn't be read ({code}), so the page leaves them out: README lists the read-only "
             "permissions." for part, code in overview.errors.items()]
    if overview.cut_short:
        notes.append(f"Read the first {core.limit:,} {' and '.join(overview.cut_short)} only.")
    return notes


def _tables(overview: Overview, prices: dict[str, float]) -> dict[str, dict[str, Any]]:
    """
    The Queues, Topics, Rules and Dead letters tabs, each as report blocks (the tables the notebook's reports show).
    """
    def report(blocks: list[Any]) -> dict[str, Any]:
        return _report_json(blocks, TABLE_ROWS, _LOOK, theme=_theme_name())

    dead = dead_letters_from(overview)
    queues = {q.arn: q for q in overview.queues}
    dead_findings = [dlq_holding(d.queue, d.numbers) for d in dead]
    dead_findings += [dlq_too_short(q, queues.get(q.redrive.dlq_arn)) for q in overview.queues if q.redrive]
    dead_blocks: list[Any] = [_Findings([f for f in dead_findings if f], empty="Every dead-letter queue is empty.")]
    if dead:
        dead_blocks.append(dead_letters_table(dead))
    dead_blocks.append(_Note(_CANT_PEEK))
    rules = [r for r in overview.rules if not r.managed_by]
    return {
        "queues": report([queues_table(overview, prices)] if overview.queues else [_Note("No queues here.")]),
        "topics": report([topics_table(overview, prices)] if overview.topics else [_Note("No topics here.")]),
        "rules": report([rules_table(overview)] if rules else [_Note("No EventBridge rules here.")]),
        "dead": report(dead_blocks),
    }


def messaging_page(overview: Overview, core: Any, read_at: datetime) -> MessagingPage:
    """
    The page, from an Overview already read (pure but for the prices and limit `core`, the analyzer, holds).
    """
    prices = core.prices
    findings = overview_findings(overview, prices)
    warnings = sum(1 for level, _ in findings if level == "warn")
    blocked = access_fixes(topics=overview.topics, rules=overview.rules, queues={q.arn: q for q in overview.queues},
                           functions=overview.functions)
    cost, monthly = _cost(overview, prices)
    return MessagingPage(
        region=overview.region, days=overview.days, read_at=read_at,
        verdict=region_verdict(overview, warnings), numbers=region_numbers(overview), map=region_map(overview),
        findings=page_findings(findings), passing=passing_checks(overview),
        let_in=[LetIn(b.sender, b.receiver, b.receiver_kind, b.command, b.note) for b in blocked],
        dead_letters=_dead_rows(overview), waiting=_waiting_rows(overview), cost=cost, monthly=monthly,
        notes=_notes(overview, core), errors=dict(overview.errors), tables=_tables(overview, prices),
    )


@dataclass
class _Kept:
    page: MessagingPage
    read_at: float


class MessagingPages:
    """
    The page's reads, on the service's analyzer (ReportRunner.core): each window's page kept for OVERVIEW_KEPT
    seconds, one read at a time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[int, _Kept] = {}
        self._lock = threading.Lock()

    def overview_page(self, *, days: int = 7, refresh: bool = False) -> MessagingPage:
        """
        The page for the last `days` days (1 to MOST_DAYS), from what's kept unless it's older than OVERVIEW_KEPT or
        `refresh`.
        """
        if not 1 <= days <= MOST_DAYS:
            raise ValueError(f"days must be from 1 to {MOST_DAYS}, not {days}.")
        with self._lock:
            kept = self._kept.get(days)
            if kept is not None and not refresh and time.monotonic() - kept.read_at < OVERVIEW_KEPT:
                return kept.page
            core = self.runner.core(SERVICE)
            page = messaging_page(core.overview(days=days), core, _utcnow())
            self._kept[days] = _Kept(page, time.monotonic())
            return page
