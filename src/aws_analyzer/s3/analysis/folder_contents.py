"""
Folders found by what they hold: "folders with a file changed in the last 4 hours", "folders where every file is over a
month old", "folders over 10 GB". S3 keeps no date, size or count for a folder, so a FolderTally is fed every file below
a prefix, in any order, and then says which folders the search (name_query.py) keeps.

    tally = FolderTally(parse_name_query("has:newer:4h has:.csv"), "raw/", one_level=True, as_searched=browsed)
    tally.add(contents)          # a listing page's Contents
    tally.found()                # [HeldFolder(key='raw/events/', files=412, size=..., modified=...)]

Each file counts towards one folder: with one_level, the folder right below the prefix it's in, however deep; without,
the folder it's directly in. No AWS calls.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .name_query import KIND_HAS, KIND_ONLY, NameQuery, Searched


@dataclass
class FolderContents:
    """
    What a folder holds: how many files, what they add up to, when the newest changed, and which of the search's
    questions about its files have met a file that settles them (one per _Question).
    """

    files: int = 0
    size: int = 0
    newest: datetime | None = None
    settled: list[bool] = field(default_factory=list)


@dataclass
class HeldFolder:
    """
    A folder a search found, as a search sees it (name_query.Searched): its size is what its files add up to and
    `modified` when the newest changed.
    """

    key: str
    files: int
    size: int
    modified: datetime | None
    kind: str = "folder"
    storage_class: str = ""
    archived: bool = False
    types: list[str] = field(default_factory=list)

    @property
    def name(self) -> str:
        return self.key.rstrip("/").rpartition("/")[2]


def file_item(file: Any) -> dict[str, Any]:
    """
    An ObjectInfo as the listing item FolderTally.add takes.
    """
    return {"Key": file.key, "Size": file.size, "LastModified": file.last_modified, "StorageClass": file.storage_class}


@dataclass
class _Question:
    """
    Something one file settles about its folder: a file that fits `query` (or with `by_a_misfit`, one that doesn't),
    and whether the folder is wanted once such a file turned up, or only while none did.
    """

    query: NameQuery
    by_a_misfit: bool
    wants_one: bool

    def is_settled_by(self, file: Searched) -> bool:
        return self.query.matches(file) != self.by_a_misfit


def _questions(query: NameQuery) -> list[_Question]:
    """
    A search's has: and only: terms as questions. The has: terms are one question, since one file must fit them all,
    and "every file fits" is "no file doesn't".
    """
    held = query.held_terms()
    every = [term.value for term in query.terms if term.kind == KIND_ONLY and not term.negated]
    questions = [_Question(NameQuery(held), by_a_misfit=False, wants_one=True)] if held else []
    if every:
        questions.append(_Question(NameQuery(every), by_a_misfit=True, wants_one=False))
    for term in query.terms:
        if term.negated and term.kind in (KIND_HAS, KIND_ONLY):
            is_only = term.kind == KIND_ONLY
            questions.append(_Question(NameQuery([term.value]), by_a_misfit=is_only, wants_one=is_only))
    return questions


class FolderTally:
    """
    Adds up what each folder below `prefix` holds as its files are listed (see the module's docstring).
    `as_searched(item)` is a listing item ({'Key', 'Size', 'LastModified', 'StorageClass'}) as a search sees it.
    """

    def __init__(self, query: NameQuery, prefix: str, *, one_level: bool, as_searched: Callable[[Any], Searched]):
        self.query, self.prefix, self.one_level, self.as_searched = query, prefix, one_level, as_searched
        self.questions = _questions(query)
        self.needs_a_file = any(term.kind == KIND_ONLY for term in query.terms)
        self.folders: dict[str, FolderContents] = {}

    def folder_of(self, key: str) -> str:
        """
        The folder a key counts towards, '' for one right in the prefix. A folder's own marker ('raw/2026/') is in
        the folder it marks.
        """
        below = key[len(self.prefix):]
        cut = below.find("/") if self.one_level else below.rfind("/")
        return "" if cut < 0 else self.prefix + below[:cut + 1]

    def add(self, items: Iterable[dict[str, Any]]) -> None:
        """
        Counts a listing page's files towards their folders.
        """
        for item in items:
            key = item["Key"]
            folder = self.folder_of(key)
            if not folder:
                continue
            contents = self.folders.get(folder)
            if contents is None:
                contents = self.folders[folder] = FolderContents(settled=[False] * len(self.questions))
            if not key.endswith("/"):
                self._count(contents, item)

    def _count(self, contents: FolderContents, item: dict[str, Any]) -> None:
        contents.files += 1
        contents.size += item.get("Size", 0)
        changed = item.get("LastModified")
        if changed is not None and (contents.newest is None or changed > contents.newest):
            contents.newest = changed
        if all(contents.settled):
            return
        file = self.as_searched(item)
        for place, question in enumerate(self.questions):
            if not contents.settled[place]:
                contents.settled[place] = question.is_settled_by(file)

    def found(self) -> list[HeldFolder]:
        """
        The folders that fit the whole search, in key order. A folder without files that holds folders with some isn't
        an empty one, so it's left out.
        """
        holders = self._holders()
        folders = [HeldFolder(key, contents.files, contents.size, contents.newest)
                   for key, contents in sorted(self.folders.items())
                   if (contents.files or key not in holders) and self._fits(contents)]
        return [folder for folder in folders if self.query.matches(folder)]

    def _fits(self, contents: FolderContents) -> bool:
        if self.needs_a_file and not contents.files:
            return False
        answers = zip(self.questions, contents.settled, strict=True)
        return all(question.wants_one == is_settled for question, is_settled in answers)

    def _holders(self) -> set[str]:
        """
        Every folder that holds, further down, a folder with files.
        """
        holders: set[str] = set()
        for key, contents in self.folders.items():
            above = key.rstrip("/").rpartition("/")[0] if contents.files else ""
            while above and above + "/" not in holders:
                holders.add(above + "/")
                above = above.rpartition("/")[0]
        return holders
