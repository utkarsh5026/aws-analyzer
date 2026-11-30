"""
What S3 says about one file, for the browser's Details tab: GET /api/s3/details?uri=... reads the s3 package's
S3Analyzer.head() (HeadObject and GetObjectTagging) and answers it as data, never as a report: the tiles, advice,
moments and code to copy from s3_advice.py, then facts in plain words in three groups (what the file is, how S3 keeps
it, how it's protected), its own metadata and tags, and its page in the AWS console. Reading it changes nothing.
`object_details` is pure, so a test checks the words without S3.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from datetime import datetime
from email.utils import parsedate_to_datetime
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from ..s3.explorer.navigator import console_url
from ..s3.prices import S3_PRICES
from .runner import ReportRunner
from .s3_advice import Advice, CodeSample, Moment, Tile, code_samples, file_advice, file_moments, summary_tiles
from .s3_files import refusal

STORAGE_WORDS: dict[str, tuple[str, str]] = {
    "STANDARD": ("Standard", "Read any time; the dearest class to keep a gigabyte in."),
    "STANDARD_IA": ("Standard-IA", "Cheaper to keep, but each gigabyte read is charged; billed for 30 days at least."),
    "ONEZONE_IA": ("One Zone-IA", "Kept in one zone only: cheaper, but lost if that zone is. Billed for 30 days at least."),
    "INTELLIGENT_TIERING": ("Intelligent-Tiering", "S3 moves it to a cheaper tier when it isn't read, and back when it is."),
    "GLACIER_IR": ("Glacier Instant Retrieval", "Read in milliseconds, cheap to keep, dearer to read; billed for 90 days at least."),
    "GLACIER": ("Glacier Flexible Retrieval", "Archived: it needs a restore (minutes to hours) before it can be read."),
    "DEEP_ARCHIVE": ("Glacier Deep Archive", "Archived: it needs a restore (12 to 48 hours) before it can be read."),
    "REDUCED_REDUNDANCY": ("Reduced Redundancy", "An old class AWS no longer recommends; Standard is cheaper now."),
    "OUTPOSTS": ("Outposts", "Kept on an AWS Outpost."),
    "EXPRESS_ONEZONE": ("Express One Zone", "A directory bucket for fast reads."),
}
ENCRYPTION_WORDS: dict[str, tuple[str, str]] = {
    "AES256": ("SSE-S3 (AES-256)", "Encrypted at rest with keys S3 manages; reading needs nothing more."),
    "aws:kms": ("SSE-KMS", "Encrypted with a KMS key: reading it also needs kms:Decrypt on that key."),
    "aws:kms:dsse": ("DSSE-KMS", "Two layers of encryption with a KMS key: reading needs kms:Decrypt on it."),
}
NO_ENCRYPTION_HINT = "S3 encrypts every new file since January 2023; this file's headers didn't say how."
LOCK_WORDS = {"GOVERNANCE": "Governance mode", "COMPLIANCE": "Compliance mode"}
NOT_VERSIONED = "null"

_PAIR = re.compile(r'([\w-]+)="([^"]*)"')


@dataclass
class DetailFact:
    """
    One fact about the file: its `label`, its `value` in words, a `hint` saying what it means, a `time` (ISO UTC) the
    page writes in the reader's zone, a `tone` ('warn' or 'ok') when it needs noticing, and `copies` for a value worth
    copying (an ETag, a key ARN).
    """

    label: str
    value: str
    hint: str = ""
    time: str = ""
    tone: str = ""
    copies: bool = False


@dataclass
class DetailGroup:
    """
    Facts under one heading.
    """

    title: str
    facts: list[DetailFact]


@dataclass
class Pair:
    """
    One of the file's own metadata entries or tags.
    """

    key: str
    value: str


@dataclass
class ObjectDetails:
    """
    What S3 says about a file: the tiles it leads with, advice, its moments, code to use it, the groups of facts, its
    own metadata (`x-amz-meta-*`), its tags (None when the role can't read them, with `tags_note` saying why), its
    console page, and which prices the cost was worked out at.
    """

    uri: str
    groups: list[DetailGroup]
    metadata: list[Pair] = field(default_factory=list)
    tags: list[Pair] | None = field(default_factory=list)
    tags_note: str = ""
    summary: list[Tile] = field(default_factory=list)
    advice: list[Advice] = field(default_factory=list)
    moments: list[Moment] = field(default_factory=list)
    samples: list[CodeSample] = field(default_factory=list)
    console: str = ""
    price_note: str = ""


def header_pairs(header: str) -> dict[str, str]:
    """
    'expiry-date="Fri, 23 Dec 2012 00:00:00 GMT", rule-id="r1"' -> {'expiry-date': ..., 'rule-id': 'r1'}: how S3 writes
    the Expiration and Restore headers.
    """
    return dict(_PAIR.findall(header or ""))


def _http_time(text: str) -> str:
    try:
        return parsedate_to_datetime(text).isoformat()
    except (TypeError, ValueError):
        return ""


def _iso(moment: Any) -> str:
    return moment.isoformat() if isinstance(moment, datetime) else ""


def _upload_fact(info: dict[str, Any]) -> DetailFact:
    parts = info.get("multipart_parts")
    if parts:
        return DetailFact("Uploaded", f"In {parts:,} parts", "A multipart upload, so its ETag isn't an MD5 of the file.")
    return DetailFact("Uploaded", "In one piece", "Its ETag is the MD5 of the file, unless it's encrypted with KMS.")


def _what_it_is(info: dict[str, Any]) -> DetailGroup:
    facts = [DetailFact("Content type", info.get("content_type") or "Not set",
                        "" if info.get("content_type") else "Browsers and tools will guess what it is.")]
    if info.get("content_encoding"):
        facts.append(DetailFact("Content encoding", info["content_encoding"], "Undone by the browser when it's read."))
    if info.get("content_disposition"):
        facts.append(DetailFact("Content disposition", info["content_disposition"]))
    if info.get("cache_control"):
        facts.append(DetailFact("Cache control", info["cache_control"]))
    facts.append(_upload_fact(info))
    if info.get("etag"):
        facts.append(DetailFact("ETag", info["etag"], "Changes whenever the file does.", copies=True))
    return DetailGroup("What it is", facts)


def restore_fact(header: str) -> DetailFact | None:
    """
    The Restore header in words: a restore under way, or until when the restored copy can be read.
    """
    if not header:
        return None
    pairs = header_pairs(header)
    if pairs.get("ongoing-request") == "true":
        return DetailFact("Restore", "Under way", "S3 is restoring a copy; it can be read once that's done.",
                          tone="warn")
    until = _http_time(pairs.get("expiry-date", ""))
    return DetailFact("Restore", "Restored copy ready", "The restored copy can be read until this time.", time=until,
                      tone="ok")


def expiration_fact(header: str) -> DetailFact | None:
    """
    The Expiration header in words: when a lifecycle rule deletes the file, and which rule.
    """
    if not header:
        return None
    pairs = header_pairs(header)
    rule = pairs.get("rule-id", "")
    hint = f"The bucket's lifecycle rule '{rule}' deletes it then." if rule else "A lifecycle rule deletes it then."
    return DetailFact("Deleted on", "By a lifecycle rule", hint, time=_http_time(pairs.get("expiry-date", "")),
                      tone="warn")


def _version_fact(version: str | None) -> DetailFact:
    if not version or version == NOT_VERSIONED:
        return DetailFact("Version", "Not versioned", "Overwriting or deleting it can't be undone.")
    return DetailFact("Version", version, "The bucket keeps earlier versions when it's overwritten.", copies=True)


def _how_its_kept(info: dict[str, Any]) -> DetailGroup:
    storage = info.get("storage_class") or "STANDARD"
    name, hint = STORAGE_WORDS.get(storage, (storage.replace("_", " ").title(), ""))
    facts = [DetailFact("Storage class", name, hint)]
    for fact in (restore_fact(info.get("restore", "")), expiration_fact(info.get("lifecycle_expiration", ""))):
        if fact:
            facts.append(fact)
    if info.get("archive_status"):
        facts.append(DetailFact("Archive tier", info["archive_status"].replace("_", " ").title(),
                                "Intelligent-Tiering moved it to an archive tier: it needs a restore to be read.",
                                tone="warn"))
    facts.append(_version_fact(info.get("version_id")))
    if info.get("replication_status"):
        facts.append(DetailFact("Replication", info["replication_status"].title(),
                                "Whether the bucket's replication rule has copied it."))
    return DetailGroup("How S3 keeps it", facts)


def encryption_facts(info: dict[str, Any]) -> list[DetailFact]:
    """
    How the file is encrypted, its KMS key when it has one, and whether an S3 Bucket Key cuts the KMS calls.
    """
    method = info.get("encryption")
    if not method:
        return [DetailFact("Encryption", "Not reported", NO_ENCRYPTION_HINT)]
    value, hint = ENCRYPTION_WORDS.get(method, (method, ""))
    facts = [DetailFact("Encryption", value, hint, tone="ok")]
    if info.get("kms_key"):
        facts.append(DetailFact("KMS key", info["kms_key"], copies=True))
    if info.get("bucket_key_enabled"):
        facts.append(DetailFact("Bucket key", "On", "Fewer KMS requests, so reading costs less."))
    return facts


def _lock_facts(info: dict[str, Any]) -> list[DetailFact]:
    facts = []
    mode = info.get("object_lock_mode")
    if mode:
        facts.append(DetailFact("Object lock", LOCK_WORDS.get(mode, mode),
                                "It can't be deleted or overwritten until this time.",
                                time=_iso(info.get("object_lock_retain_until"))))
    if info.get("legal_hold") == "ON":
        facts.append(DetailFact("Legal hold", "On", "It can't be deleted until the hold is lifted."))
    return facts


def _protection(info: dict[str, Any]) -> DetailGroup:
    return DetailGroup("How it's protected", encryption_facts(info) + _lock_facts(info))


def _pairs(values: dict[str, str]) -> list[Pair]:
    return [Pair(key, value) for key, value in sorted(values.items())]


LIST_PRICES_NOTE = "Estimated at us-east-1 list prices, storage only."
OWN_PRICES_NOTE = "Estimated at the prices you gave, storage only."


def _facts_by_label(groups: list[DetailGroup]) -> dict[str, DetailFact]:
    found = {}
    for group in groups:
        for fact in group.facts:
            found[fact.label] = fact
    return found


def object_details(info: dict[str, Any], prices: dict[str, float] | None = None, *,
                   own_prices: bool = False) -> ObjectDetails:
    """
    S3Analyzer.head()'s answer as the Details tab shows it; `prices` are the analyzer's S3 prices ($ per GB-month by
    class), and `own_prices` says they're the caller's rather than the list prices.
    """
    uri = info.get("uri", "")
    tags = info.get("tags")
    tags_note = "" if tags is not None else "Your AWS role can't read its tags: that needs s3:GetObjectTagging."
    groups = [_what_it_is(info), _how_its_kept(info), _protection(info)]
    storage = info.get("storage_class") or "STANDARD"
    class_name = STORAGE_WORDS.get(storage, (storage.replace("_", " ").title(), ""))[0]
    return ObjectDetails(
        uri=uri,
        groups=groups,
        metadata=_pairs(info.get("metadata") or {}),
        tags=None if tags is None else _pairs(tags),
        tags_note=tags_note,
        summary=summary_tiles(info, class_name, prices),
        advice=file_advice(info, prices),
        moments=file_moments(info, _facts_by_label(groups)),
        samples=code_samples(uri),
        console=console_url(uri) if uri else "",
        price_note=OWN_PRICES_NOTE if own_prices else LIST_PRICES_NOTE,
    )


class S3Details:
    """
    Reads a file's details on the runner's S3 analyzer, so the browser and the S3 commands share their clients.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner

    def details(self, uri: str) -> ObjectDetails:
        """
        What S3 says about the file `uri`.
        """
        core = self.runner.core("s3")
        return object_details(core.head(uri), core.prices, own_prices=core.prices != S3_PRICES)


def add_s3_details_route(app: FastAPI, reader: S3Details, check_token: Callable[..., None]) -> None:
    """
    GET /api/s3/details?uri=s3://bucket/key: the file's details (see the module's docstring); a file that isn't there
    or can't be read answers 404 or 403 with what to do, in `message`.
    """

    @app.get("/api/s3/details", dependencies=[Depends(check_token)])
    async def details(uri: str) -> dict[str, Any]:
        try:
            found = await run_in_threadpool(reader.details, uri)
        except (ClientError, BotoCoreError) as exc:
            problem = refusal(exc, uri)
            raise HTTPException(status_code=problem.status, detail=str(problem)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return asdict(found)
