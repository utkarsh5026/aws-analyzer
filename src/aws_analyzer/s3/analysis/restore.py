"""
Getting archived files back (S3 Glacier Flexible Retrieval and Deep Archive): what each retrieval speed costs and how
long it takes for a set of files, the commands that start it, and where each file is (archived, restoring, restored
until when). Pure: the files come from a listing, their state from HeadObject's Restore header.
"""

from __future__ import annotations

import re
import shlex
from dataclasses import dataclass, field
from datetime import datetime, timezone

from ..._kit.fmt import human_money, human_size
from ..helpers import GB
from ..models import ObjectInfo
from ..prices import S3_PRICES, S3_RESTORE_PRICES, RestorePrice

TIERS = ("Expedited", "Standard", "Bulk")
DEFAULT_DAYS = 7
DAYS_PER_MONTH = 30
SCRIPT_MOST_FILES = 10_000
BATCH_OPERATIONS_FROM = 1_000
ARCHIVED = "archived"
RESTORING = "restoring"
RESTORED = "restored"
_STATE_ORDER = {RESTORED: 0, RESTORING: 1, ARCHIVED: 2}
_ONGOING = re.compile(r'ongoing-request="(true|false)"')
_EXPIRY = re.compile(r'expiry-date="([^"]+)"')


@dataclass
class RestoreState:
    """
    Where one archived file is: 'archived' (nothing asked yet), 'restoring' or 'restored' (readable until `until`).
    """

    state: str
    until: datetime | None = None


@dataclass
class RestoreOption:
    """
    One retrieval speed for the files picked, priced in full: the retrieval, the requests, and the readable copy kept
    for `days`. `available` is False (with `why_not`) when a file's class doesn't offer it.
    """

    tier: str
    wait: str
    retrieval_usd: float
    requests_usd: float
    copy_usd: float
    available: bool = True
    why_not: str = ""

    @property
    def total_usd(self) -> float:
        return self.retrieval_usd + self.requests_usd + self.copy_usd


@dataclass
class ClassShare:
    """
    How many of the files are in one archive class, and their size.
    """

    storage_class: str
    files: int
    size: int


@dataclass
class RestorePlan:
    """
    Everything the restore planner shows for the archived files under `uri`: their classes, each speed's price and
    wait, the cheapest one, and the files already restored or restoring.
    """

    uri: str
    days: int
    classes: list[ClassShare]
    options: list[RestoreOption]
    other_files: int = 0
    scanned: int = 0
    cut_short: bool = False
    states: dict[str, RestoreState] = field(default_factory=dict)
    states_checked: int = 0

    @property
    def files(self) -> int:
        return sum(share.files for share in self.classes)

    @property
    def size(self) -> int:
        return sum(share.size for share in self.classes)

    @property
    def cheapest(self) -> RestoreOption | None:
        offered = [option for option in self.options if option.available]
        return min(offered, key=lambda option: option.total_usd, default=None)

    def count(self, state: str) -> int:
        return sum(1 for each in self.states.values() if each.state == state)


def parse_restore_header(header: str | None, *, now: datetime | None = None) -> RestoreState:
    """
    HeadObject's Restore header in words: None -> archived; 'ongoing-request="true"' -> restoring;
    'ongoing-request="false", expiry-date="Fri, 21 Dec 2026 00:00:00 GMT"' -> restored until then (archived again
    once that's past).
    """
    if not header:
        return RestoreState(ARCHIVED)
    ongoing = _ONGOING.search(header)
    if ongoing and ongoing.group(1) == "true":
        return RestoreState(RESTORING)
    expiry = _EXPIRY.search(header)
    until = _http_date(expiry.group(1)) if expiry else None
    is_expired = until is not None and until <= (now or datetime.now(timezone.utc))
    return RestoreState(ARCHIVED) if is_expired else RestoreState(RESTORED, until)


def _http_date(text: str) -> datetime | None:
    try:
        return datetime.strptime(text, "%a, %d %b %Y %H:%M:%S %Z").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def archived_files(objects: list[ObjectInfo]) -> list[ObjectInfo]:
    """
    The files a GetObject refuses until they're restored: Glacier Flexible Retrieval and Deep Archive, folder markers
    left out.
    """
    return [obj for obj in objects if obj.storage_class in S3_RESTORE_PRICES and not obj.is_folder_marker]


def class_shares(objects: list[ObjectInfo]) -> list[ClassShare]:
    """
    The archived files by class, Flexible Retrieval first.
    """
    shares: dict[str, ClassShare] = {}
    for obj in archived_files(objects):
        share = shares.setdefault(obj.storage_class, ClassShare(obj.storage_class, 0, 0))
        share.files += 1
        share.size += obj.size
    return [shares[name] for name in S3_RESTORE_PRICES if name in shares]


def _copy_cost(size: int, days: int, prices: dict[str, float]) -> float:
    standard_per_gb_month = prices.get("STANDARD", S3_PRICES["STANDARD"])
    return size / GB * standard_per_gb_month * days / DAYS_PER_MONTH


def _tier_price(share: ClassShare, price: RestorePrice) -> tuple[float, float]:
    retrieval = share.size / GB * price.per_gb
    requests = share.files / 1000 * price.per_thousand_requests
    return retrieval, requests


def _slowest_wait(waits: list[str]) -> str:
    return waits[-1] if waits else ""


def restore_option(
    shares: list[ClassShare], tier: str, *, days: int, prices: dict[str, float] | None = None
) -> RestoreOption:
    """
    One speed's price for every file in `shares`, with the readable copy kept `days`; unavailable when a class
    doesn't offer it (Deep Archive has no Expedited).
    """
    prices = prices or S3_PRICES
    missing = [share for share in shares if tier not in S3_RESTORE_PRICES[share.storage_class]]
    size = sum(share.size for share in shares)
    if missing:
        files = sum(share.files for share in missing)
        why = f"{files:,} {'file is' if files == 1 else 'files are'} in Deep Archive, which has no {tier}."
        return RestoreOption(tier, "", 0.0, 0.0, 0.0, available=False, why_not=why)
    retrieval = requests = 0.0
    waits: list[str] = []
    for share in shares:
        price = S3_RESTORE_PRICES[share.storage_class][tier]
        share_retrieval, share_requests = _tier_price(share, price)
        retrieval += share_retrieval
        requests += share_requests
        waits.append(price.wait)
    return RestoreOption(tier, _slowest_wait(waits), retrieval, requests, _copy_cost(size, days, prices))


def restore_plan(
    uri: str,
    objects: list[ObjectInfo],
    *,
    days: int = DEFAULT_DAYS,
    prices: dict[str, float] | None = None,
    cut_short: bool = False,
) -> RestorePlan:
    """
    The restore planner for the files listed under `uri`: their archive classes and each speed priced in full.
    """
    shares = class_shares(objects)
    options = [restore_option(shares, tier, days=days, prices=prices) for tier in TIERS] if shares else []
    archived = sum(share.files for share in shares)
    return RestorePlan(
        uri=uri,
        days=days,
        classes=shares,
        options=options,
        other_files=len(objects) - archived,
        scanned=len(objects),
        cut_short=cut_short,
    )


def restore_command(obj: ObjectInfo, *, tier: str, days: int) -> str:
    """
    The AWS CLI line that asks S3 to restore one file for `days` at `tier`.
    """
    request = f'{{"Days": {days}, "GlacierJobParameters": {{"Tier": "{tier}"}}}}'
    return (
        f"aws s3api restore-object --bucket {shlex.quote(obj.bucket)} --key {shlex.quote(obj.key)} "
        f"--restore-request {shlex.quote(request)}"
    )


def restore_script(objects: list[ObjectInfo], *, tier: str, days: int) -> str:
    """
    A shell script restoring every archived file in `objects` (at most SCRIPT_MOST_FILES), one line each. A file
    already restored or restoring makes S3 answer RestoreAlreadyInProgress, which `|| true` lets the script pass.
    """
    archived = archived_files(objects)[:SCRIPT_MOST_FILES]
    lines = ["#!/bin/sh", f"# Restores {len(archived):,} archived files ({tier}, readable for {days} days)."]
    lines += [f"{restore_command(obj, tier=tier, days=days)} || true" for obj in archived]
    return "\n".join(lines) + "\n"


def restore_findings(plan: RestorePlan) -> list[tuple[str, str]]:
    """
    What to know before restoring: nothing archived, a listing cut short, a set big enough for Batch Operations, files
    already back, and that Deep Archive is slower.
    """
    findings: list[tuple[str, str]] = []
    if not plan.files:
        findings.append(("info", f"Nothing under {plan.uri} is archived: every file can be read as it is."))
        return findings
    if plan.cut_short:
        findings.append((
            "warn",
            f"The listing stopped at {plan.scanned:,} files, so the counts and prices cover only those. "
            "Narrow the folder to see all of it.",
        ))
    restored = plan.count(RESTORED)
    if restored:
        findings.append(("info", f"{restored:,} of these files are already restored: they can be read now."))
    if plan.files >= BATCH_OPERATIONS_FROM:
        findings.append((
            "info",
            f"{plan.files:,} files is a lot of single requests: S3 Batch Operations can run the restore for you "
            "($0.25 a job plus $1.00 per million files), with a report of what failed.",
        ))
    has_deep = any(share.storage_class == "DEEP_ARCHIVE" for share in plan.classes)
    if has_deep:
        findings.append(("info", "Deep Archive files take up to 12 hours (Standard) or 48 hours (Bulk) to come back."))
    return findings


def plan_summary(plan: RestorePlan) -> str:
    """
    The plan in one sentence: '1,240 archived files, 2.1 TB; Bulk is cheapest at $11.54.'
    """
    cheapest = plan.cheapest
    sentence = f"{plan.files:,} archived {'file' if plan.files == 1 else 'files'}, {human_size(plan.size)}"
    if cheapest:
        sentence += f"; {cheapest.tier} is cheapest at {human_money(cheapest.total_usd)}"
    return f"{sentence}."


def restore_rank(state: RestoreState) -> int:
    """
    The order files are listed in: restored first, then restoring, then still archived.
    """
    return _STATE_ORDER.get(state.state, len(_STATE_ORDER))
