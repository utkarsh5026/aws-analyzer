"""
A folder's files counted three more ways as they're listed, so one listing answers more than where the space goes: the
folders two levels down with how old, how cold and of what type each is (a map to colour), every file by size and age
(a field to look for the big and old ones in), and the bytes by age in days and storage class, from which a lifecycle
rule's moves, deletions and savings add up exactly without reading anything again (`rule_effect`). Pure.
"""

from __future__ import annotations

import heapq
from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import Stat, _utcnow, human_size
from ..helpers import GB, KB, MB, base_prefix, parse_s3_uri, relative_key
from ..models import ObjectInfo
from ..prices import (
    ARCHIVE_CLASSES,
    ARCHIVE_INDEX_BYTES,
    MIN_STORAGE_DAYS,
    MIN_TRANSITION_SIZE,
    S3_PRICES,
    S3_TRANSITION_PRICES,
    TRANSITION_ORDER,
)
from .cost import object_monthly_cost
from .space import SpaceVerdict

DAY_SECONDS = 86400
OLDEST_BIN_DAYS = 1825
MOST_CELL_FILES = 25
MOST_RANKED = 100
STILL_DAYS = 90
FIELD_SIZES = [("under 1 KB", KB), ("1 KB to 1 MB", MB), ("1 to 10 MB", 10 * MB), ("10 to 100 MB", 100 * MB),
               ("100 MB to 1 GB", GB), ("1 to 5 GB", 5 * GB), ("over 5 GB", None)]
FIELD_AGES = [("today", 1), ("this week", 7), ("1 to 4 weeks", 30), ("1 to 3 months", 90), ("3 to 12 months", 365),
              ("1 to 3 years", 3 * 365), ("over 3 years", None)]


@dataclass
class MapPlace:
    """
    One folder of the map ('' for the files right in the folder above it): its files, bytes and dollars a month, its
    bytes by storage class and by type, and its bytes times their days since changed, for its average age.
    """

    files: int = 0
    size: int = 0
    cost: float = 0.0
    byte_days: float = 0.0
    classes: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    types: dict[str, int] = field(default_factory=lambda: defaultdict(int))

    @property
    def average_days(self) -> float:
        """
        How long ago its bytes changed, on average.
        """
        return self.byte_days / self.size if self.size else 0.0


@dataclass
class AgeBin:
    """
    The files of one storage class changed the same number of whole days ago, the ones too small for a lifecycle rule
    to move apart: how many, their bytes, their dollars a month, and those dollars times their exact age in days.
    """

    files: int = 0
    size: int = 0
    cost: float = 0.0
    cost_days: float = 0.0


@dataclass
class Cell:
    """
    The files of one size band and one age band, with the largest of them.
    """

    files: int = 0
    size: int = 0
    cost: float = 0.0
    largest: list[tuple[int, int, ObjectInfo]] = field(default_factory=list)


@dataclass
class RuleEffect:
    """
    What a lifecycle rule would do today: files moved and deleted, those old enough to move but too small, dollars a
    month before and after, and what it charges once (the moves' requests, and removals before a class's minimum days).
    """

    moved: Stat = field(default_factory=Stat)
    deleted: Stat = field(default_factory=Stat)
    too_small: Stat = field(default_factory=Stat)
    early: Stat = field(default_factory=Stat)
    cost_before: float = 0.0
    cost_after: float = 0.0
    one_time_cost: float = 0.0


@dataclass(frozen=True)
class RuleTried:
    """
    A lifecycle rule to try: move files `move_after` days after they changed `to` a class, delete them `delete_after`
    days after. None leaves a step out.
    """

    move_after: int | None = None
    to: str = ""
    delete_after: int | None = None


BinKey = tuple[int, str, bool]


def _limits(bands: list[tuple[str, int | None]]) -> list[int]:
    return [upper for _, upper in bands if upper is not None]


class _Ranked:
    """
    The `most` files with the highest ranks, kept while the files stream past in any order.
    """

    def __init__(self, most: int) -> None:
        self.most = most
        self._kept: list[tuple[float, str, ObjectInfo]] = []

    def add(self, obj: ObjectInfo, rank: float) -> None:
        if len(self._kept) < self.most:
            heapq.heappush(self._kept, (rank, obj.key, obj))
        elif rank > self._kept[0][0]:
            heapq.heapreplace(self._kept, (rank, obj.key, obj))

    def files(self) -> list[ObjectInfo]:
        return [obj for _, _, obj in sorted(self._kept, key=lambda kept: (-kept[0], kept[1]))]


class LandscapeBuilder:
    """
    Counts a folder's files into `places`, `cells` and `bins` one at a time, in any order, and keeps the largest,
    newest and oldest of them.
    """

    def __init__(self, uri: str, *, now: datetime | None = None, prices: dict[str, float] | None = None) -> None:
        self.now = now or _utcnow()
        self.prices = S3_PRICES if prices is None else prices
        self._base = base_prefix(parse_s3_uri(uri)[1])
        self.places: dict[tuple[str, str], MapPlace] = defaultdict(MapPlace)
        self.cells: dict[tuple[int, int], Cell] = defaultdict(Cell)
        self.bins: dict[BinKey, AgeBin] = defaultdict(AgeBin)
        self._by_month: dict[tuple[int, int], Stat] = defaultdict(Stat)
        self._place_of: dict[str, MapPlace] = {}
        self._now_seconds = self.now.timestamp()
        self._size_limits, self._age_limits = _limits(FIELD_SIZES), _limits(FIELD_AGES)
        self._largest = _Ranked(MOST_RANKED)
        self._newest = _Ranked(MOST_RANKED)
        self._oldest = _Ranked(MOST_RANKED)

    @property
    def largest(self) -> list[ObjectInfo]:
        return self._largest.files()

    @property
    def newest(self) -> list[ObjectInfo]:
        return self._newest.files()

    @property
    def oldest(self) -> list[ObjectInfo]:
        return self._oldest.files()

    def add(self, obj: ObjectInfo) -> None:
        """
        Counts one file; a folder marker isn't one.
        """
        if obj.is_folder_marker:
            return
        size, storage_class, changed = obj.size, obj.storage_class, obj.last_modified
        written = changed.timestamp()
        days = max(0.0, (self._now_seconds - written) / DAY_SECONDS)
        cost = object_monthly_cost(size, storage_class, self.prices) or 0.0
        self._place(obj, size * days, cost)

        counted = self.bins[(min(int(days), OLDEST_BIN_DAYS), storage_class, size < MIN_TRANSITION_SIZE)]
        counted.files += 1
        counted.size += size
        counted.cost += cost
        counted.cost_days += cost * days

        self._cell(obj, days, cost)
        month = self._by_month[(changed.year, changed.month)]
        month.count += 1
        month.size += size
        self._largest.add(obj, size)
        self._newest.add(obj, written)
        self._oldest.add(obj, -written)

    @property
    def months(self) -> dict[str, Stat]:
        """
        The files by the month they last changed in ('2026-05'), oldest first.
        """
        return {f"{year}-{month:02d}": stat for (year, month), stat in sorted(self._by_month.items())}

    def _place(self, obj: ObjectInfo, byte_days: float, cost: float) -> None:
        folder = obj.key.rpartition("/")[0]
        place = self._place_of.get(folder)
        if place is None:
            place = self._place_of[folder] = self.places[self._outer_inner(folder)]
        size = obj.size
        place.files += 1
        place.size += size
        place.cost += cost
        place.byte_days += byte_days
        place.classes[obj.storage_class] += size
        place.types[obj.extension] += size

    def _outer_inner(self, folder: str) -> tuple[str, str]:
        below = relative_key(f"{folder}/", self._base).split("/")[:-1] if folder else []
        return (f"{below[0]}/" if below else "", f"{below[1]}/" if len(below) > 1 else "")

    def _cell(self, obj: ObjectInfo, days: float, cost: float) -> None:
        size = obj.size
        cell = self.cells[(bisect_right(self._size_limits, size), bisect_right(self._age_limits, days))]
        cell.files += 1
        cell.size += size
        cell.cost += cost
        if len(cell.largest) < MOST_CELL_FILES:
            heapq.heappush(cell.largest, (size, cell.files, obj))
        elif size > cell.largest[0][0]:
            heapq.heapreplace(cell.largest, (size, cell.files, obj))


def field_verdict(landscape: LandscapeBuilder) -> SpaceVerdict:
    """
    How the files lie by size and age, in a sentence: how few of them hold half the bytes, and how much of it all
    hasn't changed in three months.
    """
    files = sum(cell.files for cell in landscape.cells.values())
    size = sum(cell.size for cell in landscape.cells.values())
    if not size:
        return SpaceVerdict("", "There are no files here with anything in them", "Nothing to rank by size or age.")
    still_from = _limits(FIELD_AGES).index(STILL_DAYS) + 1
    still = sum(cell.size for (_, age), cell in landscape.cells.items() if age >= still_from)
    detail = f"{human_size(still)} of it, {still / size:.0%}, hasn't changed in over 3 months."
    held, few = 0, 0
    for obj in landscape.largest:
        held, few = held + obj.size, few + 1
        if held * 2 >= size:
            break
    if held * 2 < size or few * 2 > files:
        return SpaceVerdict("ok", f"No few files stand out among the {files:,} here", detail)
    holds = "1 file holds" if few == 1 else f"{few:,} files hold"
    return SpaceVerdict("ok", f"{holds} half of the {human_size(size)} here", f"There are {files:,} in all. {detail}")


def moved_cost(files: int, size: int, storage_class: str, prices: dict[str, float]) -> float:
    """
    Dollars a month for `files` files of at least 128 KB, `size` bytes in all, once they're in a class: an archive
    class adds its index for each file.
    """
    price = prices.get(storage_class, 0.0)
    if storage_class not in ARCHIVE_CLASSES:
        return size * price / GB
    at_class, at_standard = ARCHIVE_INDEX_BYTES
    return ((size + files * at_class) * price + files * at_standard * prices.get("STANDARD", 0.0)) / GB


def rule_effect(
    bins: dict[BinKey, AgeBin],
    rule: RuleTried,
    *,
    prices: dict[str, float] | None = None,
    transition_prices: dict[str, float] | None = None,
) -> RuleEffect:
    """
    What a rule that moves files after some days and deletes them after more would do to files counted by age: the same
    numbers as simulate_lifecycle_objects() on the files themselves, for days up to OLDEST_BIN_DAYS.
    """
    prices = S3_PRICES if prices is None else prices
    transition_prices = S3_TRANSITION_PRICES if transition_prices is None else transition_prices
    effect, to = RuleEffect(), rule.to
    for (days, storage_class, is_small), counted in bins.items():
        effect.cost_before += counted.cost
        after = counted.cost
        is_deleted = rule.delete_after is not None and days >= rule.delete_after
        is_colder = TRANSITION_ORDER.get(storage_class, 99) < TRANSITION_ORDER.get(to, 0)
        is_due = rule.move_after is not None and days >= rule.move_after and is_colder and not is_deleted
        is_moved = is_due and not is_small
        if is_deleted:
            _tally(effect.deleted, counted)
            after = 0.0
        elif is_moved:
            _tally(effect.moved, counted)
            after = moved_cost(counted.files, counted.size, to, prices)
            effect.one_time_cost += counted.files * transition_prices.get(to, 0.0) / 1000
        elif is_due:
            _tally(effect.too_small, counted)
        minimum = MIN_STORAGE_DAYS.get(storage_class, 0)
        if (is_deleted or is_moved) and days < minimum:
            _tally(effect.early, counted)
            effect.one_time_cost += (counted.cost * minimum - counted.cost_days) / 30
        effect.cost_after += after
    return effect


def _tally(stat: Stat, counted: AgeBin) -> None:
    stat.count += counted.files
    stat.size += counted.size
