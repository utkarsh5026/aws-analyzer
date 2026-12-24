"""
What fills the disk, told for the web page: the folder measured as tiles (the largest folders opened up, caches and
trash on their own), the big files nobody has changed in months, what a bigger disk costs, and the verdict.
"""

from __future__ import annotations

import math
import os
import shlex
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import _utcnow, human_size

from ..helpers import GB
from ..models import DiskEntry, DiskReport, Environment
from ..prices import SAGEMAKER_PRICES
from .common import TabVerdict, _full

MOST_TILES = 10
OPENED_SHARE = 0.08
NEARLY_FULL = 0.95
WORTH_CLEARING = 100 * 1024**2
STALE_DAYS = 90
STALE_BYTES = GB
CLEARABLE = "clearable"
FOLDER = "folder"


@dataclass
class DiskTile:
    """
    A part of the folder measured: a folder (its whole `path`, its size less the caches and trash inside), the files
    loose in one, or a kind of cache or trash ('clearable').
    """

    label: str
    path: str
    size: int
    kind: str


@dataclass
class BigFile:
    """
    One of the largest files: its size, when it last changed, and, when it's big and hasn't changed in STALE_DAYS, the
    command that copies it to S3.
    """

    path: str
    size: int
    modified: datetime | None
    is_stale: bool
    move: str = ""


@dataclass
class BiggerDisk:
    """
    What a disk twice the size takes: its size, what it adds a month, and the command (stop the notebook first).
    """

    size_gb: int
    extra_month: float
    command: str


@dataclass
class DiskStory:
    """
    The Disk tab: its verdict, tiles, largest files, the caches' total, the stale files' total with what they cost here
    and in S3 a month, and a bigger disk (None when it's elastic or this isn't a notebook whose disk can grow).
    """

    verdict: TabVerdict
    tiles: list[DiskTile] = field(default_factory=list)
    files: list[BigFile] = field(default_factory=list)
    clearable: int = 0
    stale: int = 0
    stale_size: int = 0
    stale_here_month: float = 0.0
    stale_s3_month: float = 0.0
    bigger: BiggerDisk | None = None


def _relative(path: str, root: str) -> str:
    return path[len(root):].strip("/") if path.startswith(root) else path.strip("/")


def _cache_sizes(report: DiskReport) -> dict[str, int]:
    """
    The size of each cache or trash folder, by its path in the folder measured.
    """
    sizes: dict[str, int] = {}
    for item in report.clearable:
        paths = [_relative(path, report.path) for path in item.paths]
        for path in paths:
            entry = report.folders.get(path)
            sizes[path] = item.size if len(paths) == 1 else entry.size if entry else 0
    return sizes


def _own_size(entry: DiskEntry, caches: dict[str, int]) -> int:
    """
    A folder's size without the caches and trash in it.
    """
    inside = sum(size for path, size in caches.items() if path == entry.path or path.startswith(f"{entry.path}/"))
    return max(entry.size - inside, 0)


def _opened(tile: DiskTile, report: DiskReport, caches: dict[str, int]) -> list[DiskTile]:
    """
    A folder's tile as its folders' tiles and one for the files loose in it; itself when there's nothing to open.
    """
    depth = tile.path.count("/") + 1
    children = [entry for path, entry in report.folders.items()
                if path.startswith(f"{tile.path}/") and path.count("/") == depth]
    tiles = [DiskTile(f"{entry.path}/", entry.path, _own_size(entry, caches), FOLDER) for entry in children]
    tiles = [each for each in tiles if each.size]
    if not tiles:
        return [tile]
    loose = tile.size - sum(each.size for each in tiles)
    return tiles + ([DiskTile(f"files in {tile.path}/", tile.path, loose, "files")] if loose > 0 else [])


def disk_tiles(report: DiskReport) -> list[DiskTile]:
    """
    The folder measured as at most about MOST_TILES parts, largest first: its top folders, the largest opened into
    their own folders while there's room, and each kind of cache or trash apart. Each path is whole, so disk() can
    measure it.
    """
    caches = _cache_sizes(report)
    tiles = [DiskTile(f"{entry.path}/", entry.path, _own_size(entry, caches), FOLDER)
             for entry in report.folders.values() if "/" not in entry.path]
    loose = report.total.size - sum(entry.size for entry in report.folders.values() if "/" not in entry.path)
    tiles = [tile for tile in tiles if tile.size]
    closed: set[str] = set()
    while len(tiles) < MOST_TILES:
        big = [tile for tile in tiles if tile.kind == FOLDER and tile.path not in closed
               and tile.size >= OPENED_SHARE * max(report.total.size, 1)]
        if not big:
            break
        largest = max(big, key=lambda tile: tile.size)
        opened = _opened(largest, report, caches)
        if opened == [largest]:
            closed.add(largest.path)
        tiles = [tile for tile in tiles if tile is not largest] + opened
    if loose > 0:
        tiles.append(DiskTile("loose files", "", loose, "files"))
    for tile in tiles:
        tile.path = os.path.join(report.path, tile.path) if tile.path else ""
    tiles += [DiskTile(item.what, "", item.size, CLEARABLE) for item in report.clearable]
    return sorted(tiles, key=lambda tile: -tile.size)


def _big_files(report: DiskReport, now: datetime) -> list[BigFile]:
    files = []
    for entry in report.largest:
        days = (now - entry.modified).days if entry.modified else 0
        is_stale = entry.size >= STALE_BYTES and days >= STALE_DAYS
        where = shlex.quote(os.path.join(report.path, entry.path))
        move = f"aws s3 cp {where} s3://YOUR-BUCKET/{shlex.quote(entry.path)}" if is_stale else ""
        files.append(BigFile(entry.path, entry.size, entry.modified, is_stale, move))
    return files


def bigger_disk(report: DiskReport, env: Environment, prices: dict[str, float]) -> BiggerDisk | None:
    """
    A disk twice the size of this one, in whole tens of GB: what it adds a month and the command that sets it.
    """
    volume = report.volume
    if volume is None or volume.elastic:
        return None
    size = max(math.ceil(volume.total / GB * 2 / 10) * 10, 10)
    extra = size - volume.total / GB
    if env.kind == "notebook instance" and env.name:
        command = (f"aws sagemaker update-notebook-instance --notebook-instance-name {env.name} "
                   f"--volume-size-in-gb {size}")
        return BiggerDisk(size, extra * prices.get("notebook_storage", 0.0), command)
    if env.kind == "studio" and env.space and env.domain_id:
        command = (f"aws sagemaker update-space --domain-id {env.domain_id} --space-name {env.space} --space-settings "
                   f"SpaceStorageSettings={{EbsStorageSettings={{EbsVolumeSizeInGb={size}}}}}")
        return BiggerDisk(size, extra * prices.get("space_storage", 0.0), command)
    return None


def disk_verdict(report: DiskReport) -> TabVerdict:
    """
    How full the disk is and how much of it can go at once.
    """
    volume = report.volume
    clearable = sum(item.size for item in report.clearable)
    can_clear = f"{human_size(clearable)} of it is safe to clear" if clearable >= WORTH_CLEARING else ""
    if volume is None or volume.elastic:
        detail = "This disk grows as needed, so it never fills" if volume else ""
        return TabVerdict(f"{human_size(report.total.size)} in this folder{f', and {can_clear}' if can_clear else ''}.",
                          detail, "")
    free = f"{human_size(volume.free)} free of {human_size(volume.total)}"
    share = f"{volume.share:.0%} full"
    if not _full(volume.share):
        return TabVerdict(f"The disk has room: it's {share}{f', and {can_clear}' if can_clear else ''}.", free, "ok")
    detail = f"{free} · when it fills, saving notebooks and installing packages fail"
    tone = "bad" if volume.share >= NEARLY_FULL else "warn"
    return TabVerdict(f"The disk is {share}{f', and {can_clear}' if can_clear else ''}.", detail, tone)


def disk_story(report: DiskReport, env: Environment, prices: dict[str, float] | None = None,
               now: datetime | None = None) -> DiskStory:
    """
    disk()'s report as the page tells it.
    """
    prices = SAGEMAKER_PRICES if prices is None else prices
    now = now or _utcnow()
    files = _big_files(report, now)
    stale = [file for file in files if file.is_stale]
    stale_size = sum(file.size for file in stale)
    here = prices.get("notebook_storage" if env.kind == "notebook instance" else "space_storage", 0.0)
    return DiskStory(
        verdict=disk_verdict(report), tiles=disk_tiles(report), files=files,
        clearable=sum(item.size for item in report.clearable), stale=len(stale), stale_size=stale_size,
        stale_here_month=stale_size / GB * here, stale_s3_month=stale_size / GB * prices.get("s3_storage", 0.0),
        bigger=bigger_disk(report, env, prices))


