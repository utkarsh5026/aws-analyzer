"""
What a command line runs with: Session holds the tree, the folder cd moved to, what to tell the model about what it read
(notes), what went wrong (problems) and a Meter, which stops a line that takes too long or makes too much.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from .reading import ShellError
from .tree import Found, Tree, lines_of

_SECONDS = 30.0
_MOST_MADE = 200_000_000
_MOST_NOTES = 12


@dataclass
class Meter:
    """
    The time the commands' own work may take (reading from AWS doesn't count) and how much text they may make.
    """

    seconds: float = _SECONDS
    made: int = 0
    deadline: float = 0.0

    def __post_init__(self) -> None:
        self.deadline = time.monotonic() + self.seconds

    def use(self, characters: int = 0) -> None:
        """
        Counts work done. ShellError once there's been too much.
        """
        self.made += characters
        if time.monotonic() > self.deadline:
            raise ShellError(f"stopped after {self.seconds:g} s: read fewer files, or filter with grep first")
        if self.made > _MOST_MADE:
            raise ShellError("stopped: the commands made too much text; filter with grep or head first")

    def add_time(self, seconds: float) -> None:
        self.deadline += seconds


@dataclass
class Output:
    """
    What a command wrote, line by line, and whether it worked (grep without a match didn't).
    """

    lines: list[str] = field(default_factory=list)
    is_ok: bool = True


@dataclass
class Session:
    """
    One command line being run.
    """

    tree: Tree
    folder: str = "/"
    meter: Meter = field(default_factory=Meter)
    notes: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    cut_short: list[str] = field(default_factory=list)

    def note(self, text: str) -> None:
        if text not in self.notes and len(self.notes) < _MOST_NOTES:
            self.notes.append(text)

    def find(self, path: str) -> Found:
        """
        Where a path leads from the folder the line is in.
        """
        started = time.monotonic()
        found = self.tree.find(path, self.folder)
        self.meter.add_time(time.monotonic() - started)
        self._say_cut_short(found.files.cut_short if found.files is not None else "")
        return found

    def expand(self, pattern: str) -> list[str]:
        """
        The paths a glob names, from the folder the line is in.
        """
        started = time.monotonic()
        paths = self.tree.expand(pattern, self.folder)
        self.meter.add_time(time.monotonic() - started)
        return paths

    def walk(self, path: str) -> list[tuple[str, Found]]:
        """
        Every file at or below a path, as (its path as the command would write it, where it is).
        """
        found = self.find(path)
        started = time.monotonic()
        walked = self.tree.walk(found)
        self.meter.add_time(time.monotonic() - started)
        if walked.left_out:
            self.note(f"{path}: {walked.left_out}")
        self._say_cut_short(*walked.unread, *(each.files.cut_short for _, each in walked.files if each.files))
        base = path.rstrip("/")
        return [(f"{base}/{below}" if below else path, each) for below, each in walked.files]

    def _say_cut_short(self, *reasons: str) -> None:
        self.cut_short += [reason for reason in dict.fromkeys(reasons) if reason and reason not in self.cut_short]

    def lines(self, found: Found) -> list[str]:
        """
        A file's lines.
        """
        started = time.monotonic()
        text = self.tree.text(found)
        self.meter.add_time(time.monotonic() - started)
        return lines_of(text)

    def inputs(self, command: str, paths: list[str], piped: list[str] | None) -> list[tuple[str, list[str]]]:
        """
        What a command reads, as (name, lines): the files it names, each problem noted and passed over, else what was
        piped into it. ShellError when it has neither.
        """
        if not paths:
            if piped is None:
                raise ShellError(f"{command}: name a file, or pipe lines into it")
            return [("", piped)]
        read = []
        for path in paths:
            if path == "-":
                read.append(("-", piped or []))
                continue
            try:
                read.append((path, self.lines(self.find(path))))
            except ShellError as exc:
                self.problems.append(f"{command}: {exc}")
        return read
