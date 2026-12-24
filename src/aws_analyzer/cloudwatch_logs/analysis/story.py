"""
What the lines read from many log groups say together: which errors keep coming back, when they were written, how much
of each group was read, and the answer in a sentence.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Iterable

from ..._kit.fmt import _plural
from ..._kit.text import _clip

from ..helpers import short_name
from ..models import GroupRead, LogLine
from .lines import ERROR, ReadLine, line_headline, read_line, signature_of
from .search import LineQuery

BUCKETS = 48
_HEADLINE_SHOWN = 110
_GAPS_ALLOWED = 3
_QUIET_SHARE = 24
ONCE, GOING, STOPPED = "once", "going", "stopped"


def kind_key(level: str, signature: str) -> str:
    """
    What tells one kind of line from another: its level and what it says.
    """
    return f"{level}|{signature}"


@dataclass
class FoundLine:
    """
    A line with what read_line() made of it.
    """

    line: LogLine
    read: ReadLine

    @property
    def is_error(self) -> bool:
        return self.read.level == ERROR


@dataclass
class LineKind:
    """
    Lines that say the same thing, however many times: the headline as last written, the signature they share, the log
    groups that wrote them with how often each did, when the first and last were among the lines read, the newest
    line, their level and when each was written, newest first.
    """

    headline: str
    signature: str
    count: int
    groups: dict[str, int]
    first: datetime
    last: datetime
    newest: LogLine
    level: str = ERROR
    times: list[datetime] = field(default_factory=list)

    @property
    def key(self) -> str:
        return kind_key(self.level, self.signature)


@dataclass
class LineBucket:
    """
    A slice of the window: how many of the lines found were written in it, and how many of those were errors.
    """

    start: datetime
    end: datetime
    lines: int = 0
    errors: int = 0


@dataclass
class Verdict:
    """
    A page's answer: its tone ('bad', 'warn', 'ok' or 'note'), its sentence, and what to add to it.
    """

    tone: str
    headline: str
    detail: str = ""


@dataclass
class Totals:
    """
    What a search came to: lines found, errors among them, the groups searched, the ones a line was found in, the ones
    not read to the start of the window, the ones that couldn't be read at all, and the ones whose errors weren't all
    read either.
    """

    lines: int
    errors: int
    searched: int
    holding: int
    cut_short: int
    failed: int
    problems: list[LineKind] = field(default_factory=list)
    errors_cut_short: int = 0


def found_lines(reads: Iterable[GroupRead]) -> list[FoundLine]:
    """
    Every line of every group's read, the older errors of a group cut short with them, newest first.
    """
    found = [FoundLine(line, read_line(line.message)) for read in reads for line in (*read.older_errors, *read.lines)]
    return sorted(found, key=lambda each: (each.line.time, each.line.id), reverse=True)


def line_kinds(found: Iterable[FoundLine]) -> list[LineKind]:
    """
    Lines (newest first) put together by their level and what they say, the most repeated first.
    """
    kinds: dict[str, LineKind] = {}
    for each in found:
        line, level, headline = each.line, each.read.level, line_headline(each.read.body)
        signature = signature_of(headline)
        kind = kinds.setdefault(kind_key(level, signature),
                                LineKind(headline, signature, 0, {}, line.time, line.time, line, level))
        kind.count += 1
        kind.groups[line.group] = kind.groups.get(line.group, 0) + 1
        kind.first = min(kind.first, line.time)
        kind.times.append(line.time)
    return sorted(kinds.values(), key=lambda kind: (-kind.count, -kind.last.timestamp()))


def group_problems(found: list[FoundLine]) -> list[LineKind]:
    """
    The errors among lines (newest first) put together by what they say, the most repeated first.
    """
    return line_kinds(each for each in found if each.is_error)


def _place_in(moment: datetime, start: datetime, step: timedelta, buckets: int) -> int:
    return min(max(int((moment - start) / step), 0), buckets - 1)


def counts_over(times: Iterable[datetime], start: datetime, end: datetime, *, buckets: int = BUCKETS) -> list[int]:
    """
    How many moments fall in each equal slice of the window, oldest first.
    """
    step, counts = (end - start) / buckets, [0] * buckets
    if step > timedelta(0):
        for moment in times:
            counts[_place_in(moment, start, step, buckets)] += 1
    return counts


def kind_state(kind: LineKind, start: datetime, end: datetime) -> str:
    """
    Whether lines were still being written as the window ended: 'once' for a single one, 'going' when the quiet since
    the last is no longer than a few of its usual gaps (or a small share of the window), else 'stopped'.
    """
    if kind.count == 1:
        return ONCE
    usual_gap = (kind.last - kind.first) / (kind.count - 1)
    allowed = max(usual_gap * _GAPS_ALLOWED, (end - start) / _QUIET_SHARE)
    return GOING if end - kind.last <= allowed else STOPPED


def line_buckets(found: list[FoundLine], start: datetime, end: datetime, *, buckets: int = BUCKETS) -> list[LineBucket]:
    """
    The lines counted in equal slices of the window, oldest first.
    """
    step = (end - start) / buckets
    counted = [LineBucket(start + step * index, start + step * (index + 1)) for index in range(buckets)]
    if step <= timedelta(0):
        return counted
    for each in found:
        bucket = counted[_place_in(each.line.time, start, step, buckets)]
        bucket.lines += 1
        bucket.errors += each.is_error
    return counted


def totals_of(reads: list[GroupRead], found: list[FoundLine]) -> Totals:
    """
    The counts a page's strip and verdict are made of.
    """
    return Totals(
        lines=len(found), errors=sum(each.is_error for each in found), searched=len(reads),
        holding=sum(bool(read.lines) for read in reads), cut_short=sum(read.cut_short for read in reads),
        failed=sum(bool(read.error) for read in reads), problems=group_problems(found),
        errors_cut_short=sum(read.errors_cut_short for read in reads))


def _found_words(count: int, word: str, *, at_least: bool) -> str:
    return f"{'At least ' if at_least else ''}{_plural(count, word)}"


def _coverage_words(totals: Totals) -> str:
    if not totals.cut_short:
        return ""
    if not totals.errors_cut_short:
        return (f"Every error is counted; {_plural(totals.cut_short, 'busy log group')} had more of the other lines "
                "than were read.")
    return (f"{_plural(totals.cut_short, 'log group')} had more than was read, so the oldest lines are missing. Pick "
            "fewer groups or a shorter time to see them all.")


def _problems_verdict(totals: Totals, *, at_least: bool, coverage: str) -> Verdict:
    top = totals.problems[0]
    failing = {name for problem in totals.problems for name in problem.groups}
    place = short_name(max(top.groups, key=lambda name: top.groups[name]))
    lead = f"Most repeated ({top.count:,}×), in {place}: " if top.count > 1 else f"One of them, in {place}: "
    errors = _found_words(totals.errors, "error line", at_least=at_least)
    causes = f", from {_plural(len(totals.problems), 'problem')}" if totals.errors > 1 else ""
    detail = f"{lead if totals.errors > 1 else f'In {place}: '}{_clip(top.headline, _HEADLINE_SHOWN)}."
    return Verdict("bad", f"{errors} in {_plural(len(failing), 'log group')}{causes}",
                   " ".join(part for part in (detail, coverage) if part))


def lines_verdict(query: LineQuery, totals: Totals, *, errors_only: bool) -> Verdict:
    """
    What a search found, in a sentence: the most repeated problem when there are errors, else how many lines matched
    and where. It never says there's nothing when a group was left unread.
    """
    is_partial = bool(totals.cut_short or totals.failed)
    coverage = _coverage_words(totals)
    where = f"in {_plural(totals.holding, 'log group')}"
    if not totals.searched:
        return Verdict("note", "No log group to search", "None in this region matches what's picked.")
    if totals.failed == totals.searched:
        return Verdict("warn", "None of the log groups could be read", "Each one below says why.")
    if totals.problems:
        misses_errors = bool(totals.errors_cut_short or totals.failed)
        return _problems_verdict(totals, at_least=misses_errors, coverage=coverage)
    if not totals.lines:
        what = "error line" if errors_only else "line"
        missing = "among the lines read" if is_partial else f"in the {_plural(totals.searched, 'log group')} searched"
        matching = "" if query.is_empty else " matching this search"
        return Verdict("warn" if is_partial else "ok" if errors_only else "note", f"No {what}{matching} {missing}",
                       coverage)
    lines = _found_words(totals.lines, "line", at_least=is_partial)
    return Verdict("ok" if query.is_empty else "note", f"{lines} {where}, none of them an error", coverage)
