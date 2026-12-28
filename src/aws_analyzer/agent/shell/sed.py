"""
sed, the part of it that reads: printing lines by number or pattern (-n '10,40p'), leaving lines out ('/debug/d') and
substituting text ('s/a/b/g').
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .options import Flags, read_flags
from .patterns import LinePattern, from_basic, line_pattern
from .reading import ShellError
from .session import Output, Session

_SED = Flags(switches="nEr", valued="e", ignored="su", longs={"quiet": "n", "silent": "n", "expression": "e",
                                                             "regexp-extended": "E"})
_TAKES = "sed: it takes N,Mp, /pattern/p, /from/,/to/p, d, q and s/old/new/g"
_NUMBER = re.compile(r"\d+")


@dataclass(frozen=True)
class _Address:
    """
    A place in the lines: a number, the last line ('$'), so many lines on ('+5') or the next line a pattern matches.
    """

    number: int = 0
    is_last: bool = False
    lines_on: int | None = None
    pattern: LinePattern | None = None

    def is_at(self, number: int, line: str, total: int) -> bool:
        if self.pattern is not None:
            return self.pattern.search(line) is not None
        return number == (total if self.is_last else self.number)


@dataclass
class _Edit:
    """
    One command: what it does ('p', 'd', 'q' or 's'), to which lines, and for 's' the text to swap.
    """

    action: str
    first: _Address | None = None
    last: _Address | None = None
    is_not: bool = False
    pattern: LinePattern | None = None
    replacement: str = ""
    times: int = 0
    is_printing: bool = False
    ends_at: int | None = None
    is_inside: bool = False

    def is_for(self, number: int, line: str, total: int) -> bool:
        """
        Whether it's for this line, keeping track of a range it's inside.
        """
        return self._is_in(number, line, total) != self.is_not

    def _is_in(self, number: int, line: str, total: int) -> bool:
        if self.first is None:
            return True
        if self.last is None:
            return self.first.is_at(number, line, total)
        if self.is_inside:
            self.is_inside = not self._ends(number, line, total)
            return self.ends_at is None or number <= self.ends_at
        if not self.first.is_at(number, line, total):
            return False
        self.ends_at = None
        if self.last.pattern is None:
            on = self.last.lines_on
            self.ends_at = number + on if on is not None else total if self.last.is_last else self.last.number
        self.is_inside = self.ends_at is None or self.ends_at > number
        return True

    def _ends(self, number: int, line: str, total: int) -> bool:
        assert self.last is not None
        return number >= self.ends_at if self.ends_at is not None else self.last.is_at(number, line, total)


class _Script:
    """
    Reads a sed script into its commands.
    """

    def __init__(self, text: str, *, is_extended: bool):
        self.text = text
        self.at = 0
        self.is_extended = is_extended

    def edits(self) -> list[_Edit]:
        found = []
        while True:
            self._skip(" \t\n;")
            if self.at >= len(self.text):
                return found
            found.append(self._edit())

    def _skip(self, characters: str) -> None:
        while self.at < len(self.text) and self.text[self.at] in characters:
            self.at += 1

    def _peek(self) -> str:
        return self.text[self.at:self.at + 1]

    def _edit(self) -> _Edit:
        first = self._address()
        last = None
        self._skip(" ")
        if first is not None and self._peek() == ",":
            self.at += 1
            self._skip(" ")
            last = self._address(may_count=True)
            if last is None:
                raise ShellError(_TAKES)
        self._skip(" ")
        is_not = self._peek() == "!"
        self.at += is_not
        action = self._peek()
        self.at += 1
        edit = _Edit(action, first, last, is_not)
        if action == "s":
            self._read_swap(edit)
        elif action not in ("p", "d", "q") or not action:
            raise ShellError(_TAKES)
        self._skip(" ")
        if self._peek() not in ("", ";", "\n"):
            raise ShellError(_TAKES)
        return edit

    def _address(self, *, may_count: bool = False) -> _Address | None:
        if self._peek() == "$":
            self.at += 1
            return _Address(is_last=True)
        if self._peek() == "/":
            self.at += 1
            source = self._until("/")
            any_case = self._peek() == "I"
            self.at += any_case
            return _Address(pattern=self._pattern(source, any_case=any_case))
        is_counting = may_count and self._peek() == "+"
        match = _NUMBER.match(self.text, self.at + is_counting)
        if match is None:
            return None
        self.at = match.end()
        return _Address(lines_on=int(match[0])) if is_counting else _Address(int(match[0]))

    def _pattern(self, source: str, *, any_case: bool) -> LinePattern:
        return line_pattern(source if self.is_extended else from_basic(source), any_case=any_case)

    def _until(self, mark: str) -> str:
        """
        The text up to the next `mark` that has no backslash before it.
        """
        found = []
        while self.at < len(self.text):
            character = self.text[self.at]
            if character == "\\" and self.at + 1 < len(self.text):
                following = self.text[self.at + 1]
                found.append(following if following == mark else character + following)
                self.at += 2
                continue
            self.at += 1
            if character == mark:
                return "".join(found)
            found.append(character)
        raise ShellError(f"sed: there's no closing {mark}")

    def _read_swap(self, edit: _Edit) -> None:
        mark = self._peek()
        if not mark or mark.isalnum() or mark in " \n\\":
            raise ShellError(_TAKES)
        self.at += 1
        source, written = self._until(mark), self._until(mark)
        flags = re.compile(r"[gipI]*").match(self.text, self.at)
        given = flags[0] if flags else ""
        self.at += len(given)
        edit.pattern = self._pattern(source, any_case="i" in given.lower())
        edit.replacement = _as_template(written, edit.pattern.compiled.groups)
        edit.times = 0 if "g" in given else 1
        edit.is_printing = "p" in given


def _as_template(written: str, groups: int) -> str:
    """
    sed's replacement as Python's: & is what matched, \\1 a group, everything else as it is.
    """
    out, at = [], 0
    while at < len(written):
        character, following = written[at], written[at + 1:at + 2]
        if character == "\\" and following:
            at += 1
            if following.isdigit():
                if int(following) > groups:
                    raise ShellError(f"sed: the pattern has no group \\{following}")
                out.append(rf"\g<{following}>")
            else:
                out.append({"n": "\n", "t": "\t", "\\": "\\\\"}.get(following, following))
        else:
            out.append({"&": r"\g<0>", "\\": r"\\"}.get(character, character))
        at += 1
    return "".join(out)


def _edited(shell: Session, edits: list[_Edit], lines: list[str], *, is_quiet: bool) -> list[str]:
    """
    The lines after every command has run on each in turn.
    """
    written: list[str] = []
    for number, line in enumerate(lines, 1):
        shell.meter.use(len(line))
        is_kept, is_done = True, False
        for edit in edits:
            if not edit.is_for(number, line, len(lines)):
                continue
            if edit.action == "p":
                written.append(line)
            elif edit.action == "d":
                is_kept = False
                break
            elif edit.action == "q":
                is_done = True
                break
            elif edit.pattern is not None:
                line, times = edit.pattern.sub(edit.replacement, line, count=edit.times)
                written += [line] if times and edit.is_printing else []
        if is_kept and not is_quiet:
            written += line.split("\n")
        if is_done:
            break
    return written


def run_sed(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    sed -n '10,40p' file, sed '/debug/d', sed -E 's/old/new/g': lines by number or pattern, or their text swapped.
    """
    if any(arg == "-i" or arg.startswith(("-i.", "--in-place")) for arg in args):
        raise ShellError("sed: -i would change a file, and this shell only reads")
    given = read_flags("sed", args, _SED)
    scripts = given.values("e") or given.words[:1]
    paths = given.words if given.values("e") else given.words[1:]
    if not scripts:
        raise ShellError("sed: give a script, like: sed -n '10,40p' app.py")
    text, is_extended = "\n".join(scripts), given.has("Er")
    out = Output()
    lines = [line for _, each in shell.inputs("sed", paths, piped) for line in each]
    out.lines = _edited(shell, _Script(text, is_extended=is_extended).edits(), lines, is_quiet=given.has("n"))
    return out
