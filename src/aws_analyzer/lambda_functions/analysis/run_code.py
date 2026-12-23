"""
The code of one run, a line at a time: the function it stopped in (or its handler), each line with how far the run got
on it, whether it's new since the version published before, what's worth knowing about it (line_marks: its AWS calls
and findings), and when it wrote a log line. Pure.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field

from ..models import CodeFrame
from .codemap.marks import AWS, LineMark
from .codemap.model import CodeMap
from .logs import LogRun, line_level, split_line
from .run_path import RunPath, logging_lines, run_path
from .run_story import failing_spot, run_frames, run_start

MOST_LINES = 60

LINES_BEFORE = 40

LINES_AROUND = 12


@dataclass
class RunCodeLine:
    """
    A line of the code: its number and text, how far the run got on it ('ran', 'maybe', 'stopped', 'not reached', or ''
    when that isn't known), whether it's new since the version before, what's worth knowing about it, and when it
    logged something (seconds from the run's start).
    """

    number: int
    text: str
    state: str = ""
    is_new: bool = False
    marks: list[LineMark] = field(default_factory=list)
    logged_at: list[float] = field(default_factory=list)


def _timed_lines(run: LogRun) -> list[tuple[float, str]]:
    """
    (seconds from the start, text) of each line the run's code logged, Lambda's and errors aside.
    """
    began = run_start(run)
    return [(max(0.0, (event.time - began).total_seconds()), split_line(event.message).text) for event in run.events
            if line_level(event.message) not in ("platform", "report", "error")]


def logged_lines(run: LogRun, source: str, near: int) -> dict[int, list[float]]:
    """
    When each line of the function holding line `near` logged something in this run, by line number.
    """
    own = _timed_lines(run)
    found: dict[int, list[float]] = {}
    for (at, _), line in zip(own, logging_lines(source, near, [text for _, text in own])):
        if line is not None:
            found.setdefault(line, []).append(at)
    return found


def _handler_line(cmap: CodeMap | None, file: str) -> int | None:
    functions = cmap.functions if cmap is not None else []
    return next((each.line for each in functions if each.depth == 0 and each.file == file), None)


def frame_paths(frames: Iterable[CodeFrame], sources: dict[str, str]) -> dict[str, list[RunPath]]:
    """
    How a failed run went through each function its traceback names, by file.
    """
    paths: dict[str, list[RunPath]] = {}
    for frame in frames:
        path = run_path(sources.get(frame.path, ""), frame.line, stopped=True)
        if path is not None:
            paths.setdefault(frame.path, []).append(path)
    return paths


def run_paths(run: LogRun, cmap: CodeMap | None, sources: dict[str, str]) -> dict[str, list[RunPath]]:
    """
    How a run went through its code, by file: from its traceback, or the AWS call its error is about, when it failed on
    one; from the last line that logged when it was cut off or hasn't ended; the whole handler when it finished. Empty
    when nothing says.
    """
    spot = failing_spot(run, cmap)
    if spot is not None:
        return frame_paths(run_frames(run) or [spot], sources)
    file = cmap.handler_file if cmap is not None else None
    line = _handler_line(cmap, file or "")
    if not file or line is None or file not in sources:
        return {}
    if run.status in ("ok", "logged"):
        path = run_path(sources[file], line)
    else:
        logged = logged_lines(run, sources[file], line)
        last = max(logged, key=lambda number: max(logged[number]), default=None)
        path = run_path(sources[file], last, last_seen=True) if last is not None else None
    return {file: [path]} if path is not None else {}


def _shown(total: int, path: RunPath | None, line: int) -> tuple[int, int]:
    """
    The first and last line to show: the whole function when it's short, else the lines around the one that matters.
    """
    if path is None:
        return max(1, line - LINES_AROUND), min(total, line + LINES_AROUND)
    if path.end - path.start < MOST_LINES:
        return path.start, path.end
    start = min(max(path.start, line - LINES_BEFORE), path.end - MOST_LINES + 1)
    return start, start + MOST_LINES - 1


@dataclass
class CodeNotes:
    """
    What's written beside the lines of a file: the line that matters most, the lines new since the version before, the
    lines worth a mark, and when each line logged.
    """

    line: int
    added: set[int] = field(default_factory=set)
    marks: list[LineMark] = field(default_factory=list)
    logged: dict[int, list[float]] = field(default_factory=dict)


def run_code_lines(source: str, path: RunPath | None, notes: CodeNotes) -> list[RunCodeLine]:
    """
    The lines of one file to show for a run, each with what's known about it.
    """
    texts = source.splitlines()
    first, last = _shown(len(texts), path, notes.line)
    states = path.states if path is not None else {}
    lines = []
    for number in range(first, last + 1):
        marks = [mark for mark in notes.marks if mark.line == number and mark.kind != AWS]
        lines.append(RunCodeLine(number, texts[number - 1], states.get(number, ""), number in notes.added, marks,
                                 notes.logged.get(number, [])))
    return lines
