"""
Old versions as a story: when each one was replaced, how many newer ones there are, and so what a rule that keeps some
of them would free. `VersionBuilder` takes a listing of versions key by key (as ListObjectVersions gives them, newest
first), keeps the totals and the files with the most old bytes, each with its history, and `retention_effect` adds up a
rule from the totals. Pure.
"""

from __future__ import annotations

import heapq
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Iterable

from ..._kit.fmt import Stat, _plural, _utcnow, human_money, human_size
from ..helpers import base_prefix, parse_s3_uri
from ..models import ObjectVersion
from .cost import object_monthly_cost
from .landscape import DAY_SECONDS, OLDEST_BIN_DAYS
from .space import MOSTLY, WORTH_WARNING_USD, SpaceVerdict
from .summary import folder_of

MOST_NEWER = 10
MOST_HISTORIES = 40
MOST_VERSIONS_SHOWN = 120
USUAL_DAYS = 30
MUCH_OLD = 0.25


@dataclass
class OldVersion:
    """
    A version with when it was replaced or deleted (None for the one a plain read gets) and how many newer versions
    that aren't current either were kept after it.
    """

    version: ObjectVersion
    replaced: datetime | None
    newer: int


@dataclass
class KeyHistory:
    """
    One file's versions, newest first, with what its old ones take.
    """

    key: str
    versions: list[OldVersion]
    old: Stat
    cost: float
    is_deleted: bool
    markers: int


@dataclass
class VersionStory:
    """
    A folder's versions added up: current files, old versions (those of files deleted since apart), markers, the old
    versions by (days since replaced, newer old versions kept), by folder, and the files with the most old bytes.
    """

    uri: str
    current: Stat = field(default_factory=Stat)
    replaced: Stat = field(default_factory=Stat)
    deleted: Stat = field(default_factory=Stat)
    markers: int = 0
    deleted_keys: int = 0
    lone_markers: int = 0
    cost_current: float = 0.0
    cost_old: float = 0.0
    bins: dict[tuple[int, int], tuple[int, int, float]] = field(default_factory=dict)
    folders: dict[str, Stat] = field(default_factory=dict)
    histories: list[KeyHistory] = field(default_factory=list)
    keys_with_old: int = 0
    is_whole: bool = True

    @property
    def old(self) -> Stat:
        """
        Every version a plain read no longer gets: replaced ones and those of deleted files.
        """
        return Stat(self.replaced.count + self.deleted.count, self.replaced.size + self.deleted.size)


@dataclass
class RetentionEffect:
    """
    What a rule on old versions would remove today: how many, their bytes and their dollars a month.
    """

    files: int = 0
    size: int = 0
    cost: float = 0.0


def version_of(listed: dict[str, Any], *, is_marker: bool) -> ObjectVersion:
    """
    A version or delete marker as ListObjectVersions gives it.
    """
    return ObjectVersion(listed["Key"], listed["VersionId"], listed["IsLatest"], listed["LastModified"],
                         listed.get("Size", 0), is_marker, None if is_marker else listed.get("StorageClass", "STANDARD"))


def aged(versions: list[ObjectVersion]) -> list[OldVersion]:
    """
    One key's versions and markers, any order -> newest first, each old version with when it was replaced (when the one
    after it was written) and how many newer old versions there are.
    """
    ordered = sorted(versions, key=lambda version: (version.is_latest, version.last_modified), reverse=True)
    found: list[OldVersion] = []
    replaced_at: datetime | None = None
    newer = 0
    for version in ordered:
        found.append(OldVersion(version, None if version.is_latest else replaced_at, newer))
        replaced_at = version.last_modified
        newer += not version.is_latest and not version.is_delete_marker
    return found


class VersionBuilder:
    """
    A VersionStory built from pages of versions in key order; `result()` when the listing ends, or stops.
    """

    def __init__(self, uri: str, *, now: datetime | None = None, prices: dict[str, float] | None = None) -> None:
        self.story = VersionStory(uri)
        self.now = now or _utcnow()
        self.prices = prices
        self.seen = 0
        self._base = base_prefix(parse_s3_uri(uri)[1])
        self._waiting: list[ObjectVersion] = []
        self._bins: dict[tuple[int, int], list[float]] = defaultdict(lambda: [0, 0, 0.0])
        self._folders: dict[str, Stat] = defaultdict(Stat)
        self._heaviest: list[tuple[int, str, KeyHistory]] = []

    def add_page(self, versions: Iterable[ObjectVersion]) -> None:
        """
        Counts a page of versions and markers. Its last key waits for the next page, where it may go on.
        """
        by_key: dict[str, list[ObjectVersion]] = defaultdict(list)
        for version in [*self._waiting, *versions]:
            by_key[version.key].append(version)
        last = max(by_key, default="")
        self._waiting = by_key.pop(last, [])
        for key, group in by_key.items():
            self._add_key(key, group)
        self.seen = self.story.current.count + self.story.old.count + self.story.markers + len(self._waiting)

    def result(self) -> VersionStory:
        """
        The story of everything added.
        """
        if self._waiting:
            self._add_key(self._waiting[0].key, self._waiting)
            self._waiting = []
        self.story.bins = {key: (int(files), int(size), cost) for key, (files, size, cost) in self._bins.items()}
        self.story.folders = dict(sorted(self._folders.items(), key=lambda item: -item[1].size))
        self.story.histories = [history for _, _, history in sorted(self._heaviest, reverse=True)]
        return self.story

    def _add_key(self, key: str, versions: list[ObjectVersion]) -> None:
        history = aged(versions)
        is_deleted = history[0].version.is_delete_marker
        old, cost = Stat(), 0.0
        for each in history:
            version = each.version
            if version.is_delete_marker:
                self.story.markers += 1
                continue
            price = object_monthly_cost(version.size, version.storage_class or "STANDARD", self.prices) or 0.0
            if version.is_latest:
                self.story.current.add(version.size)
                self.story.cost_current += price
                continue
            old.add(version.size)
            cost += price
            self._bin(each, price)
        self.story.deleted_keys += is_deleted and bool(old.count)
        self.story.lone_markers += is_deleted and not old.count
        if old.count:
            self._keep(KeyHistory(key, history, old, cost, is_deleted, len(history) - old.count - (not is_deleted)))

    def _bin(self, each: OldVersion, price: float) -> None:
        since = each.replaced or each.version.last_modified
        days = int(max(0.0, (self.now - since).total_seconds()) / DAY_SECONDS)
        counted = self._bins[(min(days, OLDEST_BIN_DAYS), min(each.newer, MOST_NEWER))]
        counted[0] += 1
        counted[1] += each.version.size
        counted[2] += price

    def _keep(self, history: KeyHistory) -> None:
        story = self.story
        story.keys_with_old += 1
        story.cost_old += history.cost
        total = story.deleted if history.is_deleted else story.replaced
        total.count += history.old.count
        total.size += history.old.size
        folder = self._folders[folder_of(history.key, self._base)]
        folder.count += history.old.count
        folder.size += history.old.size
        ranked = (history.old.size, history.key, history)
        if len(self._heaviest) < MOST_HISTORIES:
            heapq.heappush(self._heaviest, ranked)
        elif ranked[:2] > self._heaviest[0][:2]:
            heapq.heapreplace(self._heaviest, ranked)


def retention_effect(story: VersionStory, *, days: int, keep: int = 0) -> RetentionEffect:
    """
    What deleting versions replaced at least `days` days ago, but for the newest `keep` old versions of each file,
    would remove today (S3's NoncurrentDays and NewerNoncurrentVersions).
    """
    effect = RetentionEffect()
    for (age, newer), (files, size, cost) in story.bins.items():
        if age >= days and newer >= keep:
            effect.files += files
            effect.size += size
            effect.cost += cost
    return effect


def retention_rule(prefix: str, *, days: int, keep: int = 0) -> dict[str, Any]:
    """
    The lifecycle rule for retention_effect(), which also clears the delete markers it leaves with nothing under them.
    """
    expiration: dict[str, int] = {"NoncurrentDays": days}
    if keep:
        expiration["NewerNoncurrentVersions"] = keep
    return {"ID": f"{prefix.strip('/') or 'whole-bucket'}-old-versions"[:255], "Status": "Enabled",
            "Filter": {"Prefix": prefix}, "NoncurrentVersionExpiration": expiration,
            "Expiration": {"ExpiredObjectDeleteMarker": True}}


def cleaning_rules(rules: list[dict[str, Any]], prefix: str) -> list[dict[str, Any]]:
    """
    The bucket's enabled lifecycle rules that already delete old versions of files under `prefix`.
    """
    return [rule for rule in rules if rule.get("Status") == "Enabled" and "NoncurrentVersionExpiration" in rule
            and prefix.startswith(rule_prefix(rule))]


def rule_prefix(rule: dict[str, Any]) -> str:
    """
    The keys a lifecycle rule covers, by its filter's prefix in any of the places S3 keeps it ('' for every key).
    """
    filtered = rule.get("Filter") or {}
    return filtered.get("Prefix") or (filtered.get("And") or {}).get("Prefix") or rule.get("Prefix") or ""


def versions_verdict(story: VersionStory, versioning: str, *, is_cleaned: bool) -> SpaceVerdict:
    """
    What old versions come to, in a sentence: nothing kept, a little, or most of what's stored, and what they cost.
    """
    old = story.old
    if not old.count:
        if versioning == "Enabled":
            return SpaceVerdict("ok", "No old versions here", "Versioning is on: from now on, a file that's replaced "
                                "or deleted leaves its old version behind, billed until a lifecycle rule removes it.")
        return SpaceVerdict("", "This bucket keeps no old versions", "Versioning is off, so a file that's replaced or "
                            "deleted is gone, and nothing extra is billed.")
    share = old.size / max(1, old.size + story.current.size)
    headline = f"Old versions are {share:.0%} of what's stored here: {human_size(old.size)}"
    if share < 0.01:
        headline = f"Old versions take {human_size(old.size)}, under 1% of what's stored here"
    parts = [f"An estimated {human_money(story.cost_old)} a month for {_plural(old.count, 'old version')} of "
             f"{_plural(story.keys_with_old, 'file')}."]
    if story.deleted.size > old.size * MOSTLY:
        parts.append(f"Most of it, {human_size(story.deleted.size)}, is files somebody already deleted.")
    parts.append("A rule already clears them out." if is_cleaned else "No rule clears them, so they only grow.")
    is_much = share >= MUCH_OLD or story.cost_old >= WORTH_WARNING_USD
    is_problem = is_much and not is_cleaned
    return SpaceVerdict("warn" if is_problem else "ok", headline, " ".join(parts))
