"""
The commands' regular expressions as Python's (pure): grep's basic ones, where \\| and \\( are the operators, and the
extended ones of grep -E, rg, sed -E and awk, with POSIX's classes. Python's matcher can take hours on a pattern that
repeats a repeated group, and holds up every other thread meanwhile, so those are refused, and a line is matched on as
much of it as its pattern can take.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterator

from .reading import ShellError

_MOST_PATTERN = 500
_WHOLE_LINE = 1_000_000
_REGEX_LINE = 1000
_WILD_LINE = 250
_MOST_WILD = 4
_MOST_REPEATS = 4
_CLASSES = {"space": r"\s", "digit": r"\d", "alpha": "a-zA-Z", "alnum": "a-zA-Z0-9", "upper": "A-Z", "lower": "a-z",
            "punct": r"!-/:-@\[-`{-~", "xdigit": "0-9A-Fa-f", "blank": r" \t", "word": r"\w"}
_CLASS = re.compile(r"\[:(\w+):\]")
_REPEAT = re.compile(r"[*+]|\{(\d*),?(\d*)\}")
_WILD = re.compile(r"(?:\.|\\[SWDswd]|\[(?:\\.|[^\]\\])+\])(?:[*+]|\{\d+,\})")
_SPECIAL = re.compile(r"[.^$*+?{}\[\]\\|()]")
_SWAPPED = "|(){}+?"


@dataclass(frozen=True)
class LinePattern:
    """
    A pattern ready to match lines, and how much of a line it's matched on.
    """

    source: str
    compiled: re.Pattern[str]
    reach: int = _WHOLE_LINE

    def search(self, line: str) -> re.Match[str] | None:
        return self.compiled.search(line, 0, self.reach)

    def finditer(self, line: str) -> Iterator[re.Match[str]]:
        return self.compiled.finditer(line, 0, self.reach)

    def sub(self, replacement: str, line: str, *, count: int = 0) -> tuple[str, int]:
        """
        The line with what matches replaced, and how many times. What's past the pattern's reach stays as it is.
        """
        changed, times = self.compiled.subn(replacement, line[:self.reach], count=count)
        return changed + line[self.reach:], times

    def in_any_case(self) -> LinePattern:
        return LinePattern(self.source, re.compile(self.compiled.pattern, self.compiled.flags | re.IGNORECASE), self.reach)


def from_basic(pattern: str) -> str:
    """
    A basic regular expression as an extended one: grep 'a\\|b' -> 'a|b', and a plain | ( ) { } + ? matches itself.
    """
    out, at, in_brackets = [], 0, False
    while at < len(pattern):
        character, following = pattern[at], pattern[at + 1:at + 2]
        if in_brackets:
            out.append(character)
            in_brackets = character != "]" or "".join(out).endswith(("[]", "[^]"))
        elif character == "\\" and following:
            out.append(following if following in _SWAPPED else character + following)
            at += 1
        elif character in _SWAPPED:
            out.append("\\" + character)
        else:
            in_brackets = character == "["
            out.append(character)
        at += 1
    return "".join(out)


def _as_python(pattern: str) -> str:
    """
    POSIX's [:space:] classes and \\< \\> word edges as Python writes them.
    """
    named = _CLASS.sub(lambda found: _CLASSES.get(found[1], found[0]), pattern)
    return named.replace(r"\<", r"\b").replace(r"\>", r"\b")


def _repeats_a_repeat(pattern: str) -> bool:
    """
    Whether a group that repeats something, or chooses between things, is itself repeated without a small limit:
    '(a+)+', '((a|b)*)*'. '([0-9]+\\.){3}' is fine.
    """
    bare = re.sub(r"\\.", "_", pattern)
    bare = re.sub(r"\[[^\]]+\]", "_", bare)
    is_risky = [False]
    for at, character in enumerate(bare):
        if character == "(":
            is_risky.append(False)
        elif character == ")" and len(is_risky) > 1:
            inner = is_risky.pop()
            is_repeated = _is_unbounded(bare, at + 1)
            if inner and is_repeated:
                return True
            is_risky[-1] = is_risky[-1] or inner or is_repeated
        elif character == "|" or _is_unbounded(bare, at):
            is_risky[-1] = True
    return False


def _is_unbounded(bare: str, at: int) -> bool:
    match = _REPEAT.match(bare, at)
    if match is None:
        return False
    if match[0] in "*+":
        return True
    most = match[2] or ("" if "," in match[0] else match[1])
    return not most or int(most) > _MOST_REPEATS


def _reach_of(pattern: str) -> int:
    """
    How much of each line a pattern is matched on, by how many wildcards it repeats ('.*'): each multiplies the time.
    """
    if not _SPECIAL.search(pattern):
        return _WHOLE_LINE
    choices = [pattern] if "(" in pattern else pattern.split("|")
    wild = max(len(_WILD.findall(choice)) for choice in choices)
    if wild > _MOST_WILD:
        raise ShellError(f"{pattern!r} has {wild} repeated wildcards like .*, which is too slow: split it into several "
                         "greps joined by |")
    return _WILD_LINE if wild == _MOST_WILD else _REGEX_LINE


def line_pattern(pattern: str, *, fixed: bool = False, any_case: bool = False, words: bool = False,
                 whole: bool = False) -> LinePattern:
    """
    An extended regular expression (or with fixed=True a plain text) ready to match lines; words=True only as a whole
    word, whole=True only as the whole line. ShellError for one Python can't read or that could take too long.
    """
    if len(pattern) > _MOST_PATTERN:
        raise ShellError(f"the pattern is {len(pattern)} characters: keep it under {_MOST_PATTERN}")
    source = re.escape(pattern) if fixed else _as_python(pattern)
    if not fixed and _repeats_a_repeat(source):
        raise ShellError(f"{pattern!r} repeats a group that repeats or chooses, which can run for hours: write it "
                         "without the outer repeat")
    reach = _WHOLE_LINE if fixed else _reach_of(source)
    if words:
        source = rf"(?<!\w)(?:{source})(?!\w)"
    if whole:
        source = rf"^(?:{source})$"
    try:
        return LinePattern(pattern, re.compile(source, re.IGNORECASE if any_case else re.NOFLAG), reach)
    except re.error as exc:
        raise ShellError(f"{pattern!r} isn't a regular expression: {exc} (grep -F looks for a text as it is)") from None
