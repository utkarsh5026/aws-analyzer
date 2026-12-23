"""
The region's knowledge base list for the web page (GET /api/bedrock_kb/kbs), read in two steps as Lambda's function
list is (lambda_list.py), so the names show at once and the rest fills in:

    list     every knowledge base's name, status and description, from ListKnowledgeBases
    details  each one described, side by side: its settings, data sources and their latest syncs
             (list_knowledge_bases(), what kbs() reads)

Each step answers the whole list as far as it's read, each line worked out by the pure analysis in
bedrock_kb/analysis/listing.py. No file is listed: the counts are what the last syncs report, and the knowledge
base's own page compares them with S3. What's read is kept for LIST_KEPT seconds; asking the details first reads both.
"""

from __future__ import annotations

import threading
import time
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _plural, _utcnow
from .._kit.render import _split_lead
from ..bedrock_kb import short_model
from ..bedrock_kb.analysis.cost import idle_cost_label, vector_store_monthly_cost
from ..bedrock_kb.analysis.findings import _SECTIONS, kb_findings
from ..bedrock_kb.analysis.listing import (
    documents_failed, documents_read, kb_status, leading_warning, problem_rank,
)
from ..bedrock_kb.analysis.settings import store_name
from ..bedrock_kb.models import KnowledgeBaseInfo

STEPS = ("list", "details")
LIST_KEPT = 300.0
_NOTED_SECTIONS = ("data_sources", "data_source", "ingestion")
_KB_TYPES = {"VECTOR": "Vector search", "KENDRA": "Kendra index", "SQL": "Structured data (SQL)",
             "MANAGED": "Managed"}


@dataclass
class ListedSource:
    """
    One data source of a knowledge base: its name, its kind (S3, WEB, ...) and where it reads from.
    """

    id: str
    name: str
    kind: str
    location: str


@dataclass
class ListedKb:
    """
    One knowledge base's line in the list. `ref` is what opens its page: its name, or its ID when it shares it.
    `status` / `tone` / `why` are its pill and the few words with it, `headline` the lead of its first warning.
    `documents` and `failed` are what each data source's last finished sync read and couldn't index (None when none
    finished), `last_sync` when the newest sync started, whatever its outcome, and `rank` its place in a "problems
    first" order (higher first). Until it's described (`is_described`), only its name, status and description are known.
    """

    id: str
    name: str
    ref: str
    description: str
    is_described: bool
    kind: str
    vector_store: str
    embedding_model: str
    sources: list[ListedSource]
    status: str
    tone: str
    why: str
    headline: str
    warnings: int
    documents: int | None
    failed: int | None
    last_sync: datetime | None
    last_sync_status: str
    monthly_cost: float | None
    cost_note: str
    rank: list[float]
    describe_error: str


@dataclass
class ListNote:
    """
    A note above the list (a part of the knowledge bases that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class KbListing:
    """
    The knowledge bases in `region` as far as `steps` have read them, the notes above them and when it was read.
    """

    region: str
    steps: list[str]
    kbs: list[ListedKb]
    notes: list[ListNote]
    read_at: datetime
    from_memory: bool = False


def _headline(warning: str) -> str:
    lead, _, _ = _split_lead(warning)
    return lead or warning


def _collection(info: KnowledgeBaseInfo) -> str:
    """
    The OpenSearch Serverless collection it's stored in, '' for another vector store.
    """
    return ((info.vector_store_detail or {}).get("opensearchServerlessConfiguration") or {}).get("collectionArn", "")


def _cost_note(info: KnowledgeBaseInfo, monthly: float | None, sharing: int) -> str:
    """
    What the cost is, in words; `sharing` is how many knowledge bases use the same collection, this one included.
    """
    if monthly is None:
        label = idle_cost_label(info)
        return "" if label == "-" else label
    if sharing > 1:
        return f"one collection's cost, shared by {sharing} knowledge bases"
    return "OpenSearch Serverless's minimum, even when idle"


def listed_kb(info: KnowledgeBaseInfo, prices: dict[str, float], *, is_described: bool, has_shared_name: bool,
              sharing: int) -> ListedKb:
    """
    What the list says about one knowledge base, as far as it's read.
    """
    is_known = is_described and "describe" not in info.errors
    found = kb_findings(info, prices=prices) if is_known else []
    warnings = sum(level == "warn" for level, _ in found)
    status = kb_status(info, warnings, is_described=is_described)
    monthly = vector_store_monthly_cost(info, prices) if is_known else None
    last_sync = info.last_sync
    error = info.errors.get("describe", "")
    return ListedKb(
        id=info.id, name=info.name or info.id, ref=info.id if has_shared_name or not info.name else info.name,
        description=info.description, is_described=is_described,
        kind=_KB_TYPES.get(info.kb_type, info.kb_type.capitalize()),
        vector_store=store_name(info.vector_store) if info.vector_store else "",
        embedding_model=short_model(info.embedding_model) if info.embedding_model else "",
        sources=[ListedSource(ds.id, ds.name or ds.id, ds.source_type, ds.location) for ds in info.data_sources],
        status=status.label, tone=status.tone, why=status.why, headline=_headline(leading_warning(found)),
        warnings=warnings, documents=documents_read(info), failed=documents_failed(info),
        last_sync=last_sync.started if last_sync else None, last_sync_status=last_sync.status if last_sync else "",
        monthly_cost=monthly, cost_note=_cost_note(info, monthly, sharing) if is_known else "",
        rank=list(problem_rank(status, info, warnings)),
        describe_error=_why(error, _SECTIONS["describe"][1]) if error else "",
    )


def list_notes(kbs: list[KnowledgeBaseInfo]) -> list[ListNote]:
    """
    A note for each part that couldn't be read, with how many knowledge bases it's missing from and the permission it
    needs. One that couldn't be described at all says so on its own line instead.
    """
    notes = []
    for section in _NOTED_SECTIONS:
        codes = [info.errors[section] for info in kbs if section in info.errors]
        if not codes:
            continue
        words, permission = _SECTIONS[section]
        message = (f"Couldn't read {words} of {_plural(len(codes), 'knowledge base')} ({_why(codes[0], permission)}), "
                   "so the list says less about them.")
        notes.append(ListNote("warn", message, _prose_parts(message)))
    return notes


@dataclass
class _Kept:
    """
    The region's knowledge bases as far as they're read, the steps done and when the first was.
    """

    kbs: list[KnowledgeBaseInfo]
    steps: list[str]
    seconds_at: float
    read_at: datetime


class KbLister:
    """
    The knowledge base list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once
    read once.
    """

    def __init__(self) -> None:
        self._kept: _Kept | None = None
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False) -> KbListing:
        """
        The region's knowledge bases read up to `step` ('list' or 'details'); refresh=True reads them again. Raises
        ValueError for a step there isn't.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        with self._lock:
            kept = self._kept
            is_stale = kept is None or refresh or time.monotonic() - kept.seconds_at >= LIST_KEPT
            is_enough = not is_stale and (step in kept.steps)
            if not is_enough:
                kept = self._read_step(core, step)
                self._kept = kept
            return self._answer(core, kept, from_memory=is_enough)

    @staticmethod
    def _read_step(core: Any, step: str) -> _Kept:
        needs_details = step == "details"
        kbs = core.list_knowledge_bases(details=needs_details)
        return _Kept(kbs, list(STEPS) if needs_details else ["list"], time.monotonic(), _utcnow())

    @staticmethod
    def _answer(core: Any, kept: _Kept, *, from_memory: bool) -> KbListing:
        names = Counter(info.name.lower() for info in kept.kbs)
        collections = Counter(_collection(info) for info in kept.kbs)
        is_described = "details" in kept.steps
        kbs = [listed_kb(info, core.prices, is_described=is_described, has_shared_name=names[info.name.lower()] > 1,
                         sharing=collections[_collection(info)])
               for info in kept.kbs]
        return KbListing(region=core.region, steps=list(kept.steps), kbs=kbs, notes=list_notes(kept.kbs),
                         read_at=kept.read_at, from_memory=from_memory)
