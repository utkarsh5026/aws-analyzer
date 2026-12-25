"""
S3's facts for a trial: every bucket's size and settings, then a closer look at the few that make the best questions
(open to the public, sending events, empty, the biggest): how each is set up, and what its files add up to. Read
straight from S3Analyzer, not through the agent's tools, so a tool that summarizes something wrongly shows up as a wrong
answer. A file's content is never read.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING, Any

from botocore.exceptions import BotoCoreError, ClientError

from aws_analyzer._kit.errors import _error_name
from aws_analyzer._kit.fmt import _plural, human_money, human_size
from aws_analyzer.agent.results import hide_secrets, share_pct
from aws_analyzer.agent.toolkits.s3_tools import _s3_module
from aws_analyzer.s3.analysis.bucket import block_public_access_off

from .facts import ABOUT_ALL, NAMES_LISTED, Fact, FactSheet, Subject, Tell, listed, minute, say_nothing

if TYPE_CHECKING:
    from aws_analyzer.s3 import BucketConfig, BucketInfo, BucketMetrics, EventNotification, ObjectInfo, S3Analyzer
    from aws_analyzer.s3.models import PrefixSummary

BUCKETS = Subject("bucket", "S3 buckets", "all the buckets", "account.buckets",
                  "Asks why something is the way it is: why a bucket is so big or costs that much, is open to the public, "
                  "keeps old files, or holds files that can't be read straight away.")
PLACE = "this account"
LOOKED_AT = 8
COMPARED_MOST = 60
LISTED_MOST = 20_000
_PARTS_SHOWN = 6
_WARNINGS = 4
_WINDOWS = (("written_24h", "the last 24 hours", timedelta(hours=24)), ("written_7d", "the last 7 days", timedelta(days=7)))
_READS = (ClientError, BotoCoreError)

AccountBlock = dict[str, bool] | None


@dataclass
class _Bucket:
    """
    A bucket with its settings, its size from CloudWatch and the events it sends (None: not read), and what couldn't be
    read, by section.
    """

    info: BucketInfo
    config: BucketConfig
    metrics: BucketMetrics | None = None
    events: list[EventNotification] | None = None
    unread: dict[str, str] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return self.info.name

    @property
    def size(self) -> int:
        return self.metrics.total_size if self.metrics else 0

    @property
    def is_empty(self) -> bool:
        return self.metrics is not None and self.metrics.object_count == 0

    def fact(self, key: str, says: str, *, moves: bool = False) -> Fact:
        """
        A fact about this bucket.
        """
        return Fact(f"{self.name}.{key}", self.name, says, moves)


def _read_bucket(core: S3Analyzer, info: BucketInfo) -> _Bucket:
    config = core.bucket_config(info.name)
    bucket = _Bucket(info, config, unread=dict(config.errors))
    try:
        bucket.metrics = core.bucket_metrics(info.name)
    except _READS as exc:
        bucket.unread["size"] = _error_name(exc)
    try:
        bucket.events = core.notifications(info.name)
    except _READS as exc:
        bucket.unread["events"] = _error_name(exc)
    return bucket


def _read_buckets(core: S3Analyzer, infos: list[BucketInfo]) -> list[_Bucket]:
    """
    Each bucket's settings, side by side. boto3 sessions aren't thread-safe, so every region's clients are made first.
    """
    for region in {info.region for info in infos if info.region}:
        core._s3_in(region)
        core.cloudwatch_in(region)
    return core._map(lambda info: _read_bucket(core, info), infos)


def _account_block(core: S3Analyzer) -> AccountBlock:
    """
    The account's own Block Public Access settings, None when they can't be read.
    """
    try:
        return core.account_public_access_block()
    except (*_READS, ValueError):
        return None


def _unread_words(buckets: list[_Bucket]) -> list[str]:
    """
    What couldn't be read, a line per section and error rather than one per bucket.
    """
    found: dict[tuple[str, str], list[str]] = {}
    for bucket in buckets:
        for section, code in bucket.unread.items():
            found.setdefault((section, code), []).append(bucket.name)
    return [f"{section.replace('_', ' ')} of {listed(names)}: {code}" for (section, code), names in found.items()]


# ================================================================ every bucket


@dataclass(frozen=True)
class _Comparison:
    """
    Something that's so of some buckets: the fact's key, the section of their settings it's read from, how to tell, and
    how to say it of a few buckets and of none.
    """

    key: str
    section: str
    is_so: Callable[[_Bucket], bool]
    some: str
    none: str

    def facts(self, buckets: list[_Bucket]) -> list[Fact]:
        """
        The buckets it's so of, as one fact. Nothing when that section of any bucket couldn't be read: a list that
        leaves one out would mark a right answer wrong.
        """
        if any(self.section in bucket.unread for bucket in buckets):
            return []
        names = [bucket.name for bucket in buckets if self.is_so(bucket)]
        says = f"{self.some} ({_plural(len(names), 'bucket')}): {listed(names)}." if names else self.none
        return [Fact(f"account.{self.key}", ABOUT_ALL, says)]


_COMPARISONS = (
    _Comparison("public", "policy", lambda b: bool(b.config.policy_is_public),
                "Open to the public through their bucket policy", "No bucket policy lets the public in."),
    _Comparison("versioned", "versioning", lambda b: b.config.versioning == "Enabled",
                "Versioning is on", "Versioning isn't on for any bucket."),
    _Comparison("no_lifecycle", "lifecycle", lambda b: not b.config.lifecycle_rules,
                "Without any lifecycle rule", "Every bucket has a lifecycle rule."),
    _Comparison("kms", "encryption", lambda b: (b.config.encryption or "").startswith("aws:kms"),
                "Encrypted with a KMS key by default", "No bucket encrypts with a KMS key by default."),
    _Comparison("events", "events", lambda b: bool(b.events),
                "Set up to send events when files change", "No bucket is set up to send events."),
)


def _size_facts(buckets: list[_Bucket]) -> list[Fact]:
    if any("size" in bucket.unread for bucket in buckets):
        return []
    sized = sorted((bucket for bucket in buckets if bucket.size), key=lambda bucket: -bucket.size)
    if not sized:
        return []
    rows = [f"{bucket.name} ({human_size(bucket.size)})" for bucket in sized]
    objects = sum(bucket.metrics.object_count or 0 for bucket in sized if bucket.metrics)
    return [Fact("account.sizes", ABOUT_ALL, f"By CloudWatch's daily sizes, biggest first: {listed(rows)}.", moves=True),
            Fact("account.total", ABOUT_ALL,
                 f"By CloudWatch's daily numbers, all the buckets together hold {human_size(sum(b.size for b in sized))} "
                 f"in {_plural(objects, 'object')}, old versions included.", moves=True)]


def _place_facts(infos: list[BucketInfo]) -> list[Fact]:
    """
    How many buckets there are, where, and the newest one.
    """
    names = sorted(info.name for info in infos)
    facts = [Fact("account.buckets", ABOUT_ALL,
                  f"The account has {_plural(len(names), 'S3 bucket')}: {', '.join(names[:NAMES_LISTED])}.")]
    if all(info.region for info in infos):
        regions = sorted({info.region for info in infos if info.region})
        rows = [f"{_plural(sum(info.region == region for info in infos), 'bucket')} in {region}" for region in regions]
        facts.append(Fact("account.regions", ABOUT_ALL, f"By region: {listed(rows)}."))
    dated = [info for info in infos if info.created]
    if dated:
        newest = max(dated, key=lambda info: info.created)
        facts.append(Fact("account.newest", ABOUT_ALL,
                          f"The newest bucket is {newest.name}, made at {minute(newest.created)}."))
    return facts


def _account_facts(buckets: list[_Bucket], block: AccountBlock) -> list[Fact]:
    """
    What's true of the buckets as a whole, worked out from every one's settings and size.
    """
    comparisons = list(_COMPARISONS)
    if block is not None:
        comparisons.append(_Comparison(
            "not_blocked", "public_access_block", lambda b: block_public_access_off(b.config, block),
            "Block Public Access isn't fully on for the bucket or the account",
            "Block Public Access is fully on for every bucket, by its own settings or the account's."))
    return [*_size_facts(buckets), *(fact for each in comparisons for fact in each.facts(buckets))]


# ================================================================ one bucket


def _worth_a_look(buckets: list[_Bucket], most: int) -> list[_Bucket]:
    """
    The buckets that make the best questions: up to half that are open or send events, an empty one, then the biggest.
    """
    noted = [bucket for bucket in buckets if bucket.config.policy_is_public or bucket.events]
    empty = [bucket for bucket in buckets if bucket.is_empty]
    biggest = sorted(buckets, key=lambda bucket: -bucket.size)
    picked = {bucket.name: bucket for bucket in [*noted[:most - most // 2], *biggest[:1], *empty[:1], *biggest]}
    return list(picked.values())[:most]


def _lifecycle_words(bucket: _Bucket) -> str:
    s3 = _s3_module()
    rules = [f"{rule.get('ID') or 'unnamed'} ({rule.get('Status')}, {s3.rule_scope(rule)}): "
             f"{s3.rule_actions(rule).replace(chr(10), ', ')}" for rule in bucket.config.lifecycle_rules]
    return f"{bucket.name}'s lifecycle rules: {'; '.join(rules)}." if rules else f"{bucket.name} has no lifecycle rule."


def _setup_facts(bucket: _Bucket, block: AccountBlock) -> list[Fact]:
    """
    How a bucket is set up, and what the analyzer warns about it. A section that couldn't be read is left out.
    """
    s3, config, name = _s3_module(), bucket.config, bucket.name
    facts = []
    if bucket.info.region:
        facts.append(bucket.fact("region", f"{name} is in {bucket.info.region}."))
    if bucket.info.created:
        facts.append(bucket.fact("created", f"{name} was made at {minute(bucket.info.created)}."))
    if "versioning" not in bucket.unread:
        facts.append(bucket.fact("versioning", f"Versioning on {name} is {(config.versioning or 'Disabled').lower()}."))
    if "encryption" not in bucket.unread:
        facts.append(bucket.fact("encryption", f"{name}'s default encryption is {s3.encryption_label(config)}."))
    if block is not None and not {"policy", "public_access_block"} & set(bucket.unread):
        facts.append(bucket.fact("public_access", f"Public access to {name}: {s3.public_exposure(config, block)}."))
    if "lifecycle" not in bucket.unread:
        facts.append(bucket.fact("lifecycle", _lifecycle_words(bucket)))
    if bucket.events is not None:
        sent = "; ".join(event.describe() for event in bucket.events)
        facts.append(bucket.fact("events", f"{name} sends events: {sent}." if sent else f"{name} sends no events."))

    found = s3.bucket_findings(config, block) + (s3.policy_findings(s3.explain_policy(config.policy)) if config.policy else [])
    warnings = [text for level, text in found if level == "warn"]
    facts += [bucket.fact(f"warning_{number}", f"A warning about {name}: {hide_secrets(text)}")
              for number, text in enumerate(warnings[:_WARNINGS], 1)]
    return facts


def _parts_words(parts: dict[str, Any], total: int, *, directly: str) -> str:
    """
    A summary's parts, biggest first: 'logs/ (12 files, 2.4 MB, 61.8% of its size)'.
    """
    ordered = sorted(parts.items(), key=lambda part: -part[1].size)
    rows = [f"{name or directly} ({_plural(stat.count, 'file')}, {human_size(stat.size)}, "
            f"{share_pct(stat.size, total) or 0}% of its size)" for name, stat in ordered[:_PARTS_SHOWN]]
    more = len(ordered) - _PARTS_SHOWN
    return ", ".join(rows) + (f" and {more} more" if more > 0 else "")


def _file_words(file: ObjectInfo) -> str:
    return f"{file.key} ({human_size(file.size)}, {file.storage_class}, written at {minute(file.last_modified)})"


def _extreme_facts(bucket: _Bucket, files: list[ObjectInfo]) -> list[Fact]:
    """
    A bucket's largest, newest and oldest file: every one that ties, so naming any of them is right.
    """
    facts = []
    for what, pick, measure in (("largest", max, lambda file: file.size), ("newest", max, lambda file: file.last_modified),
                                ("oldest", min, lambda file: file.last_modified)):
        found = pick(measure(file) for file in files)
        tied = [_file_words(file) for file in files if measure(file) == found]
        says = (f"The {what} file in {bucket.name} is {tied[0]}." if len(tied) == 1
                else f"{len(tied):,} files tie as the {what} in {bucket.name}, and any of them is right: {listed(tied)}.")
        facts.append(bucket.fact(what, says, moves=True))
    return facts


def _written_facts(bucket: _Bucket, files: list[ObjectInfo], now: datetime) -> list[Fact]:
    """
    How many files were written in the last day and week: what's there now, by when it was last written.
    """
    facts = []
    for key, window, length in _WINDOWS:
        sizes = [file.size for file in files if file.last_modified >= now - length]
        facts.append(bucket.fact(key, f"Files written to {bucket.name} in {window}: {len(sizes):,}, "
                                      f"{human_size(sum(sizes))} in all.", moves=True))
    return facts


def _cloudwatch_total(bucket: _Bucket) -> str:
    """
    CloudWatch's own count, which says more than a listing when there are old versions; '' without one.
    """
    metrics = bucket.metrics
    if metrics is None or metrics.object_count is None:
        return ""
    return f"{_plural(metrics.object_count, 'object')} and {human_size(metrics.total_size)}"


def _cost_fact(bucket: _Bucket, listed_cost: float | None, prices: dict[str, float]) -> list[Fact]:
    """
    What a bucket's storage costs a month, by each way of counting it that there is.
    """
    ways = [] if listed_cost is None else [f"{human_money(listed_cost)} by its current files"]
    if bucket.metrics is not None and bucket.metrics.size_by_storage_type:
        costs = _s3_module().cloudwatch_cost(bucket.metrics.size_by_storage_type, prices).values()
        if None not in costs:
            ways.append(f"{human_money(sum(costs))} by CloudWatch's daily sizes, old versions included")
    return [bucket.fact("cost", f"{bucket.name}'s storage costs a month, estimated: {', or '.join(ways)}.",
                        moves=True)] if ways else []


def _content_facts(bucket: _Bucket, summary: PrefixSummary, prices: dict[str, float]) -> list[Fact]:
    """
    What a bucket's files add up to, from listing every one of them.
    """
    name, total = bucket.name, summary.total_size
    counted = _cloudwatch_total(bucket)
    also = f"; CloudWatch's daily numbers, old versions included, say {counted}" if counted else ""
    if not summary.object_count:
        return [bucket.fact("holds", f"{name} holds no files{also}.", moves=True)]
    facts = [("holds", f"{name} holds {_plural(summary.object_count, 'file')}, {human_size(total)} in all{also}."),
             ("folders", f"{name}'s top-level folders, biggest first: "
                         f"{_parts_words(summary.by_folder, total, directly='directly in the bucket')}."),
             ("types", f"{name}'s file types, biggest first: "
                       f"{_parts_words(summary.by_extension, total, directly='without an extension')}."),
             ("classes", f"{name}'s storage classes: "
                         f"{_parts_words(summary.by_storage_class, total, directly='STANDARD')}.")]
    warnings = [text for level, text in _s3_module().summary_findings(summary, prices) if level == "warn"]
    facts += [(f"files_warning_{number}", f"A warning about {name}'s files: {text}")
              for number, text in enumerate(warnings[:_WARNINGS], 1)]
    return [bucket.fact(key, says, moves=True) for key, says in facts]


def _too_big(bucket: _Bucket) -> str:
    return (f"{bucket.name}'s files: it holds more than {LISTED_MOST:,}, so they weren't listed and nothing is asked "
            "about them")


def _file_facts(core: S3Analyzer, bucket: _Bucket) -> tuple[list[Fact], list[str]]:
    """
    The facts about a bucket's files, and what couldn't be read. A bucket too big to list has only its cost: a part of
    its files would give wrong totals.
    """
    held = bucket.metrics.object_count if bucket.metrics else None
    if held is not None and held > LISTED_MOST:
        return _cost_fact(bucket, None, core.prices), [_too_big(bucket)]
    uri = f"s3://{bucket.name}/"
    try:
        files = core.list_objects(uri, limit=LISTED_MOST + 1)
    except _READS as exc:
        return _cost_fact(bucket, None, core.prices), [f"{bucket.name}'s files: {_error_name(exc)}"]
    if len(files) > LISTED_MOST:
        return _cost_fact(bucket, None, core.prices), [_too_big(bucket)]
    summary = _s3_module().summarize_objects(files, uri, top_n=1, folder_depth=1, prices=core.prices)
    facts = _content_facts(bucket, summary, core.prices)
    if summary.object_count:
        kept = [file for file in files if not file.is_folder_marker]
        facts += [*_extreme_facts(bucket, kept), *_written_facts(bucket, kept, datetime.now(timezone.utc)),
                  *_cost_fact(bucket, summary.monthly_cost, core.prices)]
    return facts, []


# ================================================================ the sheet


def read_s3_facts(core: S3Analyzer, *, looked_at: int = LOOKED_AT, tell: Tell = say_nothing) -> FactSheet:
    """
    The account's S3 facts now. `looked_at` is how many buckets to look at closely, and `tell` hears what's being read.
    A part that can't be read is named in the sheet's problems; the list of buckets itself failing raises.
    """
    tell("Listing the buckets")
    infos = core.list_buckets()
    sheet = FactSheet(BUCKETS, PLACE, datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      names=sorted(info.name for info in infos))
    if not infos:
        return sheet
    newest_first = sorted(infos, key=lambda info: info.created.timestamp() if info.created else 0, reverse=True)
    compared = newest_first[:COMPARED_MOST]
    tell(f"Reading the size and settings of {_plural(len(compared), 'bucket')}")
    buckets, block = _read_buckets(core, compared), _account_block(core)
    sheet.problems = _unread_words(buckets)
    if block is None:
        sheet.problems.append("the account's own Block Public Access settings")

    sheet.facts = _place_facts(infos)
    if len(infos) > COMPARED_MOST:
        sheet.problems.append(f"the settings of {len(infos) - COMPARED_MOST:,} older buckets: only the newest "
                              f"{COMPARED_MOST} were read, so nothing compares them all")
    else:
        sheet.facts += _account_facts(buckets, block)
    closer = _worth_a_look(buckets, looked_at)
    sheet.looked_at = [bucket.name for bucket in closer]

    def look(bucket: _Bucket) -> tuple[list[Fact], list[str]]:
        tell(f"Listing the files in {bucket.name}")
        return _file_facts(core, bucket)

    for bucket, (facts, problems) in zip(closer, core._map(look, closer), strict=True):
        sheet.facts += [*_setup_facts(bucket, block), *facts]
        sheet.problems += problems
    return sheet
