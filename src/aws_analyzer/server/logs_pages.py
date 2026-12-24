"""
CloudWatch Logs across the region as data for the web page: the Lines page (GET /api/cloudwatch_logs/lines), the newest
lines of many log groups at once with what keeps failing in them, the Log groups page (.../groups), what each keeps and
costs, and the lines beside one (.../around). The analyzer's reads, then the pure cloudwatch_logs/analysis/ for what
they say.

The region's log groups are listed once and kept for GROUPS_KEPT seconds, with a week of what each was sent, since
that's how the busiest are picked when a search names none. A search itself is never kept: asking again reads again.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _fmt_dt, _utcnow
from ..cloudwatch_logs.analysis import (
    SEARCHED_MOST, FoundLine, LineBucket, Problem, Totals, Verdict, busiest_groups, found_lines, group_findings,
    groups_verdict, line_buckets, line_headline, lines_verdict, monthly_cost, parse_line_query, read_line,
    signature_of, storage_cost, totals_of,
)
from ..cloudwatch_logs.analyzer import ACTIVITY_DAYS, GROUPS_MOST, PERMISSIONS
from ..cloudwatch_logs.helpers import KIND_BY_KEY, function_of, group_kind, short_name
from ..cloudwatch_logs.models import GroupList, GroupRead, LogGroup, LogLine
from .page_parts import PageFinding, page_findings

GROUPS_KEPT = 300.0
LINES_SENT = 600
PROBLEMS_SENT = 12
MESSAGE_MOST = 8_000
PICKED_MOST = 50
STEPS = ("list", "activity")


@dataclass
class LinesAsked:
    """
    What the Lines page asks for: the window (since= / until=, as the analyzer reads them), the words, whether only
    errors, and which log groups: the ones named, else the busiest of a kind ('' for any).
    """

    since: str = "1h"
    until: str = ""
    search: str = ""
    errors_only: bool = False
    kind: str = ""
    groups: list[str] = field(default_factory=list)


@dataclass
class PageLine:
    """
    One line as the page draws it: when, its log group and stream, its level, its one-line summary, the whole message,
    its JSON fields as text, the request it belongs to, with the function whose Logs tab shows that run whole ('' for a
    line no Lambda function wrote), its `shape`, the summary with what varies taken out ('Timeout after <n> s'), which
    lines that say the same share, and its place in the page's problems (None when it's in none of them).
    """

    id: str
    time: datetime
    group: str
    label: str
    stream: str
    level: str
    headline: str
    message: str
    fields: list[tuple[str, str]]
    request_id: str
    function: str
    shape: str = ""
    problem: int | None = None


@dataclass
class PageProblem:
    """
    One repeated error: what it says, the shape its lines share, how often, the groups that wrote it (most first),
    first and last seen among the lines read, and its newest line.
    """

    headline: str
    shape: str
    count: int
    groups: list[tuple[str, int]]
    first: datetime
    last: datetime
    newest: PageLine


@dataclass
class SearchedGroup:
    """
    One log group a search read: what it found, and how far back it's complete (`covered_from`) when it was cut short,
    or in words why it couldn't be read.
    """

    name: str
    label: str
    kind: str
    kind_label: str
    lines: int
    errors: int
    cut_short: bool
    covered_from: datetime | None
    problem: str


@dataclass
class KindCount:
    """
    A kind of log group the region has, and how many of them.
    """

    key: str
    label: str
    count: int


@dataclass
class PageNote:
    level: str
    parts: list[dict[str, Any]]


@dataclass
class LinesPage:
    """
    A search of the region's logs: the answer in a sentence, the numbers, the window in slices, what keeps failing, the
    groups read, and the newest lines (at most LINES_SENT of totals.lines). `known_errors` is the shape of every error
    found, so a live view can tell a new one. `picked_by` says how the groups were
    chosen ('named' or 'busiest'), and `groups_there` how many the region has of that kind.
    """

    region: str
    start: datetime
    end: datetime
    verdict: Verdict
    totals: dict[str, int]
    buckets: list[LineBucket]
    problems: list[PageProblem]
    known_errors: list[str]
    groups: list[SearchedGroup]
    kinds: list[KindCount]
    picked_by: str
    groups_there: int
    lines: list[PageLine]
    words: list[str]
    notes: list[PageNote]
    seconds: float
    read_at: datetime


@dataclass
class ListedGroup:
    """
    One log group's line in the list: what it keeps and for how long, a week of what it was sent (None until read), and
    its cost a month at that pace, with what to do about it.
    """

    name: str
    label: str
    kind: str
    kind_label: str
    stored_bytes: int
    retention_days: int | None
    created: datetime | None
    log_class: str
    is_readable: bool
    lines: float | None
    bytes: float | None
    trend: list[float]
    storage_cost: float
    monthly_cost: float | None
    findings: list[PageFinding]


@dataclass
class GroupsPage:
    """
    The region's log groups as far as `steps` have read them, and what they cost together.
    """

    region: str
    steps: list[str]
    days: int
    verdict: Verdict
    groups: list[ListedGroup]
    kinds: list[KindCount]
    notes: list[PageNote]
    metrics_read: int
    read_cost: float
    read_at: datetime


@dataclass
class AroundPage:
    """
    The lines written to one stream just before and after a moment, oldest first.
    """

    group: str
    stream: str
    at: datetime
    lines: list[PageLine]


def _field_text(value: Any) -> str:
    return value if isinstance(value, str) else str(value)


def page_line(line: LogLine) -> PageLine:
    """
    A log line as the page draws it.
    """
    read = read_line(line.message)
    fields = [(name, _field_text(value)[:MESSAGE_MOST]) for name, value in read.fields.items()]
    headline = line_headline(read.body)
    return PageLine(
        id=line.id or f"{line.group}|{line.stream}|{line.time.isoformat()}", time=line.time, group=line.group,
        label=short_name(line.group), stream=line.stream, level=read.level, headline=headline,
        message=line.message.rstrip()[:MESSAGE_MOST], fields=fields, request_id=read.request_id,
        function=function_of(line.group), shape=signature_of(headline))


def _page_problem(problem: Problem) -> PageProblem:
    groups = sorted(problem.groups.items(), key=lambda item: -item[1])
    return PageProblem(problem.headline, problem.signature, problem.count, groups, problem.first, problem.last,
                       page_line(problem.newest))


def _page_lines(found: list[FoundLine], problems: list[Problem]) -> list[PageLine]:
    """
    The newest lines as the page draws them, each error with its problem's place in the list.
    """
    places = {problem.signature: place for place, problem in enumerate(problems)}
    lines = []
    for each in found[:LINES_SENT]:
        line = page_line(each.line)
        line.problem = places.get(line.shape) if each.is_error else None
        lines.append(line)
    return lines


def _read_problem(code: str) -> str:
    if not code:
        return ""
    if code == "ResourceNotFoundException":
        return "There's no log group of this name in the region."
    return f"Couldn't read it: {_why(code, PERMISSIONS['lines'])}"


def _searched_group(read: GroupRead, errors: int) -> SearchedGroup:
    kind = group_kind(read.group)
    return SearchedGroup(read.group, short_name(read.group), kind.key, kind.label, len(read.lines), errors,
                         read.cut_short, read.covered_from, _read_problem(read.error))


def _searched_groups(reads: list[GroupRead], found: list[FoundLine]) -> list[SearchedGroup]:
    errors = Counter(each.line.group for each in found if each.is_error)
    groups = [_searched_group(read, errors[read.group]) for read in reads]
    return sorted(groups, key=lambda group: (-group.errors, -group.lines, group.label))


def _numbers(totals: Totals) -> dict[str, int]:
    return {"lines": totals.lines, "errors": totals.errors, "searched": totals.searched, "holding": totals.holding,
            "cut_short": totals.cut_short, "failed": totals.failed, "problems": len(totals.problems)}


def _kind_counts(groups: list[LogGroup]) -> list[KindCount]:
    counts = Counter(group.kind.key for group in groups)
    return [KindCount(key, KIND_BY_KEY[key].label, count) for key, count in counts.most_common()]


def _note(level: str, message: str) -> PageNote:
    return PageNote(level, _prose_parts(message))


def _listing_notes(listing: GroupList) -> list[PageNote]:
    """
    What the list of log groups is missing: more than are listed, or CloudWatch's numbers refused.
    """
    notes = []
    if listing.cut_short:
        notes.append(_note("info", f"This region has more than {GROUPS_MOST:,} log groups; the first {GROUPS_MOST:,} by "
                                   "name are here. Name any other to search it."))
    refused = listing.errors.get("activity")
    if refused:
        notes.append(_note("warn", f"Couldn't tell which log groups are busy ({_why(refused, PERMISSIONS['activity'])}), "
                                   "so the ones that keep the most are searched first, and costs are storage only."))
    return notes


@dataclass
class _Kept:
    listing: GroupList
    steps: list[str]
    seconds_at: float
    read_at: datetime
    metrics_read: int = 0


class LogsPages:
    """
    The logs pages of one server: `core` gives the analyzer when a page is asked for.
    """

    def __init__(self, core: Callable[[], Any]):
        self._core = core
        self._kept: _Kept | None = None
        self._lock = threading.Lock()

    def _listed(self, core: Any, *, step: str, refresh: bool = False) -> _Kept:
        """
        The region's log groups read up to `step`, once for everyone who asks meanwhile.
        """
        with self._lock:
            kept = self._kept
            if kept is None or refresh or time.monotonic() - kept.seconds_at >= GROUPS_KEPT:
                kept = self._kept = _Kept(core.groups(), ["list"], time.monotonic(), _utcnow())
            if step == "activity" and step not in kept.steps:
                before = core.metrics_read
                core.add_activity(kept.listing)
                kept.metrics_read = core.metrics_read - before
                kept.steps.append(step)
            return kept

    def groups(self, *, step: str = "list", refresh: bool = False) -> GroupsPage:
        """
        The Log groups page as far as `step` ('list', then 'activity'). ValueError for a step there isn't.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        core = self._core()
        kept = self._listed(core, step=step, refresh=refresh)
        groups = kept.listing.groups
        return GroupsPage(
            region=core.region, steps=list(kept.steps), days=ACTIVITY_DAYS,
            verdict=groups_verdict(groups, core.prices), groups=[_listed_group(each, core.prices) for each in groups],
            kinds=_kind_counts(groups), notes=_listing_notes(kept.listing), metrics_read=kept.metrics_read,
            read_cost=kept.metrics_read * core.prices["metric_read"], read_at=kept.read_at)

    def picked(self, core: Any, kind: str, names: list[str], *, most: int = SEARCHED_MOST) -> list[LogGroup]:
        """
        The log groups to read: the ones named, else the busiest `most` of a kind, for which CloudWatch is asked how
        busy each is (a read it bills). ValueError for a kind there isn't or too many names.
        """
        if kind and kind not in KIND_BY_KEY:
            raise ValueError(f"kind= is one of {', '.join(KIND_BY_KEY)}; got {kind!r}")
        if len(names) > PICKED_MOST:
            raise ValueError(f"Pick at most {PICKED_MOST} log groups at a time; got {len(names)}.")
        listing = self._listed(core, step="list" if names else "activity").listing
        by_name = {group.name: group for group in listing.groups}
        if names:
            return [by_name.get(name) or LogGroup(name) for name in names]
        return busiest_groups([group for group in listing.groups if kind in ("", group.kind.key)], most=most)

    def lines(self, asked: LinesAsked) -> LinesPage:
        """
        The Lines page: the groups picked, read side by side, and what their lines say together.
        """
        core, started = self._core(), time.monotonic()
        start, end = core.time_range(asked.since, asked.until or None)
        groups = self.picked(core, asked.kind, asked.groups)
        reads = core.read_lines(groups, start, end, search=asked.search, errors_only=asked.errors_only)
        found = found_lines(reads)
        query, totals = parse_line_query(asked.search), totals_of(reads, found)
        problems = totals.problems[:PROBLEMS_SENT]
        listing = self._listed(core, step="list" if asked.groups else "activity").listing
        return LinesPage(
            region=core.region, start=start, end=end,
            verdict=lines_verdict(query, totals, errors_only=asked.errors_only), totals=_numbers(totals),
            buckets=line_buckets(found, start, end),
            problems=[_page_problem(problem) for problem in problems],
            known_errors=[problem.signature for problem in totals.problems],
            groups=_searched_groups(reads, found), kinds=_kind_counts(listing.groups),
            picked_by="named" if asked.groups else "busiest",
            groups_there=sum(asked.kind in ("", group.kind.key) for group in listing.groups),
            lines=_page_lines(found, problems), words=query.words,
            notes=_listing_notes(listing), seconds=time.monotonic() - started, read_at=_utcnow())

    def around(self, group: str, stream: str, at: str) -> AroundPage:
        """
        The lines beside one in its stream. ValueError when `at` isn't a time.
        """
        try:
            moment = datetime.fromisoformat(at.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError(f"at= is a time like {_fmt_dt(_utcnow())}; got {at!r}") from exc
        lines = self._core().lines_around(group, stream, moment)
        return AroundPage(group, stream, moment, [page_line(line) for line in lines])


def _listed_group(group: LogGroup, prices: dict[str, float]) -> ListedGroup:
    return ListedGroup(
        name=group.name, label=group.label, kind=group.kind.key, kind_label=group.kind.label,
        stored_bytes=group.stored_bytes, retention_days=group.retention_days, created=group.created,
        log_class=group.log_class, is_readable=group.is_readable, lines=group.lines, bytes=group.bytes,
        trend=[day.lines for day in group.daily or []], storage_cost=storage_cost(group, prices),
        monthly_cost=monthly_cost(group, prices), findings=page_findings(group_findings(group, prices)))
