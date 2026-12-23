"""
One run against the others in the same stretch of time: what the runs that failed the same way have in common that
the good ones don't (each field's share on both sides, the most different first), the nearest run that worked, field by
field, and whether the same input was seen before. It works on a RunTable's rows, so on whatever the function logs:
Lambda's own version and cold start, the fields of its JSON lines and event, and what a text line says (an s3:// path,
`key=value`, `4,812 rows`). A field that differs is a lead, not a proof, and the report says so. Pure.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from ..._kit.fmt import _plural
from ..helpers import human_ms
from ..models import LogEvent
from .errors import _error_key, failing_frame
from .logs import LogRun, line_level, split_line
from .performance import percentile
from .runs import BUILTIN_FIELDS, RunRow, format_value, run_fields

FEWEST_RUNS = 3

SLOW_TIMES = 2

DIFFERS_FROM = 0.3

MOST_FIELDS = 8

_MOST_ALIKE = 3

_MANY_VALUES = 6

_LONGEST_VALUE = 200

_FAILED = ("failed", "timeout")

_LAMBDA_FIELDS = ("version", "cold", "memory_size")

_LABELS = {"cold": "start", "memory_size": "memory"}

_ABOUT_THE_ERROR_RE = re.compile(r"error|exception|traceback|stack", re.IGNORECASE)

_S3_PATH_RE = re.compile(r"s3://[^\s\"'<>,)]+")

_PAIR_RE = re.compile(r"(?<![\w?&/.])([A-Za-z_][\w.-]{1,40})=([^\s,;&]+)")

_COUNTED_THING_RE = re.compile(r"(?<![\w.:/-])(\d[\d,]*) ([a-z]{3,20})\b")

_NOT_COUNTED = frozenset({"seconds", "second", "sec", "secs", "minutes", "minute", "min", "mins", "hours", "hour",
                          "days", "day", "bytes", "millis", "and", "for", "from", "the"})


@dataclass
class FieldShare:
    """
    A field this run has, and the share of runs on each side that have the same: `test` in words ('path =
    /reports/weekly', 'rows ≥ 4,000'), the share of the runs like this one (`like`) and of the good ones (`good`), 0
    to 1, and whether they're far enough apart to be worth a look.
    """

    name: str
    test: str
    like: float
    good: float
    differs: bool


@dataclass
class SideField:
    """
    A field side by side: in this run and in the nearest one that worked, as text ('' when it hasn't one).
    """

    name: str
    here: str
    there: str
    differs: bool


@dataclass
class NearRun:
    """
    The run that worked closest in time to this one, field by field.
    """

    request_id: str
    start: datetime
    fields: list[SideField] = field(default_factory=list)


@dataclass
class SameInput:
    """
    The other runs whose first line of their own is this run's (the same file, the same order): how many failed and
    how many worked, the newest first.
    """

    line: str
    failed: int
    worked: int
    request_ids: list[str] = field(default_factory=list)


@dataclass
class RunComparison:
    """
    One run against the others: a sentence to lead with (`headline`), what that means (`detail`), the runs like this
    one in words ('failed this way') and how many, how many good ones, the fields both ways, the nearest good run, and
    the same input seen again.
    """

    headline: str
    detail: str
    like_words: str
    like: int
    good: int
    fields: list[FieldShare] = field(default_factory=list)
    nearest: NearRun | None = None
    same_input: SameInput | None = None


def _own_events(run: LogRun) -> list[LogEvent]:
    """
    The lines the function wrote before anything went wrong: not Lambda's, and none from its first error on.
    """
    own = []
    for event in run.events:
        level = line_level(event.message)
        if level == "error":
            break
        if level not in ("platform", "report"):
            own.append(event)
    return own


def _number(text: str) -> Any:
    try:
        return float(text.replace(",", ""))
    except ValueError:
        return text


def text_fields(run: LogRun) -> dict[str, Any]:
    """
    What a run's text lines say as fields, the first of each: `file` and `folder` of an s3:// path, `key=value` pairs,
    and counts ('loading 4,812 rows' -> rows 4812).
    """
    found: dict[str, Any] = {}
    for event in _own_events(run):
        parts = split_line(event.message)
        if parts.fields:
            continue
        path = _S3_PATH_RE.search(parts.text)
        if path is not None:
            folder, _, _name = path.group().rpartition("/")
            found.setdefault("file", path.group())
            found.setdefault("folder", folder + "/")
        for key, value in _PAIR_RE.findall(parts.text):
            found.setdefault(key, _number(value))
        for count, word in _COUNTED_THING_RE.findall(parts.text):
            if word not in _NOT_COUNTED:
                found.setdefault(word, _number(count))
    return found


def _input_fields(run: LogRun, timeout: int) -> dict[str, Any]:
    """
    A run's fields that can say why it went the way it did: how Lambda ran it and what it logged before anything went
    wrong, without what only describes the failure or how the run ended.
    """
    own = _own_events(run)
    every = run_fields(run, timeout_seconds=timeout)
    fields = {name: every.get(name) for name in _LAMBDA_FIELDS}
    if own:
        logged = run_fields(replace(run, events=own), timeout_seconds=timeout)
        fields.update({name: value for name, value in logged.items()
                       if name not in BUILTIN_FIELDS and not _ABOUT_THE_ERROR_RE.search(name)})
    fields.update({name: value for name, value in text_fields(run).items() if name not in fields})
    return {name: value for name, value in fields.items() if value is not None}


def _field_label(name: str) -> str:
    return _LABELS.get(name, name)


def _words(name: str, value: Any) -> str:
    if value is None:
        return ""
    if name == "memory_size":
        return f"{value:,.0f} MB"
    if name == "cold":
        return "cold" if value else "warm"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, (int, float)):
        return f"{value:,.0f}" if float(value).is_integer() else f"{value:,.2f}"
    text = format_value(name, value) or str(value)
    return text if len(text) <= _LONGEST_VALUE else f"{text[:_LONGEST_VALUE]}…"


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _share_passing(fields: list[dict[str, Any]], name: str, passes: Callable[[Any], bool]) -> float:
    held = [one.get(name) for one in fields]
    return sum(1 for value in held if value is not None and passes(value)) / len(held)


def _test_of(name: str, value: Any, like: list[dict[str, Any]],
             good: list[dict[str, Any]]) -> tuple[str, Callable[[Any], bool]]:
    """
    What to ask of a field on both sides: the same value as this run's, or for a number that varies from run to run,
    at least (or at most) what every run like this one has.
    """
    every = [one[name] for one in [*like, *good] if one.get(name) is not None]
    if _is_number(value) and all(_is_number(each) for each in every) and len(set(every)) > _MANY_VALUES:
        ours = [one[name] for one in like if one.get(name) is not None]
        theirs = [one[name] for one in good if one.get(name) is not None]
        if not theirs or min(ours) >= (percentile(theirs, 50) or 0):
            return f"{_field_label(name)} ≥ {_words(name, min(ours))}", lambda each, least=min(ours): each >= least
        return f"{_field_label(name)} ≤ {_words(name, max(ours))}", lambda each, most=max(ours): each <= most
    if name == "cold":
        return "cold start" if value else "warm start", lambda each: each == value
    return f"{_field_label(name)} = {_words(name, value)}", lambda each: each == value


def _gap_first(share: FieldShare) -> float:
    """
    What fields are sorted by: the largest gap between the two sides first.
    """
    return share.good - share.like


def field_shares(mine: dict[str, Any], like: list[dict[str, Any]], good: list[dict[str, Any]]) -> list[FieldShare]:
    """
    Each of this run's fields with its share of the runs like it and of the good ones, the most different first: every
    one that differs, then a few that don't. A value only this run has (an ID, a file name) says nothing about the
    others and is left out.
    """
    shares = []
    for name, value in mine.items():
        test, passes = _test_of(name, value, like, good)
        ours, theirs = _share_passing(like, name, passes), _share_passing(good, name, passes)
        if ours * len(like) <= 1:
            continue
        shares.append(FieldShare(_field_label(name), test, ours, theirs, ours - theirs >= DIFFERS_FROM))
    shares.sort(key=lambda share: (not share.differs, _gap_first(share)))
    differing = [share for share in shares if share.differs][:MOST_FIELDS]
    alike = [share for share in shares if not share.differs][:_MOST_ALIKE]
    return differing + alike


def _failure_cause(run: LogRun) -> tuple[Any, ...] | None:
    """
    What made a run fail, to tell runs that failed the same way: the kind of error, its message without numbers and IDs,
    and the line of its own code it failed on, so the same error from two places counts as two.
    """
    if run.status not in _FAILED or run.error is None:
        return None
    frame = next((found for event, _, _ in run.failures if (found := failing_frame(event.message))), None)
    return run.error[0], _error_key(run.error[1]), (frame.path, frame.line) if frame else None


def _groups(rows: list[RunRow], run: LogRun) -> tuple[str, list[LogRun], list[LogRun]]:
    """
    (what the runs like this one did, those runs, the good ones): for a failed run, the ones that failed the same way
    and the ones that worked; for one that worked but took SLOW_TIMES the median, the slow ones and the rest; no runs
    for one that's like the others.
    """
    worked = [row.run for row in rows if row.run.status == "ok"]
    cause = _failure_cause(run)
    if cause is not None:
        return "failed this way", [row.run for row in rows if _failure_cause(row.run) == cause], worked
    typical = percentile([each.duration for each in worked if each.duration is not None], 50)
    if run.status == "ok" and typical and run.duration and run.duration >= SLOW_TIMES * typical:
        limit = SLOW_TIMES * typical
        slow = [each for each in worked if (each.duration or 0) >= limit]
        return f"took over {human_ms(limit)}", slow, [each for each in worked if each not in slow]
    return "", [], [each for each in worked if each.key != run.key]


def _nearest(run: LogRun, good: list[LogRun], timeout: int) -> NearRun | None:
    """
    The good run closest in time, its fields and this run's side by side, the ones that differ first.
    """
    others = [each for each in good if each.key != run.key and each.request_id]
    if not others:
        return None
    near = min(others, key=lambda each: abs(each.start - run.start))
    here, there = _input_fields(run, timeout), _input_fields(near, timeout)
    names = [name for name in dict.fromkeys([*here, *there]) if name in here or name in _LAMBDA_FIELDS]
    fields = [SideField(_field_label(name), _words(name, here.get(name)), _words(name, there.get(name)),
                        here.get(name) != there.get(name)) for name in names]
    fields.sort(key=lambda each: not each.differs)
    return NearRun(near.request_id or "", near.start, [
        *fields, SideField("ran for", human_ms(run.duration) if run.duration else "",
                           human_ms(near.duration) if near.duration else "", False)])


def _first_line(run: LogRun) -> str:
    own = _own_events(run)
    return split_line(own[0].message).text.strip() if own else ""


def _same_input(rows: list[RunRow], run: LogRun) -> SameInput | None:
    """
    The other runs that began with the same line as this one, when that line names something (a path or a number) and
    isn't what the function always logs first; None when there are none.
    """
    line = _first_line(run)
    if not re.search(r"[\d/]", line):
        return None
    same = [row.run for row in rows if row.run.request_id != run.request_id and _first_line(row.run) == line]
    if not same or len(same) + 1 > len(rows) / 3:
        return None
    same.sort(key=lambda each: each.start, reverse=True)
    failed = sum(1 for each in same if each.status in _FAILED)
    worked = sum(1 for each in same if each.status == "ok")
    return SameInput(line, failed, worked, [each.request_id for each in same if each.request_id])


def _pct_words(share: float) -> str:
    return "none" if share == 0 else "all" if share == 1 else f"{max(1, round(100 * share))}%"


def _comparison_words(like_words: str, like: int, good: int, fields: list[FieldShare]) -> tuple[str, str]:
    """
    (headline, detail) for what the two sides have in common and don't.
    """
    if not like_words:
        return "It ran like the others", "It didn't fail, and took about as long as runs usually do."
    if like < FEWEST_RUNS or good < FEWEST_RUNS:
        return ("Too few runs to compare", f"{_plural(like, 'run')} {like_words} and {_plural(good, 'other run')} "
                f"worked in this window: it takes at least {FEWEST_RUNS} of each to see a pattern.")
    leading = next((share for share in fields if share.differs), None)
    if leading is None:
        return ("Nothing they logged tells them apart",
                "Log what each run was given as JSON fields (an order's source, how many rows), and this can say what "
                "the failing ones share.")
    return (f"{leading.test}: {_pct_words(leading.like)} of the {like} runs that {like_words}, "
            f"{_pct_words(leading.good)} of the {good} good ones",
            "Start there. It's a lead, not proof: something else may come with it.")


def compare_run(rows: list[RunRow], run: LogRun, *, timeout: int = 0) -> RunComparison:
    """
    One run against the other runs read (`rows`, a RunTable's): see RunComparison.
    """
    like_words, like, good = _groups(rows, run)
    fields = []
    if len(like) >= FEWEST_RUNS and len(good) >= FEWEST_RUNS:
        fields = field_shares(_input_fields(run, timeout), [_input_fields(each, timeout) for each in like],
                              [_input_fields(each, timeout) for each in good])
    headline, detail = _comparison_words(like_words, len(like), len(good), fields)
    return RunComparison(headline, detail, like_words, len(like), len(good), fields,
                         _nearest(run, good, timeout), _same_input(rows, run))
