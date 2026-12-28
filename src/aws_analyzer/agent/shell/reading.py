"""
A command line as the shell reads it (pure): parse_line() turns it into Pipelines of Steps, each a list of Words, with
quotes, backslashes, comments, globs, braces, `|`, `;`, `&&` and `||`. What a real shell would do and this one never
does (write a file, run something in the background, expand a variable or a command) is refused by name, so the model
knows what to write instead.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_MOST_CHARACTERS = 4000
_MOST_BRACES = 200
_GLOB_MARKS = "*?["
_SPACES = " \t"
_DISCARDS = re.compile(r"(?:[12&]?>>?\s*/dev/null|2>&1)(?=[\s;|&)]|$)")
_EXPANSION = re.compile(r"\$[A-Za-z_({]")
_BRACES = re.compile(r"\{([^{}]*,[^{}]*)\}")
_JOINS = ("&&", "||", ";", "\n")


class ShellError(Exception):
    """
    A command line, or one of its commands, that can't run, in words that say what to write instead.
    """


@dataclass(frozen=True)
class Word:
    """
    One word of a command: its text, and the glob it stands for when it has a wildcard outside quotes ('' without one),
    with quoted wildcards escaped so they only match themselves.
    """

    text: str
    glob: str = ""


@dataclass(frozen=True)
class Pipeline:
    """
    Commands joined by `|`, each its words, and how the pipeline follows the one before it: ';' always, '&&' when that
    one worked, '||' when it didn't.
    """

    steps: tuple[tuple[Word, ...], ...]
    after: str = ";"


@dataclass
class _Building:
    """
    The word being read: its characters, each with whether it was quoted, and whether there's a word at all ('' in
    quotes is one).
    """

    characters: list[tuple[str, bool]] = field(default_factory=list)
    is_started: bool = False

    def add(self, text: str, *, quoted: bool) -> None:
        self.is_started = True
        self.characters.extend((character, quoted) for character in text)

    def words(self) -> list[Word]:
        """
        The word, or one per choice of its unquoted {a,b}.
        """
        plain = "".join("\0" if quoted and character in "{},*?[" else character for character, quoted in self.characters)
        kept = [character for character, quoted in self.characters if quoted and character in "{},*?["]
        return [_word_of(choice, kept) for choice in _with_braces(plain, kept)]


def _with_braces(plain: str, kept: list[str]) -> list[str]:
    """
    '*.{py,js}' -> ['*.py', '*.js']. A word with quoted marks in it is left as it is: its marks are counted by place.
    """
    if kept or not _BRACES.search(plain):
        return [plain]
    done, waiting = [], [plain]
    while waiting:
        text = waiting.pop(0)
        match = _BRACES.search(text)
        if match is None:
            done.append(text)
        else:
            waiting += [text[:match.start()] + choice + text[match.end():] for choice in match[1].split(",")]
        if len(done) + len(waiting) > _MOST_BRACES:
            raise ShellError("{...} makes too many words: name fewer choices")
    return done


def _word_of(plain: str, kept: list[str]) -> Word:
    """
    A Word from its characters, the quoted marks (written as \\0) put back from `kept`: as they are in its text, and
    escaped in its glob.
    """
    marks = iter(kept)
    text, glob = [], []
    for character in plain:
        real = next(marks) if character == "\0" else character
        text.append(real)
        glob.append(f"[{real}]" if character == "\0" and real in _GLOB_MARKS else real)
    is_glob = any(mark in plain for mark in _GLOB_MARKS)
    return Word("".join(text), "".join(glob) if is_glob else "")


class _LineReader:
    """
    Reads one command line, character by character.
    """

    def __init__(self, line: str):
        self.line = line
        self.at = 0
        self.word = _Building()
        self.words: list[Word] = []
        self.steps: list[tuple[Word, ...]] = []
        self.pipelines: list[Pipeline] = []
        self.after = ";"

    def read(self) -> list[Pipeline]:
        while self.at < len(self.line):
            self._read_next()
        self._end_pipeline("")
        return self.pipelines

    def _read_next(self) -> None:
        character = self.line[self.at]
        if character == "'":
            self._read_single_quotes()
        elif character == '"':
            self._read_double_quotes()
        elif character == "\\":
            self._read_backslash()
        elif character in _SPACES:
            self._end_word()
            self.at += 1
        elif character == "#" and not self.word.is_started:
            end = self.line.find("\n", self.at)
            self.at = len(self.line) if end < 0 else end
        elif not self._read_discard() and not self._read_join():
            self._refuse_expansion(self.at)
            self.word.add(character, quoted=False)
            self.at += 1

    def _read_single_quotes(self) -> None:
        end = self.line.find("'", self.at + 1)
        if end < 0:
            raise ShellError("a ' isn't closed")
        self.word.add(self.line[self.at + 1:end], quoted=True)
        self.word.is_started = True
        self.at = end + 1

    def _read_double_quotes(self) -> None:
        self.word.is_started = True
        self.at += 1
        while self.at < len(self.line):
            character = self.line[self.at]
            if character == '"':
                self.at += 1
                return
            if character == "\\" and self.line[self.at + 1:self.at + 2] in ('"', "\\", "$", "`"):
                self.at += 1
                character = self.line[self.at]
            else:
                self._refuse_expansion(self.at)
            self.word.add(character, quoted=True)
            self.at += 1
        raise ShellError('a " isn\'t closed')

    def _read_backslash(self) -> None:
        following = self.line[self.at + 1:self.at + 2]
        if following and following != "\n":
            self.word.add(following, quoted=True)
        self.at += 2

    def _read_discard(self) -> bool:
        """
        Passes over 2>/dev/null and 2>&1, which change nothing here: what went wrong is always said.
        """
        if self.word.is_started and not self.line[self.at] == ">":
            return False
        match = _DISCARDS.match(self.line, self.at)
        if match is None:
            return False
        self._end_word()
        self.at = match.end()
        return True

    def _read_join(self) -> bool:
        """
        Reads |, ;, &&, || or a new line, and refuses the operators this shell doesn't have.
        """
        rest = self.line[self.at:self.at + 2]
        join = next((mark for mark in _JOINS if rest.startswith(mark)), "")
        if join:
            self._end_pipeline(";" if join == "\n" else join)
            self.at += len(join)
            return True
        if rest[0] == "|":
            self._end_step("|")
            self.at += 1
            return True
        if rest[0] == ">":
            raise ShellError("this shell only reads, so > can't write a file: leave it out, and the output comes back "
                             "as the result")
        if rest[0] == "<":
            raise ShellError("< isn't here: give the file to the command as its last word")
        if rest[0] == "&":
            raise ShellError("nothing runs in the background here: join commands with ; or &&")
        if rest[0] in "()" and not self.word.is_started:
            raise ShellError("( ) groups aren't here: join commands with ; && or |, and quote a pattern that has "
                             "brackets")
        return False

    def _refuse_expansion(self, at: int) -> None:
        if self.line[at] == "`" or _EXPANSION.match(self.line, at):
            raise ShellError("variables and $(...) aren't here: write the value itself, pipe into xargs, and put awk's "
                             "and jq's programs in single quotes")

    def _end_word(self) -> None:
        if self.word.is_started:
            self.words += self.word.words()
        self.word = _Building()

    def _end_step(self, mark: str) -> None:
        self._end_word()
        if not self.words:
            raise ShellError(f"there's no command {'before' if mark else 'after'} {mark or '|'}")
        self.steps.append(tuple(self.words))
        self.words = []

    def _end_pipeline(self, following: str) -> None:
        self._end_word()
        if self.words or self.steps:
            self._end_step("")
            self.pipelines.append(Pipeline(tuple(self.steps), self.after))
        elif following in ("&&", "||"):
            raise ShellError(f"there's no command before {following}")
        elif self.after in ("&&", "||") and not following:
            raise ShellError(f"there's no command after {self.after}")
        else:
            return
        self.steps = []
        self.after = following or ";"


def parse_line(line: str) -> list[Pipeline]:
    """
    A command line's pipelines, in order: "grep -n x app.py | head; ls" -> two. ShellError for one that's empty, too
    long, not closed, or that uses what this shell hasn't got.
    """
    text = line.strip()
    if not text:
        raise ShellError("give a command, like: ls /")
    if len(text) > _MOST_CHARACTERS:
        raise ShellError(f"the command is {len(text):,} characters: keep it under {_MOST_CHARACTERS:,}")
    pipelines = _LineReader(text).read()
    if not pipelines:
        raise ShellError("give a command, like: ls /")
    return pipelines
