"""
Answers to what someone asks next once a knowledge base's page says some files need something, pure: why some aren't
found, and whether its answers can be wrong. The first is about files that never made it into the index, the second
about those searches still find as they used to be. Neither is asked when every file is in and up to date.
"""

from __future__ import annotations

from ..._kit.answers import QuickAnswer
from ..._kit.fmt import _plural
from ..helpers import sync_command
from ..models import FileInventory, KBFile, KnowledgeBaseInfo
from .files import _failure_fix, _named

WHY_MISSING = "Why aren't some files found?"
CAN_BE_WRONG = "Can its answers be wrong?"

_NEVER_IN = ("failed", "new", "skipped", "ignored", "partial")


def _in_states(inventory: FileInventory, *states: str) -> list[KBFile]:
    return [f for f in inventory.files if f.state in states]


def _has_searchable(inventory: FileInventory) -> bool:
    return any(f.searchable for f in inventory.files)


def _reason_point(files: list[KBFile]) -> str:
    """
    Why files in one state aren't found, in the first one's words: 'faq.md, and 2 more like it: Added after ...'.
    """
    more = f", and {len(files) - 1:,} more like it" if len(files) > 1 else ""
    fix = f" {_failure_fix(files[0].reason).replace(' (below)', '')}" if files[0].state == "failed" else ""
    return f"{files[0].name}{more}: {files[0].note}{fix}"


def _sync_points(info: KnowledgeBaseInfo, files: list[KBFile], region: str, does: str) -> list[str]:
    """
    What a sync `does` for these files, with the command that syncs the data source holding the most of them, and how
    many others need one.
    """
    sources = [f.data_source_id for f in files if f.data_source_id]
    if not sources:
        return []
    busiest = max(dict.fromkeys(sources), key=sources.count)
    others = len(set(sources)) - 1
    more = f" {_plural(others, 'other data source')} {'needs' if others == 1 else 'need'} one too." if others else ""
    return [f"A sync {does}: {sync_command(info.id, busiest, region)}.{more}"]


def missing_answer(info: KnowledgeBaseInfo, inventory: FileInventory, region: str) -> QuickAnswer | None:
    """
    Why some files aren't found: each reason with a file it's true of, and the sync that adds the new ones. None when
    every file is in the index.
    """
    missing = _in_states(inventory, *_NEVER_IN)
    if not missing:
        return None
    by_state = [_in_states(inventory, state) for state in _NEVER_IN]
    points = [_reason_point(files) for files in by_state if files]
    points += _sync_points(info, _in_states(inventory, "new"), region, "adds the new ones")
    total = len(inventory.files)
    verb = "isn't" if len(missing) == 1 else "aren't"
    headline = (f"{len(missing):,} of its {_plural(total, 'file')} {verb} fully in the index."
                if _has_searchable(inventory) else "Nothing is in the index yet.")
    return QuickAnswer(WHY_MISSING, headline,
                       ["A search only looks in the index, a copy made at each sync, never in S3 itself.", *points],
                       "bad" if _in_states(inventory, "failed") else "warn")


def wrong_answer(info: KnowledgeBaseInfo, inventory: FileInventory, region: str) -> QuickAnswer | None:
    """
    Whether answers can be wrong: files searches still find as they were before they changed or were deleted, else
    ones it knows nothing of. None when the index matches S3.
    """
    changed = _in_states(inventory, "changed")
    deleted = [f for f in _in_states(inventory, "deleted") if f.searchable]
    if changed or deleted:
        points = []
        if changed:
            points.append(f"It still reads the old copy of {_named(changed)}.")
        if deleted:
            points.append(f"It can still quote {_named(deleted)}, which {'is' if len(deleted) == 1 else 'are'} gone from "
                          "the data source.")
        return QuickAnswer(CAN_BE_WRONG, "Yes: it can answer from files that have changed since.",
                           points + _sync_points(info, changed + deleted, region, "brings it up to date"), "bad")
    missing = _in_states(inventory, *_NEVER_IN)
    if not missing:
        return None
    if not _has_searchable(inventory):
        return QuickAnswer(CAN_BE_WRONG, "It has nothing to answer from yet.",
                           ["None of its files is in the index, so a search finds nothing."], "warn")
    return QuickAnswer(CAN_BE_WRONG, "Incomplete rather than wrong.",
                       [f"It can't use what's in {_named(missing)}, and nothing in an answer says so. What it does "
                        "answer from matches the files it has."], "warn")
