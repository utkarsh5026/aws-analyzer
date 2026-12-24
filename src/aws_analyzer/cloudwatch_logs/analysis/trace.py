"""
One request followed through every log group that wrote about it: the lines in the order they were written, where each
service took over, the longest silence between two of them and what the request came to. Also which other IDs lead on:
an API's access log names the ID of the Lambda run behind it, and a service may pass its own.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta

from ..._kit.fmt import _duration, _plural
from ..._kit.text import _clip

from ..helpers import short_name
from ..models import LogLine
from .lines import field_text, line_headline
from .story import FoundLine, Verdict

LINKED_MOST = 4
_HEADLINE_SHOWN = 130
_SHORTEST_SILENCE = timedelta(seconds=1)
_SILENCE_SHARE = 0.25
_ID_NAME_RE = re.compile(r"(request|correlation|trace|invocation|execution)_?id$", re.I)
_ID_RE = re.compile(r"[\w=+/:.-]{12,200}")


@dataclass(frozen=True)
class LinkedId:
    """
    Another ID the request goes by: the ID, the field that named it and the log group whose line did.
    """

    value: str
    name: str
    group: str


@dataclass
class TraceStop:
    """
    What one log group wrote about the request: from when to when, how many lines and how many of them errors.
    """

    group: str
    first: datetime
    last: datetime
    lines: int = 0
    errors: int = 0


@dataclass
class Silence:
    """
    The longest stretch in which nothing was logged about the request, between the line before it and the one after.
    """

    before: LogLine
    after: LogLine

    @property
    def length(self) -> timedelta:
        return self.after.time - self.before.time


@dataclass
class Trace:
    """
    A request's lines, oldest first, the log groups it went through in order, its longest silence (None when none
    stands out) and what it came to.
    """

    lines: list[FoundLine]
    stops: list[TraceStop]
    silence: Silence | None
    verdict: Verdict


def linked_ids(found: Iterable[FoundLine], known: Iterable[str]) -> list[LinkedId]:
    """
    The IDs a request's lines name beside the ones already `known`: fields called request, correlation, trace,
    invocation or execution ID, at most LINKED_MOST.
    """
    seen, linked = {value.lower() for value in known}, []
    for each in found:
        for name, value in each.read.written.items():
            text = field_text(value)
            is_new_id = _ID_NAME_RE.search(name) and _ID_RE.fullmatch(text) and text.lower() not in seen
            if is_new_id:
                seen.add(text.lower())
                linked.append(LinkedId(text, name, each.line.group))
    return linked[:LINKED_MOST]


def _stops(lines: list[FoundLine]) -> list[TraceStop]:
    stops: dict[str, TraceStop] = {}
    for each in lines:
        line = each.line
        stop = stops.setdefault(line.group, TraceStop(line.group, line.time, line.time))
        stop.last = line.time
        stop.lines += 1
        stop.errors += each.is_error
    return list(stops.values())


def _longest_silence(lines: list[FoundLine]) -> Silence | None:
    pairs = [Silence(before.line, after.line) for before, after in zip(lines, lines[1:])]
    if not pairs:
        return None
    longest = max(pairs, key=lambda each: each.length)
    whole = lines[-1].line.time - lines[0].line.time
    stands_out = longest.length >= _SHORTEST_SILENCE and longest.length >= whole * _SILENCE_SHARE
    return longest if stands_out else None


def _silence_words(silence: Silence | None, error: FoundLine | None) -> str:
    if silence is None:
        return ""
    length, place = _duration(silence.length.total_seconds()), short_name(silence.before.group)
    is_right_before = error is not None and silence.after.time == error.line.time
    when = "just before it" if is_right_before else "at one point"
    return f"Nothing was logged for {length} {when}, after {place}'s line."


def trace_verdict(lines: list[FoundLine], silence: Silence | None, *, is_partial: bool) -> Verdict:
    """
    What a request came to: where and how far in its first error was, or how long it took without one. `is_partial`
    when a log group wasn't read whole, so lines may be missing.
    """
    caveat = "Some log groups couldn't be read whole, so lines may be missing." if is_partial else ""
    if not lines:
        return Verdict("warn" if is_partial else "note", "No line in the log groups searched names this ID",
                       caveat or "Try a longer time, or a time closer to when it ran.")
    took = lines[-1].line.time - lines[0].line.time
    through = f"{_plural(len(lines), 'line')} in {_plural(len({each.line.group for each in lines}), 'log group')}"
    error = next((each for each in lines if each.is_error), None)
    said = _silence_words(silence, error)
    if error is None:
        parts = (f"{through}.", said, caveat)
        return Verdict("ok", f"No error in {_duration(took.total_seconds())}", " ".join(filter(None, parts)))
    since = _duration((error.line.time - lines[0].line.time).total_seconds())
    first = _clip(line_headline(error.read.body), _HEADLINE_SHOWN)
    return Verdict("bad", f"Failed in {short_name(error.line.group)}, {since} in",
                   " ".join(filter(None, (f"{first.rstrip('.')}.", said, caveat))))


def trace_of(found: Iterable[FoundLine], *, is_partial: bool = False) -> Trace:
    """
    A request's lines, in any order, as its story.
    """
    lines = sorted(found, key=lambda each: (each.line.time, each.line.id))
    silence = _longest_silence(lines)
    return Trace(lines, _stops(lines), silence, trace_verdict(lines, silence, is_partial=is_partial))
