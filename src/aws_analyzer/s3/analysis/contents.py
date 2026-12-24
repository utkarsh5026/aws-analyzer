"""
What's inside a folder's files, as a page draws it: each file with the one word on what's wrong with it, the kinds of
file and what they add up to (rows, pages, words), and the table files whose columns don't match the rest of their
folder, column by column (`table_shapes`). Pure: it reads a FileDetailsReport (details.py's).
"""

from __future__ import annotations

import posixpath
from collections import Counter, defaultdict
from dataclasses import dataclass, field

from ..._kit.fmt import _plural, human_size
from ..models import FileDetailsReport
from .details import _KIND_NAMES, _TABLE_KINDS, FileDetails
from .space import SpaceVerdict

OK, SCANNED, LOCKED, MISNAMED, BROKEN, DRIFTED, EMPTY, ARCHIVED, UNREAD = (
    "ok", "scanned", "locked", "misnamed", "broken", "drifted", "empty", "archived", "unread")
PROBLEMS = (BROKEN, MISNAMED, LOCKED, SCANNED, DRIFTED)
ADDED_UP = ("rows", "pages", "words", "lines", "slides", "cells")


@dataclass
class TableShape:
    """
    Table files in one folder with exactly the same columns: which, how many rows between them, and whether it's the
    folder's usual shape.
    """

    columns: list[str]
    files: list[str]
    rows: int
    is_usual: bool


@dataclass
class ShapedFolder:
    """
    A folder whose table files are one kind but don't all have the same columns: every column any of them has, in
    order, and the shapes, the usual one first.
    """

    folder: str
    kind: str
    columns: list[str]
    shapes: list[TableShape]

    @property
    def odd(self) -> list[str]:
        """
        The files that don't have the usual columns.
        """
        return [key for shape in self.shapes if not shape.is_usual for key in shape.files]


@dataclass
class KindTotal:
    """
    The files of one format: how many, their bytes, how many have a problem, and what's in them added up ({'rows':
    31_000}); `estimated` names the totals with an estimate in them.
    """

    kind: str
    words: str
    files: int = 0
    size: int = 0
    problems: int = 0
    totals: dict[str, int] = field(default_factory=dict)
    estimated: list[str] = field(default_factory=list)


def _tables(report: FileDetailsReport) -> dict[tuple[str, str], list[FileDetails]]:
    groups: dict[tuple[str, str], list[FileDetails]] = defaultdict(list)
    for file in report.files:
        if file.format in _TABLE_KINDS and isinstance(file.facts.get("columns"), list) and not file.error:
            groups[(posixpath.dirname(file.key), file.format or "")].append(file)
    return groups


def table_shapes(report: FileDetailsReport) -> list[ShapedFolder]:
    """
    The folders whose table files don't share one set of columns, those with the most odd files first.
    """
    found: list[ShapedFolder] = []
    for (folder, kind), files in _tables(report).items():
        by_columns: dict[tuple[str, ...], list[FileDetails]] = defaultdict(list)
        for file in files:
            by_columns[tuple(map(str, file.facts["columns"]))].append(file)
        if len(by_columns) < 2:
            continue
        ordered = sorted(by_columns.items(), key=lambda item: -len(item[1]))
        every = list(dict.fromkeys(name for columns, _ in ordered for name in columns))
        shapes = [TableShape(list(columns), [file.key for file in group],
                             sum(file.facts.get("rows") or 0 for file in group), index == 0)
                  for index, (columns, group) in enumerate(ordered)]
        found.append(ShapedFolder(f"{folder}/" if folder else "", kind, every, shapes))
    return sorted(found, key=lambda each: (-len(each.odd), each.folder))


def file_state(file: FileDetails, odd: set[str]) -> str:
    """
    The one word a file's square is coloured by: why it wasn't read, what's wrong with it, or 'ok'.
    """
    if file.skipped:
        return {"empty": EMPTY, "archived": ARCHIVED}.get(file.skipped, UNREAD)
    has_no_words = file.format == "pdf" and file.facts.get("text") is False
    is_only_pictures = file.format == "docx" and file.facts.get("words") == 0 and bool(file.facts.get("pictures"))
    checks = [(bool(file.error), BROKEN), (bool(file.named), MISNAMED), (bool(file.facts.get("locked")), LOCKED),
              (has_no_words or is_only_pictures, SCANNED), (file.key in odd, DRIFTED)]
    return next((state for is_met, state in checks if is_met), OK)


def kind_words(kind: str) -> str:
    """
    A format as a heading: 'pdf' -> 'PDF', 'excel' -> 'Excel workbook'.
    """
    words = _KIND_NAMES.get(kind, "Other").removeprefix("a ").removeprefix("an ")
    return words[:1].upper() + words[1:]


def kind_totals(report: FileDetailsReport, states: dict[str, str]) -> list[KindTotal]:
    """
    The files by format, the most files first, with what's in them added up.
    """
    kinds: dict[str, KindTotal] = {}
    for file in report.files:
        kind = file.format or ""
        total = kinds.setdefault(kind, KindTotal(kind, kind_words(kind)))
        total.files += 1
        total.size += file.size
        total.problems += states[file.key] in PROBLEMS
        for fact in ADDED_UP:
            count = file.facts.get(fact)
            if not isinstance(count, int):
                continue
            total.totals[fact] = total.totals.get(fact, 0) + count
            if file.facts.get(f"{fact}_estimate") and fact not in total.estimated:
                total.estimated.append(fact)
    return sorted(kinds.values(), key=lambda total: (-total.files, total.kind))


STATE_WORDS = {
    BROKEN: "couldn't be read",
    MISNAMED: "not what the name says",
    LOCKED: "locked with a password",
    SCANNED: "scanned, with no text to search",
    DRIFTED: "with columns the rest of the folder doesn't have",
}


def contents_verdict(report: FileDetailsReport, states: dict[str, str]) -> SpaceVerdict:
    """
    How the files look inside, in a sentence: how many would trip a job up and why, or that they all read well.
    """
    if not report.files:
        return SpaceVerdict("", "There are no files here", "Nothing below this folder to look into.")
    counts = Counter(states.values())
    troubled = sum(counts[state] for state in PROBLEMS)
    read = len(report.files) - counts[EMPTY] - counts[ARCHIVED] - counts[UNREAD]
    looked = f"{_plural(read, 'file')} looked into, reading {human_size(report.bytes_read)}"
    if report.truncated:
        looked += ", the first in order of name"
    if not troubled:
        return SpaceVerdict("ok", f"All {_plural(read, 'file')} read well", f"{looked}.")
    why = [f"{counts[state]:,} {STATE_WORDS[state]}" for state in PROBLEMS if counts[state]]
    return SpaceVerdict("warn", f"{_plural(troubled, 'file')} would trip up a job that reads this folder",
                        f"{', '.join(why)}. {looked}.")
