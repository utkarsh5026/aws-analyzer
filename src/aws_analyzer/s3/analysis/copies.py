"""
Identical files as a clean-up: which folders hold each other's files and how much (`folder_ties`), what one group holds
and why its first file is the one to keep, and the whole of it in a sentence. Pure: it reads a DuplicateReport
(duplicates.py's), however its groups were found.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field

from ..._kit.fmt import Stat, _plural, human_money, human_size
from ..helpers import base_prefix
from ..models import DuplicateFolder, DuplicateGroup, DuplicateReport
from ..prices import ARCHIVE_CLASSES
from .duplicates import duplicate_folders, is_named_a_copy
from .space import SpaceVerdict

WORTH_CLEANING_USD = 1.0


@dataclass
class FolderTie:
    """
    Two folders holding the same files (`source` the one whose files are kept, the same folder twice for copies
    beside each other): how many copies are in `target`, and their bytes.
    """

    source: str
    target: str
    copies: Stat = field(default_factory=Stat)
    cost: float = 0.0


def folder_ties(report: DuplicateReport) -> list[FolderTie]:
    """
    Every pair of folders with a file kept in one and a copy of it in the other, the most copied bytes first.
    """
    ties: dict[tuple[str, str], FolderTie] = {}
    for group in report.groups:
        source = base_prefix(group.keep.key)
        cost = group.monthly_cost / max(1, len(group.copies))
        for copy in group.copies:
            target = base_prefix(copy.key)
            tie = ties.setdefault((source, target), FolderTie(source, target))
            tie.copies.add(copy.size)
            tie.cost += cost
    return sorted(ties.values(), key=lambda tie: (-tie.copies.size, tie.source, tie.target))


def spare_folders(report: DuplicateReport) -> list[DuplicateFolder]:
    """
    Folders where every file is a copy the report wouldn't keep, so the whole folder can go at once.
    """
    copies: dict[str, int] = defaultdict(int)
    for group in report.groups:
        for copy in group.copies:
            copies[base_prefix(copy.key)] += 1
    return [folder for folder in duplicate_folders(report) if folder.files and copies[folder.folder] == folder.files]


def why_kept(group: DuplicateGroup, spare: set[str]) -> str:
    """
    Why a group's first file is the one to keep, in a few words.
    """
    others = group.copies
    if group.keep.storage_class not in ARCHIVE_CLASSES and any(o.storage_class in ARCHIVE_CLASSES for o in others):
        return "the one you can read without a restore"
    if not is_named_a_copy(group.keep.key) and any(is_named_a_copy(copy.key) for copy in others):
        return "the others' paths say they're copies"
    if any(base_prefix(copy.key) in spare for copy in others):
        return "the others are in a folder of copies"
    if all(group.keep.last_modified < copy.last_modified for copy in others):
        return "the oldest, so probably the original"
    return "in the folder with the fewest copies"


def _spare(copies: int) -> str:
    return "1 spare copy" if copies == 1 else f"{copies:,} spare copies"


def copies_verdict(report: DuplicateReport) -> SpaceVerdict:
    """
    What the copies come to, in a sentence: none, or how much would go, and the folder that's all copies.
    """
    files = _plural(report.scanned.count, "file")
    if not report.groups:
        unsure = report.not_compared.count
        detail = f"{files} compared by size and checksum."
        if unsure:
            detail += f" {_plural(unsure, 'file')} could still be copies: their contents weren't read."
        return SpaceVerdict("ok", "No file here is stored twice", detail)
    share = report.reclaimable / max(1, report.scanned.size)
    headline = f"{human_size(report.reclaimable)} here is stored more than once"
    detail = (f"{_spare(report.copies)} of {_plural(len(report.groups), 'file')}, "
              f"{share:.0%} of the folder, an estimated {human_money(report.monthly_cost)} a month.")
    spare = spare_folders(report)
    if spare:
        name = spare[0].folder or "the top level"
        detail += f" Every file in {name} is a copy of one kept elsewhere."
    is_costly = report.monthly_cost >= WORTH_CLEANING_USD
    return SpaceVerdict("warn" if is_costly else "ok", headline, detail)
