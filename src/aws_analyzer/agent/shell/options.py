"""
A command's flags (pure): read_flags() splits a command's words into the flags it was given and the rest, by the Flags
it takes, and says which there are when one isn't there.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .reading import ShellError

_NUMBER_FLAG = re.compile(r"-\d+")


@dataclass(frozen=True)
class Flags:
    """
    The flags a command takes: `switches` (on or off) and `valued` (with a value) by letter, their long names, `ignored`
    letters that change nothing here, and the letter `-20` stands for (head's 'n').
    """

    switches: str = ""
    valued: str = ""
    longs: dict[str, str] = field(default_factory=dict)
    ignored: str = ""
    number: str = ""

    def listed(self) -> str:
        """
        The flags as an error names them: '-i -n -A N'.
        """
        return " ".join([*(f"-{letter}" for letter in self.switches), *(f"-{letter} VALUE" for letter in self.valued)])


@dataclass
class Given:
    """
    The flags a command was given, each letter with its values ([''] for a switch), and its other words.
    """

    command: str
    flags: dict[str, list[str]] = field(default_factory=dict)
    words: list[str] = field(default_factory=list)

    def has(self, letters: str) -> bool:
        return any(letter in self.flags for letter in letters)

    def value(self, letter: str, default: str = "") -> str:
        return self.flags.get(letter, [default])[-1]

    def values(self, letter: str) -> list[str]:
        return self.flags.get(letter, [])

    def count(self, letter: str, default: int) -> int:
        """
        A flag's value as a count. ShellError when it isn't one.
        """
        text = self.value(letter, str(default))
        try:
            return abs(int(text))
        except ValueError:
            raise ShellError(f"{self.command}: -{letter} takes a number, not {text!r}") from None


def _unknown(command: str, flag: str, takes: Flags) -> ShellError:
    listed = takes.listed()
    return ShellError(f"{command}: there's no {flag} here" + (f"; it takes {listed}" if listed else ""))


def _read_long(command: str, args: list[str], at: int, takes: Flags, given: Given) -> int:
    """
    Reads --name, --name=value or --name value at args[at]; the place after it.
    """
    name, has_value, value = args[at][2:].partition("=")
    letter = takes.longs.get(name)
    if letter is None:
        raise _unknown(command, f"--{name}", takes)
    if letter in takes.valued and not has_value:
        at += 1
        if at >= len(args):
            raise ShellError(f"{command}: --{name} needs a value")
        value = args[at]
    if letter and letter not in takes.ignored:
        given.flags.setdefault(letter, []).append(value)
    return at + 1


def _read_short(command: str, args: list[str], at: int, takes: Flags, given: Given) -> int:
    """
    Reads letters run together at args[at] ('-rn', '-A3', '-A 3'); the place after them.
    """
    letters = args[at][1:]
    for place, letter in enumerate(letters):
        if letter in takes.valued:
            value = letters[place + 1:]
            if not value:
                at += 1
                if at >= len(args):
                    raise ShellError(f"{command}: -{letter} needs a value")
                value = args[at]
            given.flags.setdefault(letter, []).append(value)
            break
        if letter in takes.switches:
            given.flags.setdefault(letter, []).append("")
        elif letter not in takes.ignored:
            raise _unknown(command, f"-{letter}", takes)
    return at + 1


def read_flags(command: str, args: list[str], takes: Flags) -> Given:
    """
    A command's flags, anywhere among its words as GNU's tools take them, and its other words. '--' ends the flags.
    """
    given = Given(command)
    at = 0
    while at < len(args):
        arg = args[at]
        if arg == "--":
            given.words += args[at + 1:]
            break
        if takes.number and _NUMBER_FLAG.fullmatch(arg):
            given.flags.setdefault(takes.number, []).append(arg[1:])
            at += 1
        elif arg.startswith("--"):
            at = _read_long(command, args, at, takes, given)
        elif arg.startswith("-") and arg != "-":
            at = _read_short(command, args, at, takes, given)
        else:
            given.words.append(arg)
            at += 1
    return given
