"""
What files on their way into a bucket would do there, worked out before any is sent: the key each one gets, which names
are taken (and a free one beside each), which files are there already, and which of the bucket's event notifications
they set off. No AWS calls: S3Analyzer.plan_arrivals reads what's there, S3Writer sends.
"""

from __future__ import annotations

import posixpath
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.preflight import Preflight

from ..helpers import GB, MB
from ..models import ObjectInfo
from ..prices import ARCHIVE_CLASSES, S3_PRICES
from .notifications import EventNotification

NEW, TAKEN, SAME, BAD = "new", "taken", "same", "bad"
PIECE_BYTES = 8 * MB
MOST_PIECES = 10_000
MOST_UPLOAD_BYTES = PIECE_BYTES * MOST_PIECES
ONE_COPY_BYTES = 5 * GB
KEY_BYTES_MOST = 1024
PUT_PRICE_PER_1000 = 0.005
WHOLE_EVENTS = {"upload": "s3:ObjectCreated:Put", "copy": "s3:ObjectCreated:Copy"}
PARTS_EVENT = "s3:ObjectCreated:CompleteMultipartUpload"
ANY_NEW_OBJECT = "s3:ObjectCreated:*"
FIRST_NUMBER = 2

_CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
_ENDING_RE = re.compile(r"(?<=.)((\.[A-Za-z0-9]{1,9})?\.(gz|bz2|xz|zst)|\.[A-Za-z0-9]{1,9})$", re.IGNORECASE)


@dataclass(frozen=True)
class Incoming:
    """
    A file on its way in: its path below the destination ('backfill/orders.csv') and its size; for a copy, also where
    it comes from, its ETag and its storage class.
    """

    path: str
    size: int
    source: str = ""
    etag: str = ""
    storage_class: str = "STANDARD"


@dataclass
class PlannedFile:
    """
    One file of the plan: the key it gets and its state, NEW, TAKEN (another file has that name: what's there is in
    `there_*`, and `free_key` is a name beside it nobody has), SAME (this very file is there already) or BAD (S3
    can't hold that name, or the file can't be sent: `why`).
    """

    path: str
    key: str
    size: int
    state: str
    free_key: str = ""
    there_size: int | None = None
    there_modified: datetime | None = None
    there_etag: str = ""
    why: str = ""
    source: str = ""
    storage_class: str = "STANDARD"


@dataclass
class Trigger:
    """
    One of the bucket's notifications as the plan's page counts it: what it runs or tells, for which keys, and whether
    a file sent whole (`on_whole`) or in parts (`on_parts`) sets it off.
    """

    target: str
    name: str
    prefix: str
    suffix: str
    on_whole: bool
    on_parts: bool


@dataclass
class ArrivalPlan:
    """
    What would happen to a set of files sent to s3://bucket/prefix: each file's fate, the folders below the prefix
    that are there already, whether the bucket keeps old versions ('Enabled', 'Suspended', 'Disabled', or '' when that
    couldn't be read), what new files set off, and what the cost estimate is made of. `errors` holds the settings that
    couldn't be read, by section, and `access` whether the role may do it (S3Analyzer.arrival_access; None when that
    wasn't asked).
    """

    bucket: str
    prefix: str
    files: list[PlannedFile]
    folders_there: list[str] = field(default_factory=list)
    versioning: str = ""
    triggers: list[Trigger] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)
    storage_price: float = S3_PRICES["STANDARD"]
    put_price: float = PUT_PRICE_PER_1000 / 1000
    parts_over: int = PIECE_BYTES
    access: Preflight | None = None


def path_problem(path: str) -> str:
    """
    Why a file can't have this path below the destination, or '' when it can: a path with '..' or an absolute one
    could land outside it, and S3 tools choke on control characters.
    """
    if not path or path.endswith("/"):
        return "It has no file name."
    if path.startswith("/") or any(part in ("", ".", "..") for part in path.split("/")):
        return "Its path has '..', '.' or an empty folder name in it, so it could land outside the folder."
    if _CONTROL_RE.search(path):
        return "Its name has characters in it that can't be typed or seen."
    return ""


def key_problem(key: str) -> str:
    """
    Why S3 can't hold a file under this key, or '' when it can.
    """
    if len(key.encode("utf-8", "surrogatepass")) > KEY_BYTES_MOST:
        return f"Its path is longer than the {KEY_BYTES_MOST:,} bytes S3 allows."
    return path_problem(key)


def numbered_key(key: str, number: int) -> str:
    """
    'raw/orders.csv.gz' and 2 -> 'raw/orders-2.csv.gz': the number goes before the endings, so the file's type stays
    readable.
    """
    folder, name = posixpath.split(key)
    match = _ENDING_RE.search(name)
    ending = match[0] if match else ""
    stem = name.removesuffix(ending)
    return posixpath.join(folder, f"{stem}-{number}{ending}")


def upload_problem(size: int) -> str:
    if size > MOST_UPLOAD_BYTES:
        return f"It's over {MOST_UPLOAD_BYTES // GB} GB, the most a browser upload takes: use `aws s3 cp` for it."
    return ""


def copy_problem(storage_class: str) -> str:
    if storage_class in ARCHIVE_CLASSES:
        return f"It's archived in {storage_class}: S3 can only copy it once it's restored."
    return ""


def planned_file(incoming: Incoming, prefix: str, there: dict[str, ObjectInfo], claimed: set[str]) -> PlannedFile:
    """
    One file's place in the plan, given what's in the bucket (`there`, by key) and the keys earlier files of the same
    plan got (`claimed`, which this adds to).
    """
    key = prefix + incoming.path
    planned = PlannedFile(incoming.path, key, incoming.size, NEW, source=incoming.source,
                          storage_class=incoming.storage_class)
    problem = path_problem(incoming.path) or key_problem(key)
    if not problem:
        problem = copy_problem(incoming.storage_class) if incoming.source else upload_problem(incoming.size)
    if problem:
        planned.state, planned.why = BAD, problem
        return planned

    found = there.get(key)
    if found:
        planned.there_size, planned.there_modified = found.size, found.last_modified
        planned.there_etag = found.etag or ""
        is_same = bool(incoming.etag) and incoming.etag == found.etag and incoming.size == found.size
        planned.state = SAME if is_same else TAKEN
    elif key in claimed:
        planned.state, planned.why = TAKEN, "Another file you're sending has this name."
    claimed.add(key)
    return planned


def folders_of(paths: Iterable[str]) -> list[str]:
    """
    Every folder the paths go through, each before those inside it: 'a/b/c.csv' -> ['a/', 'a/b/'].
    """
    found: set[str] = set()
    for path in paths:
        parts = path.split("/")[:-1]
        found.update("/".join(parts[: depth + 1]) + "/" for depth in range(len(parts)))
    return sorted(found, key=lambda folder: (folder.count("/"), folder))


def triggers_of(notifications: Iterable[EventNotification], kind: str) -> list[Trigger]:
    """
    The notifications new files can set off, for files that are uploaded ('upload') or copied ('copy').
    """
    triggers = []
    for each in notifications:
        is_any = each.target == "EventBridge" or ANY_NEW_OBJECT in each.events
        on_whole = is_any or WHOLE_EVENTS[kind] in each.events
        on_parts = is_any or PARTS_EVENT in each.events
        if on_whole or on_parts:
            triggers.append(Trigger(each.target, each.name, each.prefix, each.suffix, on_whole, on_parts))
    return triggers
