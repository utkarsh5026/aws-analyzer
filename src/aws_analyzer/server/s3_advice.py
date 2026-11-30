"""
The answer-first parts of the S3 browser's Details tab, pure: four tiles (size, storage class, what it costs a month to
keep, encryption), advice that names the command to run (a small file billed at a class's minimum, an archived file
that needs a restore, a delete that can't be undone, a content type browsers won't show), the moments in the file's
life (changed, restored until, locked until, deleted by a lifecycle rule) and the code to use it (Python, the AWS CLI,
a link to share). Every command is shown to copy, never run: aws-analyzer only reads.
"""

from __future__ import annotations

import mimetypes
import posixpath
import shlex
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .._kit.fmt import human_money, human_size
from ..s3.analysis.cost import object_monthly_cost
from ..s3.explorer.snippets import file_snippet
from ..s3.helpers import parse_s3_uri
from ..s3.prices import ARCHIVE_CLASSES, MIN_BILLABLE_SIZE

GENERIC_TYPES = {"", "binary/octet-stream", "application/octet-stream"}
SHARE_SECONDS = 3600
RESTORE_DAYS = 7
NOT_VERSIONED = "null"

TIER_WORDS: dict[str, str] = {
    "STANDARD": "Frequent access",
    "INTELLIGENT_TIERING": "Moves by use",
    "STANDARD_IA": "Infrequent access",
    "ONEZONE_IA": "Infrequent, one zone",
    "GLACIER_IR": "Archive, read at once",
    "GLACIER": "Archive, needs a restore",
    "DEEP_ARCHIVE": "Deep archive, needs a restore",
    "REDUCED_REDUNDANCY": "Old class",
    "EXPRESS_ONEZONE": "Fast, one zone",
}


@dataclass
class Tile:
    """
    One of the four numbers the tab leads with: `icon` names the drawing the page puts beside it ('size', 'class',
    'cost', 'lock'), `tone` 'warn' or 'ok' when a piece of advice is about it.
    """

    icon: str
    label: str
    value: str
    sub: str = ""
    tone: str = ""


@dataclass
class Advice:
    """
    Something to do about the file: a `headline` (what's wrong), `detail` (why it matters), and the `command` that
    fixes it, to copy. `level` is 'warn' or 'info'.
    """

    level: str
    headline: str
    detail: str
    command: str = ""


@dataclass
class Moment:
    """
    A time in the file's life, ISO UTC: when it last changed, or a time to come (`is_future`).
    """

    label: str
    time: str
    is_future: bool
    tone: str = ""


@dataclass
class CodeSample:
    """
    Code to copy that uses the file: `language` 'python' or 'shell', with a sentence about it.
    """

    label: str
    language: str
    code: str
    note: str = ""


def _quoted(uri: str) -> str:
    return shlex.quote(uri)


def _iso(moment: Any) -> str:
    return moment.isoformat() if isinstance(moment, datetime) else ""


def is_archived(info: dict[str, Any]) -> bool:
    """
    Whether S3 can't send the file until it's restored: Glacier Flexible Retrieval, Deep Archive or an
    Intelligent-Tiering archive tier, with no restored copy ready.
    """
    in_archive = info.get("storage_class") in ARCHIVE_CLASSES or bool(info.get("archive_status"))
    is_restored = 'ongoing-request="false"' in (info.get("restore") or "")
    return in_archive and not is_restored


def monthly_cost(info: dict[str, Any], prices: dict[str, float] | None = None) -> float | None:
    """
    What the file costs a month to keep in its class (an estimate, with S3's billing minimums).
    """
    return object_monthly_cost(info.get("size") or 0, info.get("storage_class") or "STANDARD", prices)


def billed_minimum(info: dict[str, Any]) -> int:
    """
    The size S3 bills a file smaller than its class's minimum at (128 KB in the infrequent classes), else 0.
    """
    least = MIN_BILLABLE_SIZE.get(info.get("storage_class") or "STANDARD", 0)
    return least if (info.get("size") or 0) < least else 0


def _whole_size(size: int) -> str:
    """
    131072 -> '128 KB': a billing minimum, which is always a whole number of kilobytes.
    """
    return f"{size // 1024:,} KB" if size >= 1024 else human_size(size)


def _cost_tile(info: dict[str, Any], prices: dict[str, float] | None) -> Tile:
    cost = monthly_cost(info, prices)
    if cost is None:
        return Tile("cost", "To keep", "Not known", "No price for this class")
    least = billed_minimum(info)
    sub = f"Billed as {_whole_size(least)}" if least else "A month, estimated"
    return Tile("cost", "To keep", f"{human_money(cost)} / mo", sub, "warn" if least else "")


def _encryption_tile(info: dict[str, Any]) -> Tile:
    method = info.get("encryption")
    if not method:
        return Tile("lock", "Encryption", "Not reported")
    words = {"AES256": "SSE-S3", "aws:kms": "SSE-KMS", "aws:kms:dsse": "DSSE-KMS"}.get(method, method)
    return Tile("lock", "Encryption", "Encrypted", words, "ok")


def summary_tiles(info: dict[str, Any], class_name: str, prices: dict[str, float] | None = None) -> list[Tile]:
    """
    The four tiles the Details tab leads with.
    """
    size = info.get("size") or 0
    storage = info.get("storage_class") or "STANDARD"
    size_tile = Tile("size", "Size", human_size(size), f"{size:,} bytes")
    class_tile = Tile("class", "Storage", class_name, TIER_WORDS.get(storage, ""), "warn" if is_archived(info) else "")
    return [size_tile, class_tile, _cost_tile(info, prices), _encryption_tile(info)]


def _minimum_advice(info: dict[str, Any], uri: str, prices: dict[str, float] | None) -> Advice | None:
    least = billed_minimum(info)
    now = monthly_cost(info, prices)
    in_standard = object_monthly_cost(info.get("size") or 0, "STANDARD", prices)
    if not least or now is None or in_standard is None or now <= in_standard:
        return None
    command = f"aws s3 cp {_quoted(uri)} {_quoted(uri)} --storage-class STANDARD"
    detail = (f"Its class bills every file as {_whole_size(least)} at least, so this one costs more than it would "
              "in Standard. Small files are cheapest in Standard.")
    return Advice("warn", f"Billed as {_whole_size(least)}, though it's {human_size(info.get('size') or 0)}",
                  detail, command)


def _restore_advice(info: dict[str, Any], bucket: str, key: str) -> Advice | None:
    if not is_archived(info):
        return None
    if 'ongoing-request="true"' in (info.get("restore") or ""):
        return Advice("info", "A restore is under way", "S3 is making a copy that can be read; check again later.")
    request = f"Days={RESTORE_DAYS},GlacierJobParameters={{Tier=Standard}}"
    command = (f"aws s3api restore-object --bucket {_quoted(bucket)} --key {_quoted(key)} "
               f"--restore-request '{request}'")
    detail = (f"It's archived, so nothing can read it until a copy is restored (the Standard tier takes hours). "
              f"This keeps the copy {RESTORE_DAYS} days.")
    return Advice("warn", "It can't be read until it's restored", detail, command)


def _versioning_advice(info: dict[str, Any], bucket: str) -> Advice | None:
    version = info.get("version_id")
    if version and version != NOT_VERSIONED:
        return None
    command = (f"aws s3api put-bucket-versioning --bucket {_quoted(bucket)} "
               "--versioning-configuration Status=Enabled")
    detail = "The bucket keeps no earlier versions, so a delete or an overwrite is for good."
    return Advice("info", "A delete can't be undone", detail, command)


def guessed_type(key: str) -> str:
    """
    The Content-Type a file's name suggests ('application/json' for a.json), '' when it says nothing.
    """
    guessed, _ = mimetypes.guess_type(key)
    return guessed or ""


def _content_type_advice(info: dict[str, Any], uri: str, key: str) -> Advice | None:
    given = (info.get("content_type") or "").lower()
    wanted = guessed_type(key)
    if given not in GENERIC_TYPES or not wanted:
        return None
    command = (f"aws s3 cp {_quoted(uri)} {_quoted(uri)} --content-type {wanted} "
               "--metadata-directive REPLACE")
    detail = (f"It was uploaded as {given or 'no type'}, so a browser saves it rather than showing it. "
              f"Its name says {wanted}.")
    return Advice("info", "Browsers won't open it in place", detail, command)


def file_advice(info: dict[str, Any], prices: dict[str, float] | None = None) -> list[Advice]:
    """
    What's worth doing about the file, warnings first, each with the command that does it.
    """
    uri = info.get("uri", "")
    bucket, key = parse_s3_uri(uri)
    found = [
        _restore_advice(info, bucket, key),
        _minimum_advice(info, uri, prices),
        _content_type_advice(info, uri, key),
        _versioning_advice(info, bucket),
    ]
    advice = [each for each in found if each is not None]
    return sorted(advice, key=lambda each: each.level != "warn")


def file_moments(info: dict[str, Any], facts: dict[str, Any]) -> list[Moment]:
    """
    The file's moments in time order: when it changed, then each time to come that `facts` (label -> DetailFact)
    names: a restored copy's end, an object lock's end, a lifecycle deletion.
    """
    moments = []
    changed = _iso(info.get("last_modified"))
    if changed:
        moments.append(Moment("Last changed", changed, False))
    for label, said, tone in (("Restore", "Restored copy ends", "ok"), ("Object lock", "Lock ends", ""),
                              ("Deleted on", "Deleted by a lifecycle rule", "warn")):
        fact = facts.get(label)
        if fact is not None and fact.time:
            moments.append(Moment(said, fact.time, True, tone))
    return sorted(moments, key=lambda moment: moment.time)


def code_samples(uri: str, *, profile: str = "") -> list[CodeSample]:
    """
    Python that reads the file into a notebook (as the S3 explorer writes it), the AWS CLI line that downloads it,
    and the one that makes a link to share for an hour.
    """
    name = posixpath.basename(parse_s3_uri(uri)[1]) or "file"
    python = file_snippet(uri, profile=profile)
    share_note = ("A link anyone can open for an hour, signed with your credentials: it stops working if they "
                  "expire sooner.")
    return [
        CodeSample("Python", "python", python.code, python.note),
        CodeSample("Download", "shell", f"aws s3 cp {_quoted(uri)} ./{_quoted(name)}",
                   "Saves it in the folder you run it from."),
        CodeSample("Share link", "shell", f"aws s3 presign {_quoted(uri)} --expires-in {SHARE_SECONDS}", share_note),
    ]
