"""
The commands that find files and lines: ls, find, and grep with its names (egrep, fgrep, rg). grep matches as grep does,
but a search that finds nothing in the case it was typed in is tried in any case, saying so, and one that still finds
nothing gives the words in the files spelled like it.
"""

from __future__ import annotations

import fnmatch
import re
from dataclasses import dataclass, field
from typing import Callable

from ..._kit.fmt import human_size, parse_size
from ..._kit.names import near_words
from .options import Flags, Given, read_flags
from .patterns import LinePattern, from_basic, line_pattern
from .reading import ShellError
from .session import Output, Session
from .tree import Found, Listed

_LS = Flags(switches="lR", ignored="aAh1tSrFGpd", longs={"all": "a", "recursive": "R"})
_GREP = Flags(
    switches="inrRlLcvowxEFPHhqsuS", valued="ABCmegtXD", ignored="sIUaz",
    longs={"ignore-case": "i", "line-number": "n", "recursive": "r", "files-with-matches": "l", "count": "c",
           "files-without-match": "L", "invert-match": "v", "only-matching": "o", "word-regexp": "w",
           "line-regexp": "x", "extended-regexp": "E", "fixed-strings": "F", "perl-regexp": "P", "with-filename": "H",
           "no-filename": "h", "quiet": "q", "silent": "q", "after-context": "A", "before-context": "B", "context": "C",
           "max-count": "m", "regexp": "e", "include": "g", "glob": "g", "exclude": "X", "exclude-dir": "D",
           "color": "s", "colour": "s", "no-heading": "s", "heading": "s", "type": "t", "smart-case": "S",
           "no-messages": "s", "hidden": "s", "no-ignore": "s"})
_TYPES = {"py": ("*.py",), "python": ("*.py",), "js": ("*.js", "*.mjs", "*.cjs", "*.jsx"), "json": ("*.json", "*.jsonl"),
          "ts": ("*.ts", "*.tsx"), "yaml": ("*.yaml", "*.yml"), "sh": ("*.sh",), "java": ("*.java",), "go": ("*.go",),
          "rb": ("*.rb",), "ruby": ("*.rb",), "sql": ("*.sql",), "txt": ("*.txt",), "md": ("*.md",)}
_MOST_CONTEXT = 200


def matches_glob(path: str, glob: str) -> bool:
    """
    Whether a path is one --include, -g or -name means, in any case: by its name, or by the whole path when the glob
    has a folder in it.
    """
    path, glob = path.lower(), glob.lower().removeprefix("**/")
    if "/" in glob:
        return fnmatch.fnmatchcase(path, "*/" + glob.lstrip("/")) or fnmatch.fnmatchcase(path, glob)
    return fnmatch.fnmatchcase(path.rsplit("/", 1)[-1], glob)


def _listed_line(entry: Listed, is_long: bool) -> str:
    name = entry.name + ("/" if entry.is_folder else "")
    info = entry.info
    said = [info.kind and f"({info.kind})", info.about]
    if is_long:
        size = human_size(info.size) if info.size is not None else "-"
        return "  ".join(part for part in (f"{size:>9}", name, *said) if part)
    return "  ".join(part for part in (name, *said) if part)


def run_ls(shell: Session, args: list[str], _piped: list[str] | None) -> Output:
    """
    ls [-l] [-R] [path ...]: a folder's names, folders first and ending in /, with sizes and what's known of each.
    """
    given = read_flags("ls", args, _LS)
    out = Output()
    paths = given.words or ["."]
    for path in paths:
        if given.has("R"):
            out.lines += [name for name, _ in shell.walk(path)]
            continue
        try:
            found = shell.find(path)
        except ShellError as exc:
            shell.problems.append(f"ls: {exc}")
            continue
        if found.info is not None:
            out.lines.append(_listed_line(Listed(path, False, found.info), given.has("l")))
            continue
        out.lines += [f"{path}:"] if len(paths) > 1 else []
        out.lines += [_listed_line(entry, given.has("l")) for entry in shell.tree.listing(found)]
    return out


_Test = Callable[[str, Found | None], bool]
_SIZE = re.compile(r"([+-]?)(\d+)([ckMG]?)")
_SIZE_UNITS = {"": "B", "c": "B", "k": "KB", "M": "MB", "G": "GB"}


@dataclass
class _FindWanted:
    """
    What a find command keeps: any of `choices`, each a list of tests that must all hold, down to `depth` folders.
    """

    depth: int | None = None
    choices: list[list[_Test]] = field(default_factory=lambda: [[]])

    def keeps(self, path: str, found: Found | None) -> bool:
        return any(all(test(path, found) for test in tests) for tests in self.choices)


def _size_test(text: str) -> _Test:
    match = _SIZE.fullmatch(text)
    if match is None:
        raise ShellError(f"find: -size takes +10k or -1M, not {text!r}")
    wanted = parse_size(match[2] + _SIZE_UNITS[match[3]])

    def is_sized(_path: str, found: Found | None) -> bool:
        size = found.info.size if found is not None and found.info is not None else None
        if size is None:
            return False
        return size > wanted if match[1] == "+" else size < wanted if match[1] == "-" else size == wanted

    return is_sized


def _find_test(flag: str, value: str) -> _Test:
    """
    One of find's tests, by its flag. None stands for a folder.
    """
    if flag in ("-name", "-iname"):
        return lambda path, _: fnmatch.fnmatchcase(path.rstrip("/").rsplit("/", 1)[-1].lower(), value.lower())
    if flag in ("-path", "-ipath", "-wholename"):
        return lambda path, _: fnmatch.fnmatchcase(path.lower(), value.lower())
    if flag == "-type" and value in ("f", "d"):
        return lambda _, found: (found is not None) == (value == "f")
    if flag == "-size":
        return _size_test(value)
    if flag in ("-regex", "-iregex"):
        pattern = line_pattern(value, any_case=True, whole=True)
        return lambda path, _: pattern.search(path) is not None
    raise ShellError(f"find: there's no {flag} {value} here; it takes -name -path -type f|d -size -maxdepth -not -o "
                     "(pipe the names into xargs instead of -exec)")


def _negated(test: _Test) -> _Test:
    return lambda path, found: not test(path, found)


def _read_find(args: list[str]) -> tuple[list[str], _FindWanted]:
    """
    find's paths, then what it keeps.
    """
    paths, wanted, at, is_not = [], _FindWanted(), 0, False
    while at < len(args) and not args[at].startswith(("-", "!")):
        paths.append(args[at])
        at += 1
    while at < len(args):
        flag = args[at]
        at += 1
        if flag in ("-print", "-print0", "-a", "-and"):
            continue
        if flag in ("-o", "-or"):
            wanted.choices.append([])
        elif flag in ("!", "-not"):
            is_not = True
        elif at >= len(args):
            raise ShellError(f"find: {flag} needs a value, or isn't here")
        elif flag in ("-maxdepth", "-mindepth"):
            if not args[at].isdigit():
                raise ShellError(f"find: {flag} takes a number")
            wanted.depth = int(args[at]) if flag == "-maxdepth" else wanted.depth
            at += 1
        else:
            test = _find_test(flag, args[at])
            wanted.choices[-1].append(_negated(test) if is_not else test)
            is_not = False
            at += 1
    return paths or ["."], wanted


def run_find(shell: Session, args: list[str], _piped: list[str] | None) -> Output:
    """
    find [path ...] [-name GLOB] [-type f|d] [-size +10k] [-maxdepth N]: every file and folder below, one path a line.
    """
    paths, wanted = _read_find(args)
    out = Output()
    for path in paths:
        base = path.rstrip("/")
        entries: dict[str, Found | None] = {}
        for name, found in shell.walk(path):
            parts = name[len(base):].strip("/").split("/")
            for end in range(1, len(parts)):
                entries.setdefault(f"{base}/{'/'.join(parts[:end])}", None)
            entries[name] = found
        for name, found in entries.items():
            depth = len([part for part in name[len(base):].split("/") if part])
            if (wanted.depth is None or depth <= wanted.depth) and wanted.keeps(name, found):
                out.lines.append(name)
    return out


@dataclass
class _Search:
    """
    One grep: its flags, the pattern, whether lines are led by their file's name, and how many lines matched per file.
    """

    given: Given
    pattern: LinePattern
    with_names: bool = False
    with_numbers: bool = False
    counts: dict[str, int] = field(default_factory=dict)

    def matched(self, lines: list[str], shell: Session) -> list[int]:
        """
        The places of the lines that match (or with -v, don't), at most -m of them.
        """
        is_inverted, most = self.given.has("v"), self.given.count("m", 0)
        found = []
        for place, line in enumerate(lines):
            shell.meter.use()
            if (self.pattern.search(line) is None) == is_inverted:
                found.append(place)
                if most and len(found) >= most:
                    break
        return found

    def lead(self, name: str, place: int, mark: str) -> str:
        named = f"{name}{mark}" if self.with_names else ""
        return f"{named}{place + 1}{mark}" if self.with_numbers else named


def _with_context(search: _Search, name: str, lines: list[str], places: list[int]) -> list[str]:
    """
    The matching lines with the ones around them (-A, -B, -C), '--' between stretches, as grep writes them.
    """
    around = min(search.given.count("C", 0), _MOST_CONTEXT)
    before = min(search.given.count("B", around), _MOST_CONTEXT)
    after = min(search.given.count("A", around), _MOST_CONTEXT)
    if not before and not after:
        return [search.lead(name, place, ":") + lines[place] for place in places]
    shown = sorted({near for place in places for near in range(max(0, place - before), min(len(lines), place + after + 1))})
    matched, written, previous = set(places), [], None
    for place in shown:
        if previous is not None and place > previous + 1:
            written.append("--")
        written.append(search.lead(name, place, ":" if place in matched else "-") + lines[place])
        previous = place
    return written


def _lines_for(search: _Search, name: str, lines: list[str], places: list[int]) -> list[str]:
    """
    What grep writes for one file.
    """
    given = search.given
    if given.has("q"):
        return []
    if given.has("l"):
        return [name or "(standard input)"] if places else []
    if given.has("L"):
        return [] if places else [name or "(standard input)"]
    if given.has("c"):
        return [f"{name}:{len(places)}" if search.with_names else str(len(places))]
    if given.has("o") and not given.has("v"):
        return [search.lead(name, place, ":") + match.group() for place in places
                for match in search.pattern.finditer(lines[place]) if match.group()]
    return _with_context(search, name, lines, places)


def _wanted_files(given: Given, files: list[tuple[str, Found]]) -> list[tuple[str, Found]]:
    """
    The files --include, -g, -t, --exclude and --exclude-dir leave.
    """
    globs = [glob for value in given.values("g") for glob in value.split(",")]
    for kind in given.values("t"):
        globs += _TYPES.get(kind.lower(), (f"*.{kind}",))
    include = [glob for glob in globs if not glob.startswith("!")]
    exclude = [glob[1:] for glob in globs if glob.startswith("!")] + given.values("X")
    folders = given.values("D")
    return [(name, found) for name, found in files
            if (not include or any(matches_glob(name, glob) for glob in include))
            and not any(matches_glob(name, glob) for glob in exclude)
            and not any(fnmatch.fnmatchcase(part, folder.strip("/")) for part in name.split("/")[:-1] for folder in folders)]


def _grep_inputs(shell: Session, search: _Search, paths: list[str], piped: list[str] | None) -> list[tuple[str, list[str]]]:
    """
    What a grep reads: what was piped into it, or its files, a folder searched whether or not -r was given.
    """
    given = search.given
    is_recursive = given.has("rR") or given.command == "rg"
    if not paths and piped is not None:
        return [("", piped)]
    if not paths and not is_recursive:
        raise ShellError(f"{given.command}: name a file or a folder, or pipe lines into it")
    read, has_folder = [], False
    for path in paths or ["."]:
        if path == "-":
            read.append(("(standard input)", piped or []))
            continue
        try:
            files = shell.walk(path)
        except ShellError as exc:
            shell.problems.append(f"{given.command}: {exc}")
            continue
        has_folder = has_folder or [name for name, _ in files] != [path]
        for name, found in _wanted_files(given, files) if files else []:
            _read_into(shell, given, name, found, read, is_named=name == path)
    search.with_names = (has_folder or len(paths) > 1 or given.has("H")) and not given.has("h")
    return read


def _read_into(shell: Session, given: Given, name: str, found: Found,  # noqa: PLR0913
               read: list[tuple[str, list[str]]], *, is_named: bool) -> None:
    """
    Adds a file's lines to what's read. One that can't be read is a problem when it was named, else a note.
    """
    try:
        read.append((name, shell.lines(found)))
    except ShellError as exc:
        if is_named:
            shell.problems.append(f"{given.command}: {exc}")
        else:
            shell.note(f"{given.command}: passed over {exc}")


def _grep_pattern(given: Given) -> LinePattern:
    """
    The pattern a grep looks for: -e's, else its first word, several lines or -e's meaning any of them.
    """
    patterns = given.values("e") or given.words[:1]
    if not given.values("e"):
        given.words = given.words[1:]
    if not patterns:
        raise ShellError(f"{given.command}: give a pattern to look for")
    is_fixed = given.has("F") or given.command == "fgrep"
    is_extended = given.has("EP") or given.command in ("egrep", "rg")
    choices = [line for pattern in patterns for line in pattern.split("\n")]
    any_case = given.has("i") or (given.has("S") and not any(letter.isupper() for letter in "".join(choices)))
    if is_fixed:
        choices = [re.escape(choice) for choice in choices] if len(choices) > 1 else choices
        return line_pattern("|".join(choices), fixed=len(choices) == 1, any_case=any_case, words=given.has("w"),
                            whole=given.has("x"))
    written = [choice if is_extended else from_basic(choice) for choice in choices]
    return line_pattern("|".join(written), any_case=any_case, words=given.has("w"), whole=given.has("x"))


def grep(command: str) -> Callable[[Session, list[str], list[str] | None], Output]:
    """
    The command grep, egrep, fgrep or rg.
    """

    def run(shell: Session, args: list[str], piped: list[str] | None) -> Output:
        """
        grep [-inrlcvowEF] [-A N] [-B N] [-C N] [--include GLOB] PATTERN [path ...]: the lines that match.
        """
        given = read_flags(command, args, _GREP)
        search = _Search(given, _grep_pattern(given))
        inputs = _grep_inputs(shell, search, given.words, piped)
        search.with_numbers = given.has("n") or (command == "rg" and piped is None)
        places = [search.matched(lines, shell) for _, lines in inputs]
        if inputs and not any(places) and not given.has("viL"):
            places = _in_any_case(shell, search, inputs, places)
        return _grep_output(shell, search, inputs, places)

    return run


def _in_any_case(shell: Session, search: _Search, inputs: list[tuple[str, list[str]]],
                 nowhere: list[list[int]]) -> list[list[int]]:
    """
    The matches of a search that found none, looked for in any case, with a note saying so; else words spelled like it.
    """
    search.pattern = search.pattern.in_any_case()
    places = [search.matched(lines, shell) for _, lines in inputs]
    found, typed = sum(map(len, places)), search.pattern.source
    if found:
        shell.note(f"{search.given.command}: nothing has {typed!r} in that case, so this is {found:,} in any case")
        return places
    close = near_words(typed, ("\n".join(lines) for _, lines in inputs))
    shell.note(f"{search.given.command}: nothing matches {typed!r} in any case"
               + (f"; words spelled like it: {', '.join(close)}" if close else ""))
    return nowhere


def _grep_output(shell: Session, search: _Search, inputs: list[tuple[str, list[str]]], places: list[list[int]]) -> Output:
    """
    grep's output over every file, leaving out a folder's files that count 0.
    """
    out = Output(is_ok=any(places) != search.given.has("L"))
    is_counting_many = search.given.has("c") and len(inputs) > 1
    for (name, lines), found in zip(inputs, places):
        if is_counting_many and not found:
            continue
        written = _lines_for(search, name, lines, found)
        shell.meter.use(sum(map(len, written)))
        out.lines += written
    if is_counting_many and not all(places):
        shell.note(f"{search.given.command}: files that count 0 are left out")
    return out
