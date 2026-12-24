"""
Two folders compared, as a page draws them: every subfolder with what's only on one side, what differs and what's the
same (`folder_sides`), each file that isn't the same with which side is newer (`file_differences`), what copying one
way would take, and all of it in a sentence. Pure: it reads a CompareResult (summary.py's compare_objects).
"""

from __future__ import annotations

import shlex
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import Stat, _plural, human_size
from ..helpers import parse_s3_uri, relative_key
from ..models import CompareResult, ObjectInfo
from .space import SpaceVerdict
from .summary import folder_of

ONLY_A, ONLY_B, DIFFERENT, UNSURE = "only_a", "only_b", "different", "unsure"


@dataclass
class FolderSides:
    """
    One subfolder on both sides ('' for the files right in the folders): what's only in A, only in B, different (by
    A's sizes), the same and unsure.
    """

    folder: str
    only_a: Stat = field(default_factory=Stat)
    only_b: Stat = field(default_factory=Stat)
    different: Stat = field(default_factory=Stat)
    same: Stat = field(default_factory=Stat)
    unsure: Stat = field(default_factory=Stat)

    @property
    def off(self) -> int:
        """
        How many of its files aren't known to be the same on both sides.
        """
        return self.only_a.count + self.only_b.count + self.different.count + self.unsure.count


@dataclass
class FileDifference:
    """
    A file that isn't the same on both sides, by its path below them: how, its size and time on each side it's on, and
    the side whose copy changed last ('a', 'b' or '').
    """

    path: str
    kind: str
    size_a: int | None = None
    size_b: int | None = None
    modified_a: datetime | None = None
    modified_b: datetime | None = None
    newer: str = ""


@dataclass
class CopyWay:
    """
    What copying one side onto the other would send: files missing there and files that are newer here, their bytes,
    how many newer files there it would write over with older ones, and the command that does it (a dry run first).
    """

    source: str
    target: str
    files: int
    size: int
    writes_over_newer: int
    command: str


def folder_sides(result: CompareResult) -> list[FolderSides]:
    """
    Every subfolder of either side, those with the most files to look at first.
    """
    prefix_a, prefix_b = parse_s3_uri(result.uri_a)[1], parse_s3_uri(result.uri_b)[1]
    sides: dict[str, FolderSides] = {}

    def side_of(obj: ObjectInfo, prefix: str) -> FolderSides:
        folder = folder_of(obj.key, prefix)
        return sides.setdefault(folder, FolderSides(folder))

    for obj in result.only_in_a:
        side_of(obj, prefix_a).only_a.add(obj.size)
    for obj in result.only_in_b:
        side_of(obj, prefix_b).only_b.add(obj.size)
    for obj, _ in result.different:
        side_of(obj, prefix_a).different.add(obj.size)
    for obj in result.same:
        side_of(obj, prefix_a).same.add(obj.size)
    for obj, _ in result.unsure:
        side_of(obj, prefix_a).unsure.add(obj.size)
    return sorted(sides.values(), key=lambda each: (-each.off, each.folder))


def _pair(kind: str, path: str, a: ObjectInfo, b: ObjectInfo) -> FileDifference:
    newer = "" if a.last_modified == b.last_modified else "a" if a.last_modified > b.last_modified else "b"
    return FileDifference(path, kind, a.size, b.size, a.last_modified, b.last_modified, newer)


def file_differences(result: CompareResult) -> list[FileDifference]:
    """
    The files that aren't the same: changed ones first, then those on one side only, then those size alone can't settle.
    """
    prefix_a, prefix_b = parse_s3_uri(result.uri_a)[1], parse_s3_uri(result.uri_b)[1]
    changed = [_pair(DIFFERENT, relative_key(a.key, prefix_a), a, b) for a, b in result.different]
    only_a = [FileDifference(relative_key(obj.key, prefix_a), ONLY_A, size_a=obj.size, modified_a=obj.last_modified)
              for obj in result.only_in_a]
    only_b = [FileDifference(relative_key(obj.key, prefix_b), ONLY_B, size_b=obj.size, modified_b=obj.last_modified)
              for obj in result.only_in_b]
    unsure = [_pair(UNSURE, relative_key(a.key, prefix_a), a, b) for a, b in result.unsure]
    return [*changed, *only_a, *only_b, *unsure]


def copy_ways(result: CompareResult) -> list[CopyWay]:
    """
    Copying A onto B, and B onto A, as `aws s3 sync` would.
    """
    resized = [(a, b) for a, b in result.different if a.size != b.size]
    reworked = [(a, b) for a, b in result.different if a.size == b.size]
    a_to_b = [a for a, _ in resized] + [a for a, b in reworked if a.last_modified > b.last_modified]
    b_to_a = [b for _, b in resized] + [b for a, b in reworked if b.last_modified > a.last_modified]
    over_b = sum(b.last_modified > a.last_modified for a, b in resized)
    over_a = sum(a.last_modified > b.last_modified for a, b in resized)
    return [_way(result.uri_a, result.uri_b, [*result.only_in_a, *a_to_b], over_b),
            _way(result.uri_b, result.uri_a, [*result.only_in_b, *b_to_a], over_a)]


def _way(source: str, target: str, sent: list[ObjectInfo], writes_over_newer: int) -> CopyWay:
    command = f"aws s3 sync {shlex.quote(source)} {shlex.quote(target)} --dryrun"
    return CopyWay(source, target, len(sent), sum(obj.size for obj in sent), writes_over_newer, command)


def side_names(uri_a: str, uri_b: str) -> tuple[str, str]:
    """
    What to call the two folders: their names, their paths when those are the same, or their buckets'.
    """
    (bucket_a, prefix_a), (bucket_b, prefix_b) = parse_s3_uri(uri_a), parse_s3_uri(uri_b)
    named = [(_last(prefix_a or bucket_a), _last(prefix_b or bucket_b)), (prefix_a.rstrip("/"), prefix_b.rstrip("/")),
             (bucket_a, bucket_b)]
    return next(((a, b) for a, b in named if a and b and a != b), (uri_a, uri_b))


def _last(path: str) -> str:
    return path.rstrip("/").rsplit("/", 1)[-1]


def sync_verdict(result: CompareResult) -> SpaceVerdict:
    """
    How the two folders stand, in a sentence: the same, one missing some of the other's files, or nothing in common.
    """
    a, b = side_names(result.uri_a, result.uri_b)
    only_a, only_b, changed = len(result.only_in_a), len(result.only_in_b), len(result.different)
    in_both = result.identical + result.unverifiable + changed
    if not in_both and not only_a and not only_b:
        return SpaceVerdict("", "Both folders are empty", "There's nothing to compare.")
    same = f"{_plural(result.identical, 'file')} the same"
    if result.unverifiable:
        same += f", {result.unverifiable:,} of the same size whose checksums can't settle it"
    if not (only_a or only_b or changed):
        return SpaceVerdict("ok", f"{b} holds everything {a} does", f"Nothing is missing or changed: {same}.")
    if not in_both:
        return SpaceVerdict("", f"{a} and {b} have no file in common",
                            f"{_plural(only_a, 'file')} only in {a}, {only_b:,} only in {b}. Files are matched by their "
                            "path below each folder: one level up or down may line them up.")
    missing = human_size(sum(obj.size for obj in result.only_in_a))
    if only_a and not only_b and not changed:
        return SpaceVerdict("warn", f"{b} is missing {_plural(only_a, 'file')} that {a} has", f"{missing} to copy. {same}.")
    if only_b and not only_a and not changed:
        return SpaceVerdict("ok", f"{b} has everything in {a}, and {only_b:,} more", f"{same}.")
    words = [f"{changed:,} changed" if changed else "", f"{only_a:,} only in {a}" if only_a else "",
             f"{only_b:,} only in {b}" if only_b else ""]
    off = only_a + only_b + changed
    return SpaceVerdict("warn", f"{_plural(off, 'file')} {'differs' if off == 1 else 'differ'} between {a} and {b}",
                        f"{', '.join(word for word in words if word)}; {same}.")
