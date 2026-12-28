"""
The commands that shape lines (cat, head, tail, wc, sort, uniq, cut, tr, nl, tac, echo) and the ones that join or
compare (xargs, diff, cd, pwd). Each takes the session, its words and the lines piped into it.
"""

from __future__ import annotations

import difflib
import re
from collections import Counter
from itertools import groupby
from typing import Callable

from .options import Flags, Given, read_flags
from .reading import ShellError
from .session import Output, Session

_CAT = Flags(switches="n", ignored="besuvAET", longs={"number": "n"})
_ENDS = Flags(switches="q", valued="nc", ignored="vfF", number="n", longs={"lines": "n", "bytes": "c", "quiet": "q"})
_WC = Flags(switches="lwcm", longs={"lines": "l", "words": "w", "bytes": "c", "chars": "m"})
_SORT = Flags(switches="nrufhV", valued="kt", ignored="bsgdi",
              longs={"numeric-sort": "n", "reverse": "r", "unique": "u", "ignore-case": "f", "key": "k",
                     "field-separator": "t", "human-numeric-sort": "h", "version-sort": "V"})
_UNIQ = Flags(switches="cdui", longs={"count": "c", "repeated": "d", "unique": "u", "ignore-case": "i"})
_CUT = Flags(switches="s", valued="dfcb", longs={"delimiter": "d", "fields": "f", "characters": "c", "bytes": "b",
                                                 "only-delimited": "s", "output-delimiter": "o"})
_TR = Flags(switches="dsc", ignored="C", longs={"delete": "d", "squeeze-repeats": "s", "complement": "c"})
_XARGS = Flags(switches="0r", valued="nId", ignored="tP", longs={"null": "0", "no-run-if-empty": "r", "max-args": "n"})
_DIFF = Flags(switches="rqi", valued="U", ignored="uNabw",
              longs={"unified": "U", "recursive": "r", "brief": "q", "ignore-case": "i"})
_NUMBER = re.compile(r"\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*([KMGT]?)", re.I)
_UNIT = {"": 1, "K": 1024, "M": 1024 ** 2, "G": 1024 ** 3, "T": 1024 ** 4}
_KEY = re.compile(r"(\d+)(?:\.\d+)?([a-zA-Z]*)(?:,(\d+)(?:\.\d+)?([a-zA-Z]*))?")
_SPAN = re.compile(r"(\d*)(-?)(\d*)")
_SETS = {"[:upper:]": "A-Z", "[:lower:]": "a-z", "[:digit:]": "0-9", "[:alpha:]": "A-Za-z", "[:alnum:]": "A-Za-z0-9",
         "[:space:]": " \t\r\n", "[:punct:]": "!\"#$%&'()*+,\\-./:;<=>?@[\\\\]^_`{|}~"}
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", "-": "\0", "0": ""}
_DIFF_LINES = 20_000
_DIFF_CONTEXT = 3
_MOST_RUNS = 200

Command = Callable[[Session, list[str], "list[str] | None"], Output]


def run_cat(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    cat [-n] file ...: the files' lines, one after the other.
    """
    given = read_flags("cat", args, _CAT)
    lines = [line for _, each in shell.inputs("cat", given.words, piped) for line in each]
    if given.has("n"):
        lines = [f"{number:>6}\t{line}" for number, line in enumerate(lines, 1)]
    return Output(lines)


def _ends(shell: Session, given: Given, piped: list[str] | None, cut: Callable[[list[str]], list[str]]) -> Output:
    """
    What head or tail writes: each input cut, under its name when there are several.
    """
    inputs = shell.inputs(given.command, given.words, piped)
    out = Output()
    for name, lines in inputs:
        if len(inputs) > 1 and not given.has("q"):
            out.lines += [*([""] if out.lines else []), f"==> {name} <=="]
        out.lines += cut(lines)
    return out


def run_head(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    head [-n N] [file ...]: the first N lines (10); -n -N all but the last N.
    """
    given = read_flags("head", args, _ENDS)
    if given.has("c"):
        most = given.count("c", 0)
        return _ends(shell, given, piped, lambda lines: "\n".join(lines)[:most].split("\n"))
    most = given.count("n", 10)
    if given.value("n").startswith("-"):
        return _ends(shell, given, piped, lambda lines: lines[:max(0, len(lines) - most)])
    return _ends(shell, given, piped, lambda lines: lines[:most])


def run_tail(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    tail [-n N] [file ...]: the last N lines (10); -n +N from line N on.
    """
    given = read_flags("tail", args, _ENDS)
    if given.has("c"):
        most = given.count("c", 0)
        return _ends(shell, given, piped, lambda lines: "\n".join(lines)[-most:].split("\n") if most else [])
    most = given.count("n", 10)
    if given.value("n").startswith("+"):
        return _ends(shell, given, piped, lambda lines: lines[max(0, most - 1):])
    return _ends(shell, given, piped, lambda lines: lines[-most:] if most else [])


def run_wc(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    wc [-l] [-w] [-c] [file ...]: how many lines, words and characters, with a total for several files.
    """
    given = read_flags("wc", args, _WC)
    asked = [letter for letter in "lwcm" if given.has(letter)] or ["l", "w", "c"]
    counted = []
    for name, lines in shell.inputs("wc", given.words, piped):
        sizes = {"l": len(lines), "w": sum(len(line.split()) for line in lines), "m": sum(len(line) + 1 for line in lines)}
        sizes["c"] = sum(len(line.encode()) + 1 for line in lines)
        counted.append((name, [sizes[letter] for letter in asked]))
    if len(counted) > 1:
        counted.append(("total", [sum(column) for column in zip(*(numbers for _, numbers in counted))]))
    return Output([" ".join([*map(str, numbers), *([name] if name else [])]) for name, numbers in counted])


def leading_number(text: str, *, with_units: bool = False) -> float:
    """
    The number a text starts with, as sort -n reads it (0 for none), and with_units its K, M or G as sort -h does.
    """
    match = _NUMBER.match(text)
    if match is None:
        return 0.0
    return float(match[1]) * (_UNIT[match[2].upper()] if with_units else 1)


def _compared_by(kind: str) -> Callable[[str], object]:
    """
    What sort compares a text by: its number (n), its size (h), its numbers as a version's (V), any case (f) or itself.
    """
    if "n" in kind:
        return leading_number
    if "h" in kind:
        return lambda text: leading_number(text, with_units=True)
    if "V" in kind:
        return lambda text: [(int(part), "") if part.isdigit() else (-1, part) for part in re.split(r"(\d+)", text)]
    return str.lower if "f" in kind else str


def _field_of(key: re.Match[str], separator: str) -> Callable[[str], str]:
    """
    The part of a line a -k key names: fields M to N, or M to the end.
    """
    first, last = int(key[1]) - 1, int(key[3]) if key[3] else None

    def part(line: str) -> str:
        fields = line.split(separator) if separator else line.split()
        return (separator or " ").join(fields[first:last])

    return part


def run_sort(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    sort [-n] [-r] [-u] [-h] [-k FIELD[nr]] [-t SEP] [file ...]: the lines in order.
    """
    given = read_flags("sort", args, _SORT)
    lines = [line for _, each in shell.inputs("sort", given.words, piped) for line in each]
    switches = "".join(letter for letter in "nhVfr" if given.has(letter))
    separator = _unescaped(given.value("t"))
    lines.sort()
    keys = []
    for text in given.values("k"):
        match = _KEY.fullmatch(text)
        if match is None or match[1] == "0":
            raise ShellError(f"sort: -k takes a field like 2, 2n or 1,1, not {text!r}")
        kind = (match[2] + (match[4] or "")) or switches
        keys.append((_field_of(match, separator), kind))
    for part, kind in reversed(keys or [(str, switches)]):
        by = _compared_by(kind)
        lines.sort(key=lambda line: by(part(line)), reverse="r" in kind)  # noqa: B023
    if given.has("u"):
        part, kind = keys[0] if keys else (str, switches)
        by = _compared_by(kind)
        lines = [next(same) for _, same in groupby(lines, key=lambda line: by(part(line)))]
    return Output(lines)


def run_uniq(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    uniq [-c] [-d] [-u] [-i] [file]: lines beside each other that are the same, once each, -c with how many.
    """
    given = read_flags("uniq", args, _UNIQ)
    lines = [line for _, each in shell.inputs("uniq", given.words[:1], piped) for line in each]
    out = Output()
    for _, same in groupby(lines, key=str.lower if given.has("i") else str):
        run = list(same)
        if (given.has("d") and len(run) == 1) or (given.has("u") and len(run) > 1):
            continue
        out.lines.append(f"{len(run):>7} {run[0]}" if given.has("c") else run[0])
    counts = Counter(lines)
    if len(counts) < sum(1 for _ in groupby(lines)):
        shell.note("uniq: the same line is there again further down; sort first to count it once")
    return out


def _spans(text: str) -> list[tuple[int, int | None]]:
    """
    cut's list as (first, after the last) places from 0: '1,3-5,7-' -> [(0, 1), (2, 5), (6, None)].
    """
    spans = []
    for part in text.split(","):
        match = _SPAN.fullmatch(part.strip())
        if match is None or not (match[1] or match[3]):
            raise ShellError(f"cut: a list is like 1, 2,4 or 3-, not {text!r}")
        first = int(match[1] or 1) - 1
        last = first + 1 if not match[2] else int(match[3]) if match[3] else None
        spans.append((max(0, first), last))
    return sorted(spans)


def _picked(items: list[str] | str, spans: list[tuple[int, int | None]]) -> list[str]:
    places = {place for first, last in spans for place in range(first, len(items) if last is None else min(last, len(items)))}
    return [items[place] for place in sorted(places)]


def run_cut(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    cut -d SEP -f LIST, or cut -c LIST [file ...]: fields or characters of each line.
    """
    given = read_flags("cut", args, _CUT)
    lines = [line for _, each in shell.inputs("cut", given.words, piped) for line in each]
    if given.has("cb"):
        spans = _spans(given.value("c") or given.value("b"))
        return Output(["".join(_picked(line, spans)) for line in lines])
    if not given.has("f"):
        raise ShellError("cut: give the fields (-d , -f 1,3) or the characters (-c 1-10)")
    spans, separator = _spans(given.value("f")), _unescaped(given.value("d", "\t"))
    if len(separator) != 1:
        raise ShellError(f"cut: -d takes one character, not {separator!r}; awk splits on spaces")
    if lines and not any(separator in line for line in lines):
        shell.note(f"cut: no line has {separator!r} in it, so they're whole")
    return Output([separator.join(_picked(line.split(separator), spans)) if separator in line else line
                   for line in lines if separator in line or not given.has("s")])


def _unescaped(text: str) -> str:
    return text.replace("\\t", "\t").replace("\\n", "\n")


def _characters(text: str) -> str:
    """
    tr's set as the characters in it: 'a-c' -> 'abc', '[:digit:]' -> '0123456789', '\\n' a line end.
    """
    for name, inside in _SETS.items():
        text = text.replace(name, inside)
    plain = re.sub(r"\\(.)", lambda found: _ESCAPES.get(found[1], found[1]), text)
    spelled = re.sub(r"([^\0])-([^\0])", lambda found: "".join(map(chr, range(ord(found[1]), ord(found[2]) + 1))), plain)
    return spelled.replace("\0", "-")


def _squeezed(text: str, repeated: set[str]) -> str:
    return "".join(character if character in repeated else "".join(same)
                   for character, same in groupby(text))


def run_tr(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    tr [-d] [-s] [-c] SET [SET]: characters swapped, taken out or their repeats squeezed.
    """
    given = read_flags("tr", args, _TR)
    if piped is None:
        raise ShellError("tr: pipe lines into it")
    if not given.words:
        raise ShellError("tr: give the characters, like: tr -d ' ' or tr ',' '\\n'")
    text = "\n".join(piped) + ("\n" if piped else "")
    first = _characters(given.words[0])
    if given.has("c"):
        first = "".join(set(text) - set(first) - {"\n"})
    second = _characters(given.words[1]) if len(given.words) > 1 else ""
    if given.has("d"):
        text = text.translate({ord(character): None for character in first})
        first = second or first
    elif second:
        padded = second + second[-1] * max(0, len(first) - len(second))
        text = text.translate(dict(zip(map(ord, first), padded)))
        first = second
    elif not given.has("s"):
        raise ShellError("tr: give what to put in their place, or -d to take them out")
    if given.has("s"):
        text = _squeezed(text, set(first))
    lines = text.split("\n")
    return Output(lines[:-1] if lines[-1] == "" else lines)


def run_nl(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    nl [file ...]: the lines, numbered.
    """
    return run_cat(shell, ["-n", *(arg for arg in args if arg not in ("-ba", "-b", "a"))], piped)


def run_tac(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    tac [file ...]: the lines, last first.
    """
    return Output(run_cat(shell, args, piped).lines[::-1])


def run_echo(_shell: Session, args: list[str], _piped: list[str] | None) -> Output:
    """
    echo words: a heading between two commands' output.
    """
    words = args[1:] if args[:1] in (["-e"], ["-n"]) else args
    return Output(" ".join(words).split("\n"))


def run_pwd(shell: Session, _args: list[str], _piped: list[str] | None) -> Output:
    """
    pwd: the folder the line is in.
    """
    return Output([shell.folder])


def run_cd(shell: Session, args: list[str], _piped: list[str] | None) -> Output:
    """
    cd folder: where the rest of this command line's paths start.
    """
    found = shell.find(args[0] if args else "/")
    if found.is_file:
        raise ShellError(f"cd: {found.path} is a file")
    shell.folder = found.path
    return Output()


def _xargs_runs(given: Given, items: list[str], command: list[str]) -> list[list[str]]:
    """
    The commands xargs runs: one with every item after it, one per N items (-n), or one per item put in its place (-I).
    """
    if given.has("I"):
        mark = given.value("I")
        return [[word.replace(mark, item) for word in command] for item in items]
    size = max(1, given.count("n", len(items) or 1))
    return [command + items[start:start + size] for start in range(0, len(items), size)]


def xargs(run_words: Callable[[Session, list[str], list[str] | None], Output]) -> Command:
    """
    The command xargs, which runs another with run_words.
    """

    def run(shell: Session, args: list[str], piped: list[str] | None) -> Output:
        """
        xargs [-n N] [-I {}] command: runs a command with the piped lines as its words.
        """
        at = 0
        while at < len(args) and args[at].startswith("-"):
            at += 2 if args[at] in ("-n", "-I", "-d", "-P") else 1
        given = read_flags("xargs", args[:at], _XARGS)
        if piped is None:
            raise ShellError("xargs: pipe names into it")
        is_by_line = given.has("I0d")
        items = [item for line in piped for item in ([line] if is_by_line else line.split()) if item]
        if not items:
            shell.note("xargs: nothing was piped in, so it ran nothing")
            return Output()
        runs = _xargs_runs(given, items, args[at:] or ["echo"])
        if len(runs) > _MOST_RUNS:
            raise ShellError(f"xargs: that's {len(runs):,} runs, over {_MOST_RUNS}: filter first, or leave out -I and -n")
        outputs = [run_words(shell, words, None) for words in runs]
        return Output([line for out in outputs for line in out.lines], all(out.is_ok for out in outputs))

    return run


def _file_diff(shell: Session, given: Given, old: tuple[str, list[str]], new: tuple[str, list[str]]) -> list[str]:
    """
    Two files' unified diff, [] when they're the same.
    """
    if max(len(old[1]), len(new[1])) > _DIFF_LINES:
        raise ShellError(f"diff: a file is over {_DIFF_LINES:,} lines")
    shell.meter.use()
    first, second = ([line.lower() for line in lines] if given.has("i") else lines for lines in (old[1], new[1]))
    if first == second:
        return []
    if given.has("q"):
        return [f"Files {old[0]} and {new[0]} differ"]
    around = given.count("U", _DIFF_CONTEXT)
    return [line.rstrip("\n") for line in difflib.unified_diff(old[1], new[1], old[0], new[0], n=around, lineterm="")]


def run_diff(shell: Session, args: list[str], piped: list[str] | None) -> Output:
    """
    diff [-r] [-q] [-U N] old new: what changed between two files, or every file of two folders.
    """
    given = read_flags("diff", args, _DIFF)
    if len(given.words) != 2:
        raise ShellError("diff: give two files, or two folders")
    old, new = given.words
    if "-" in given.words or shell.find(old).is_file:
        first, second = (shell.inputs("diff", [path], piped) for path in (old, new))
        changed = _file_diff(shell, given, first[0], second[0]) if first and second else []
        return Output(changed, not changed)
    before, after = ({name[len(path.rstrip("/")) + 1:]: found for name, found in shell.walk(path)} for path in (old, new))
    out = Output()
    for name in sorted({*before, *after}):
        if name not in before or name not in after:
            out.lines.append(f"Only in {old if name in before else new}: {name}")
            continue
        sides = [(f"{path.rstrip('/')}/{name}", shell.lines(found)) for path, found in ((old, before[name]), (new, after[name]))]
        out.lines += _file_diff(shell, given, *sides)
    return Output(out.lines, not out.lines)
