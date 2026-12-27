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
from datetime import date, datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _fmt_dt, _utcnow
from ..cloudwatch_logs.analysis.answers import groups_answers, lines_answers
from ..cloudwatch_logs.analysis import (
    SEARCHED_MOST, Facet, FoundLine, LineBucket, LineKind, Totals, Verdict, busiest_groups, counts_over, found_lines,
    group_findings, group_problems, groups_verdict, kind_key, kind_state, line_buckets, line_facets, line_headline,
    line_kinds, lines_verdict, monthly_cost, parse_line_query, read_line, signature_of, storage_cost, totals_of,
)
from ..cloudwatch_logs.analyzer import ACTIVITY_DAYS, GROUPS_MOST, LONGEST_DAYS, PERMISSIONS
from ..cloudwatch_logs.analysis.lines import field_text
from ..cloudwatch_logs.helpers import KIND_BY_KEY, function_of, group_kind, short_name
from ..cloudwatch_logs.models import GroupList, GroupRead, LogGroup, LogLine
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings

GROUPS_KEPT = 300.0
LINES_SENT = 600
PROBLEMS_SENT = 12
PATTERNS_SENT = 60
OLDER_ERRORS, OLDER_LINES = 20, 5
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
    line no Lambda function wrote), the kind of line it is (`pattern`, a PagePattern's key), and its place in the page's
    problems (None when it's in none of them).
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
    pattern: str = ""
    problem: int | None = None


@dataclass
class PagePattern:
    """
    Lines that say the same thing: the headline as last written, the text they share (`signature`, with <n>, <id> and
    <time> where they differ), their level, how many, the groups that wrote them (most first), first and last seen
    among the lines read, how many in each of the page's slices of time, and whether they were still being written as
    the window ended ('going', 'stopped' or 'once').
    """

    key: str
    headline: str
    signature: str
    level: str
    count: int
    groups: list[tuple[str, int]]
    first: datetime
    last: datetime
    counts: list[int]
    state: str


@dataclass
class PageProblem(PagePattern):
    """
    One repeated error, with its newest line.
    """

    newest: PageLine | None = None


@dataclass
class SearchedGroup:
    """
    One log group a search read: what it found, and how far back it's complete (`covered_from`) when it was cut short,
    or in words why it couldn't be read. `has_every_error` when its errors were all read even so.
    """

    name: str
    label: str
    kind: str
    kind_label: str
    lines: int
    errors: int
    cut_short: bool
    covered_from: datetime | None
    has_every_error: bool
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
    groups read, and the newest lines (at most LINES_SENT of totals.lines). `older` holds a few lines of each problem
    and kind of line from further back, for when only those are looked at; `patterns` is every kind of line found, the
    most repeated first, and `patterns_there` how many there are. `picked_by` says how the groups were chosen ('named'
    or 'busiest'), and `groups_there` how many the region has of that kind.
    """

    region: str
    start: datetime
    end: datetime
    verdict: Verdict
    answers: list[PageAnswer]
    totals: dict[str, int]
    buckets: list[LineBucket]
    problems: list[PageProblem]
    groups: list[SearchedGroup]
    kinds: list[KindCount]
    picked_by: str
    groups_there: int
    lines: list[PageLine]
    older: list[PageLine]
    patterns: list[PagePattern]
    patterns_there: int
    facets: list[Facet]
    words: list[str]
    notes: list[PageNote]
    seconds: float
    read_at: datetime


@dataclass
class EarlierPage:
    """
    The errors of the same length of time just before a search's window: how often each kind (a PagePattern's key) was
    logged, and whether every one was read (`is_whole`), without which a kind that's missing can't be called new.
    """

    start: datetime
    end: datetime
    counts: dict[str, int]
    is_whole: bool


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
    until: date | None
    verdict: Verdict
    answers: list[PageAnswer]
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


def page_line(line: LogLine) -> PageLine:
    """
    A log line as the page draws it.
    """
    read = read_line(line.message)
    fields = [(name, field_text(value)[:MESSAGE_MOST]) for name, value in read.fields.items()]
    headline = line_headline(read.body)
    return PageLine(
        id=line.id or f"{line.group}|{line.stream}|{line.time.isoformat()}", time=line.time, group=line.group,
        label=short_name(line.group), stream=line.stream, level=read.level, headline=headline,
        message=line.message.rstrip()[:MESSAGE_MOST], fields=fields, request_id=read.request_id,
        function=function_of(line.group), pattern=kind_key(read.level, signature_of(headline)))


def _page_pattern(kind: LineKind, start: datetime, end: datetime) -> PagePattern:
    groups = sorted(kind.groups.items(), key=lambda item: -item[1])
    return PagePattern(kind.key, kind.headline, kind.signature, kind.level, kind.count, groups, kind.first, kind.last,
                       counts_over(kind.times, start, end), kind_state(kind, start, end))


def _page_problem(kind: LineKind, start: datetime, end: datetime) -> PageProblem:
    return PageProblem(**vars(_page_pattern(kind, start, end)), newest=page_line(kind.newest))


def _page_lines(found: list[FoundLine], problems: list[LineKind]) -> tuple[list[PageLine], list[PageLine]]:
    """
    The newest lines as the page draws them, each error with its problem's place in the list, and from the ones that
    don't fit, the newest few of each kind of line.
    """
    places = {problem.key: place for place, problem in enumerate(problems)}
    lines = [page_line(each.line) for each in found[:LINES_SENT]]
    older, held = [], Counter(line.pattern for line in lines)
    for each in found[LINES_SENT:]:
        key = kind_key(each.read.level, signature_of(line_headline(each.read.body)))
        if held[key] < (OLDER_ERRORS if each.is_error else OLDER_LINES):
            held[key] += 1
            older.append(page_line(each.line))
    for line in (*lines, *older):
        line.problem = places.get(line.pattern)
    return lines, older


def _read_problem(code: str) -> str:
    if not code:
        return ""
    if code == "ResourceNotFoundException":
        return "There's no log group of this name in the region."
    return f"Couldn't read it: {_why(code, PERMISSIONS['lines'])}"


def _searched_group(read: GroupRead, errors: int) -> SearchedGroup:
    kind = group_kind(read.group)
    lines = len(read.lines) + len(read.older_errors)
    return SearchedGroup(read.group, short_name(read.group), kind.key, kind.label, lines, errors,
                         read.cut_short, read.covered_from, not read.errors_cut_short, _read_problem(read.error))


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
        self._reads: WindowReads[_Kept] = WindowReads(GROUPS_KEPT)
        self._lock = threading.Lock()

    def _listed(self, core: Any, *, step: str, refresh: bool = False,
                window: ListWindow = ListWindow(ACTIVITY_DAYS)) -> _Kept:
        """
        The region's log groups read up to `step`, how busy each was in `window`, once for everyone who asks meanwhile.
        """
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            if kept is None:
                kept = self._reads.keep(window, _Kept(core.groups(), ["list"], time.monotonic(), _utcnow()))
            if step == "activity" and step not in kept.steps:
                before = core.metrics_read
                core.add_activity(kept.listing, days=window.days, until=window.until)
                kept.metrics_read = core.metrics_read - before
                kept.steps.append(step)
            return kept

    def groups(self, *, step: str = "list", refresh: bool = False, days: int = ACTIVITY_DAYS,
               until: date | None = None) -> GroupsPage:
        """
        The Log groups page as far as `step` ('list', then 'activity'), what each was sent in the last `days` or in
        those up to the day `until`. ValueError for a step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        core = self._core()
        kept = self._listed(core, step=step, refresh=refresh, window=window)
        groups = kept.listing.groups
        return GroupsPage(
            region=core.region, steps=list(kept.steps), days=days, until=until,
            verdict=groups_verdict(groups, core.prices), answers=page_answers(groups_answers(groups, core.prices)),
            groups=[_listed_group(each, core.prices) for each in groups],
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
        reads = core.read_lines(groups, start, end, search=asked.search, errors_only=asked.errors_only,
                                every_error=True)
        found = found_lines(reads)
        query, totals = parse_line_query(asked.search), totals_of(reads, found)
        problems, kinds = totals.problems[:PROBLEMS_SENT], line_kinds(found)
        lines, older = _page_lines(found, problems)
        listing = self._listed(core, step="list" if asked.groups else "activity").listing
        return LinesPage(
            region=core.region, start=start, end=end,
            verdict=lines_verdict(query, totals, errors_only=asked.errors_only),
            answers=page_answers(lines_answers(totals, start, end)), totals=_numbers(totals),
            buckets=line_buckets(found, start, end),
            problems=[_page_problem(problem, start, end) for problem in problems],
            groups=_searched_groups(reads, found), kinds=_kind_counts(listing.groups),
            picked_by="named" if asked.groups else "busiest",
            groups_there=sum(asked.kind in ("", group.kind.key) for group in listing.groups),
            lines=lines, older=older, patterns=[_page_pattern(kind, start, end) for kind in kinds[:PATTERNS_SENT]],
            patterns_there=len(kinds), facets=line_facets(found), words=query.words,
            notes=_listing_notes(listing), seconds=time.monotonic() - started, read_at=_utcnow())

    def earlier(self, asked: LinesAsked) -> EarlierPage:
        """
        How often each error was logged in as much time just before the window a search asks for, in the same groups.
        """
        core = self._core()
        end, until = core.time_range(asked.since, asked.until or None)
        start = end - (until - end)
        groups = self.picked(core, asked.kind, asked.groups)
        reads = core.read_lines(groups, start, end, search=asked.search, errors_only=True)
        counts = {kind.key: kind.count for kind in group_problems(found_lines(reads))}
        return EarlierPage(start, end, counts, not any(read.cut_short or read.error for read in reads))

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
