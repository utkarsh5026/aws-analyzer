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
class Problem:
    """
    One error that was logged, however many times: its headline as last written, the signature its lines share, the log
    groups that wrote it with how often each did, when it was first and last seen among the lines read, and its newest
    line.
    """

    headline: str
    signature: str
    count: int
    groups: dict[str, int]
    first: datetime
    last: datetime
    newest: LogLine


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
    not read to the start of the window, and the ones that couldn't be read at all.
    """

    lines: int
    errors: int
    searched: int
    holding: int
    cut_short: int
    failed: int
    problems: list[Problem] = field(default_factory=list)


def found_lines(reads: Iterable[GroupRead]) -> list[FoundLine]:
    """
    Every line of every group's read, newest first.
    """
    found = [FoundLine(line, read_line(line.message)) for read in reads for line in read.lines]
    return sorted(found, key=lambda each: (each.line.time, each.line.id), reverse=True)


def group_problems(found: list[FoundLine]) -> list[Problem]:
    """
    The errors among lines (newest first) put together by what they say, the most repeated first.
    """
    problems: dict[str, Problem] = {}
    for each in found:
        if not each.is_error:
            continue
        line, headline = each.line, line_headline(each.read.body)
        signature = signature_of(headline)
        problem = problems.setdefault(signature, Problem(headline, signature, 0, {}, line.time, line.time, line))
        problem.count += 1
        problem.groups[line.group] = problem.groups.get(line.group, 0) + 1
        problem.first = min(problem.first, line.time)
    return sorted(problems.values(), key=lambda problem: (-problem.count, -problem.last.timestamp()))


def line_buckets(found: list[FoundLine], start: datetime, end: datetime, *, buckets: int = BUCKETS) -> list[LineBucket]:
    """
    The lines counted in equal slices of the window, oldest first.
    """
    step = (end - start) / buckets
    counted = [LineBucket(start + step * index, start + step * (index + 1)) for index in range(buckets)]
    if step <= timedelta(0):
        return counted
    for each in found:
        place = int((each.line.time - start) / step)
        bucket = counted[min(max(place, 0), buckets - 1)]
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
        failed=sum(bool(read.error) for read in reads), problems=group_problems(found))


def _found_words(count: int, word: str, *, at_least: bool) -> str:
    return f"{'At least ' if at_least else ''}{_plural(count, word)}"


def _coverage_words(totals: Totals) -> str:
    if not totals.cut_short:
        return ""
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
        return _problems_verdict(totals, at_least=is_partial, coverage=coverage)
    if not totals.lines:
        what = "error line" if errors_only else "line"
        missing = "among the lines read" if is_partial else f"in the {_plural(totals.searched, 'log group')} searched"
        matching = "" if query.is_empty else " matching this search"
        return Verdict("warn" if is_partial else "ok" if errors_only else "note", f"No {what}{matching} {missing}",
                       coverage)
    lines = _found_words(totals.lines, "line", at_least=is_partial)
    return Verdict("ok" if query.is_empty else "note", f"{lines} {where}, none of them an error", coverage)
