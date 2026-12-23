"""
The region's OpenSearch list for the web page (GET /api/opensearch/stores): every Serverless collection and every
domain, read in two steps as Lambda's function list is (lambda_list.py), so the names show at once and the rest fills in:

    list     the names, and each collection's status, from ListCollections and ListDomainNames
    details  each one's settings, who can reach it, what it costs, and Serverless's capacity in the region
             (overview(), what the notebook's overview() reads)

Each step answers the whole list as far as it's read, each line worked out by the pure analysis in
opensearch/analysis/listing.py. No index is read: one's own page (os_pages.py) looks inside. What's read is kept for
LIST_KEPT seconds.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.blockjson import _prose_parts
from .._kit.errors import _error_name, _why
from .._kit.fmt import _plural, _total, _utcnow
from .._kit.render import _split_lead
from ..opensearch.analysis.capacity import ServerlessCapacity, group_of, region_capacity, shared_words
from ..opensearch.analysis.cost import domain_monthly_cost
from ..opensearch.analysis.listing import (
    Store, kind_words, problem_rank, reach_words, settings_findings, store_status,
)
from ..opensearch.models import Collection, Domain, Overview

STEPS = ("list", "details")
LIST_KEPT = 300.0
COLLECTION, DOMAIN = "collection", "domain"
_NOTED = {
    "domains": ("the domains", "es:ListDomainNames"),
    "collections": ("the Serverless collections", "aoss:ListCollections"),
    "capacity": ("the account's Serverless limits", "aoss:GetAccountSettings"),
    "usage": ("the OCUs Serverless used", "cloudwatch:GetMetricData"),
}
_DESCRIBES = {COLLECTION: "aoss:BatchGetCollection", DOMAIN: "es:DescribeDomains"}


@dataclass
class ListedStore:
    """
    One collection's or domain's line in the list. `ref` is what opens its page: its name, or a collection's ID when a
    domain has the same name. `status` / `tone` / `why` are its pill and the few words with it, `headline` the lead of
    its first warning, `reach` who can reach it, `runs_on` what it's billed for ('2 OCU', '3 nodes'), `shares_with` the
    collections that share its OCUs, and `rank` its place in a "problems first" order (higher first). Until it's
    described (`is_described`), only its name, kind and status are known.
    """

    kind: str
    id: str
    name: str
    ref: str
    kind_words: str
    description: str
    is_described: bool
    status: str
    tone: str
    why: str
    headline: str
    warnings: int
    reach: str
    runs_on: str
    created: datetime | None
    monthly_cost: float | None
    cost_note: str
    shares_with: list[str]
    rank: list[float]
    describe_error: str


@dataclass
class ListNote:
    """
    A note above the list (a part of it that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class StoreListing:
    """
    The collections and domains in `region` as far as `steps` have read them, the region's Serverless capacity (None
    without a collection), the notes above them and when they were read.
    """

    region: str
    steps: list[str]
    stores: list[ListedStore]
    capacity: ServerlessCapacity | None
    notes: list[ListNote]
    read_at: datetime
    from_memory: bool = False


@dataclass
class StoreCost:
    """
    What a collection or domain costs a month (None when a price isn't known), what that is in words, and which
    collections share it.
    """

    monthly: float | None
    note: str
    shares_with: list[str] = field(default_factory=list)


def store_cost(store: Store, capacity: ServerlessCapacity | None, prices: dict[str, float]) -> StoreCost:
    """
    A domain at its nodes and storage; a collection at the least its group bills, which it may share.
    """
    if isinstance(store, Domain):
        parts = domain_monthly_cost(store, prices)
        note = "its nodes and storage" + ("" if None not in parts.values() else ", those with a known price")
        return StoreCost(_total(parts), note)
    group = group_of(store, capacity)
    if group is None:
        return StoreCost(None, "")
    return StoreCost(group.monthly, shared_words(store, group), [name for name in group.names if name != store.name])


def _runs_on(store: Store, capacity: ServerlessCapacity | None) -> str:
    if isinstance(store, Domain):
        return _plural(store.instance_count, "node") if store.instance_count else ""
    group = group_of(store, capacity)
    return f"{group.ocus:g} OCU" if group else ""


def _headline(found: list[tuple[str, str]]) -> str:
    warning = next((message for level, message in found if level == "warn"), "")
    lead, _, _ = _split_lead(warning)
    return lead or warning


def listed_store(store: Store, capacity: ServerlessCapacity | None, prices: dict[str, float], *, is_described: bool,
                 has_shared_name: bool = False) -> ListedStore:
    """
    What the list says about one collection or domain, as far as it's read.
    """
    kind = DOMAIN if isinstance(store, Domain) else COLLECTION
    is_known = is_described and "describe" not in store.errors
    found = settings_findings(store, prices) if is_known else []
    warnings = sum(level == "warn" for level, _ in found)
    status = store_status(store, warnings, is_described=is_described)
    cost = store_cost(store, capacity, prices) if is_known else StoreCost(None, "")
    error = store.errors.get("describe", "") if is_described else ""
    store_id = store.id if isinstance(store, Collection) else store.name
    return ListedStore(
        kind=kind, id=store_id or store.name, name=store.name,
        ref=store_id if has_shared_name and store_id else store.name,
        kind_words=kind_words(store) if is_known else kind.capitalize(),
        description=getattr(store, "description", "") or "", is_described=is_described, status=status.label,
        tone=status.tone, why=status.why, headline=_headline(found), warnings=warnings,
        reach=reach_words(store) if is_known else "", runs_on=_runs_on(store, capacity) if is_known else "",
        created=getattr(store, "created", None), monthly_cost=cost.monthly, cost_note=cost.note,
        shares_with=cost.shares_with, rank=list(problem_rank(status, warnings, cost.monthly)),
        describe_error=_why(error, _DESCRIBES[kind]) if error else "",
    )


def list_notes(overview: Overview) -> list[ListNote]:
    """
    A note for each part that couldn't be read, with the permission it needs.
    """
    notes = []
    for section, (words, permission) in _NOTED.items():
        if section not in overview.errors:
            continue
        message = f"Couldn't read {words} ({_why(overview.errors[section], permission)})."
        notes.append(ListNote("warn", message, _prose_parts(message)))
    unnamed = [c for c in overview.collections if "network" in c.errors]
    if unnamed:
        why = _why(unnamed[0].errors["network"], "aoss:ListSecurityPolicies")
        message = f"Couldn't read the network policies ({why}), so the list can't say who can reach a collection."
        notes.append(ListNote("info", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    What the region holds as far as it's read, the steps done and when the first was.
    """

    overview: Overview
    steps: list[str]
    seconds_at: float
    read_at: datetime


def _names_only(core: Any) -> Overview:
    """
    The region's names: a Domain and a Collection each with nothing described yet.
    """
    found = Overview(region=core.region)
    try:
        found.domains = [Domain(name) for name in core.domain_names()]
    except (ClientError, BotoCoreError) as exc:
        found.errors["domains"] = _error_name(exc)
    try:
        found.collections = [Collection(each.get("name", ""), id=each.get("id", ""), status=each.get("status", ""))
                             for each in core.collection_summaries()]
    except (ClientError, BotoCoreError) as exc:
        found.errors["collections"] = _error_name(exc)
    return found


class StoreLister:
    """
    The list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._kept: _Kept | None = None
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False) -> StoreListing:
        """
        The region's collections and domains read up to `step` ('list' or 'details'); refresh=True reads them again.
        Raises ValueError for a step there isn't.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        with self._lock:
            kept = self._kept
            is_stale = kept is None or refresh or time.monotonic() - kept.seconds_at >= LIST_KEPT
            is_enough = not is_stale and step in kept.steps
            if not is_enough:
                needs_details = step == "details"
                overview = core.overview() if needs_details else _names_only(core)
                kept = _Kept(overview, list(STEPS) if needs_details else ["list"], time.monotonic(), _utcnow())
                self._kept = kept
            return self._answer(core, kept, from_memory=is_enough)

    @staticmethod
    def _answer(core: Any, kept: _Kept, *, from_memory: bool) -> StoreListing:
        overview, is_described = kept.overview, "details" in kept.steps
        capacity = region_capacity(overview, core.prices) if is_described else None
        names = Counter(store.name for store in (*overview.collections, *overview.domains))
        stores = [listed_store(store, capacity, core.prices, is_described=is_described,
                               has_shared_name=names[store.name] > 1)
                  for store in (*overview.collections, *overview.domains)]
        return StoreListing(region=core.region, steps=list(kept.steps), stores=stores, capacity=capacity,
                            notes=list_notes(overview), read_at=kept.read_at, from_memory=from_memory)
