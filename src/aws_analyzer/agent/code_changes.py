"""
A change to a file that the agent suggests from the page's code editor (suggest_change, toolkits/code_tools.py): which
lines it takes out and what goes in their place. The lines it takes out are copied from what the agent read, never typed
by the model, so the page can check them against the file it shows. Nothing applies a change: the page draws it in the
code and copies it. Pure.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable

from .answers import ToolCall
from .page_kit import PieceError
from .page_kit.code import MOST_CODE_LINES, check_python, is_unbroken, line_range
from .page_sources import read_lines

MOST_NEW_LINES = 120


@dataclass(frozen=True)
class CodeChange:
    """
    A suggested change to one file.

        function  the Lambda function whose code it is
        file      the file's path in its package
        start     the first line it takes out, from 1
        old       the lines it takes out, as the agent read them
        new       the lines that go in their place, [] to only take lines out
        why       what the change does, in a sentence
    """

    function: str
    file: str
    start: int
    old: tuple[str, ...]
    new: tuple[str, ...]
    why: str

    @property
    def end(self) -> int:
        """
        The last line it takes out.
        """
        return self.start + len(self.old) - 1

    @property
    def place(self) -> str:
        """
        Where it is, the way editors write it: 'etl.py:20-23'.
        """
        return f"{self.file}:{self.start}" + (f"-{self.end}" if self.end > self.start else "")

    def is_over(self, other: CodeChange) -> bool:
        """
        Whether it takes out a line the other one does too, so only one of them can be made.
        """
        is_same_file = (self.function, self.file) == (other.function, other.file)
        return is_same_file and self.start <= other.end and other.start <= self.end


@dataclass(frozen=True)
class AskedChange:
    """
    A change as the model asks for it: the lines to replace ('20-23' or '22'), the code that goes in their place ('' for
    none) and what it does. function is needed only when the same file was read in more than one.
    """

    file: str
    lines: str
    code: str
    why: str
    function: str = ""


def _new_lines(code: str) -> tuple[str, ...]:
    new = tuple(code.strip("\n").split("\n")) if code.strip() else ()
    if len(new) > MOST_NEW_LINES:
        raise ValueError(f"The new code is {len(new)} lines: suggest at most {MOST_NEW_LINES}, the part that matters.")
    return new


def change_of(calls: Iterable[ToolCall], asked: AskedChange) -> CodeChange:
    """
    The change the model asks for, its old lines taken from the newest of `calls` that read them all. ValueError, in
    words for the model, when nothing read them, when they were cut or hold a hidden secret (a copy would break the
    file), when nothing would change, or when whole Python would stop being valid.
    """
    try:
        first, last = line_range(asked.lines, "lines")
    except PieceError as error:
        raise ValueError(f"{error}.") from None
    if last - first >= MOST_CODE_LINES:
        raise ValueError(f"A change takes out at most {MOST_CODE_LINES} lines: suggest the part that matters.")
    wanted = range(first, last + 1)
    read = next((read for read in reversed(read_lines(calls))
                 if read.is_of(asked.function, asked.file) and all(line in read.lines for line in wanted)), None)
    if read is None:
        raise ValueError(f"Lines {first}-{last} of {asked.file} aren't in what you read: read them with function_source, "
                         "then suggest the change.")
    old, new = tuple(read.lines[line] for line in wanted), _new_lines(asked.code)
    if not is_unbroken([*old, *new]):
        raise ValueError("Those lines are cut short or hold a hidden secret, so the change can't be copied into the "
                         "file. Say what to change in words, or suggest one that leaves that line alone.")
    if old == new:
        raise ValueError("That's the code as it is: nothing would change.")
    if read.file.endswith(".py"):
        _check_whole(read.lines, first, last, new)
    return CodeChange(read.function, read.file, first, old, new, " ".join(asked.why.split()))


def _check_whole(lines: dict[int, str], first: int, last: int, new: tuple[str, ...]) -> None:
    """
    ValueError when the lines read around the change were whole Python and it leaves something that isn't.
    """
    before = [lines[number] for number in sorted(lines)]
    after = [text for number, text in sorted(lines.items()) if number < first]
    after += [*new, *(text for number, text in sorted(lines.items()) if number > last)]
    try:
        check_python(before, after)
    except PieceError as error:
        raise ValueError(f"{error}.") from None


def with_change(changes: Iterable[CodeChange], change: CodeChange) -> list[CodeChange]:
    """
    The changes with one more, in place of any that takes out a line it does.
    """
    return [*(each for each in changes if not each.is_over(change)), change]


def change_from_record(record: Any) -> CodeChange | None:
    """
    A saved change read back, None for one that isn't whole.
    """
    if not isinstance(record, dict) or not all(record.get(key) for key in ("file", "start", "old")):
        return None
    return CodeChange(str(record.get("function") or ""), str(record["file"]), int(record["start"]),
                      tuple(map(str, record["old"])), tuple(map(str, record.get("new") or [])),
                      str(record.get("why") or ""))
