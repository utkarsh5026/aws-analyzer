"""
A Bedrock knowledge base's Overview as data (GET /api/bedrock_kb/kbs/<kb>/overview): what the page draws first, read
from describe() and file_inventory() (the same reads, kept by KbPages, as the Files tab's, so their counts agree) and
the pure analysis in bedrock_kb/analysis/overview.py:

    verdict    one sentence on whether what it answers from is all there, the numbers behind it and its tone
    tally      its listed files added up (searchable as in S3, failed, waiting for a sync, a type Bedrock passes by)
    squares    one square per file, problems first, up to SQUARES_MOST; past that only the files that need something,
               and the page draws the whole as one bar of `counts`
    syncs      every sync of the last SYNC_DAYS, oldest first, for the timeline; `last_sync` the newest that finished
               and `newest_sync` the newest of any outcome, however old
    sources    each data source as the page's "how it's built" shows it, then the embedding model and vector store
    cost       what it costs before any question is asked, part by part
    findings   kb_findings and inventory_findings, worst first; `passing`, the checks it passed
    answers    why some files aren't found and whether its answers can be wrong (bedrock_kb/analysis/answers.py), none
               when every file is in and up to date

Nothing here writes to AWS: the sync commands are to copy.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .._kit.fmt import _utcnow
from ..bedrock_kb.analysis.answers import missing_answer, wrong_answer
from ..bedrock_kb.analysis.cost import vector_store_monthly_cost
from ..bedrock_kb.analysis.files import inventory_findings, sort_files, sync_needed
from ..bedrock_kb.analysis.findings import kb_findings
from ..bedrock_kb.analysis.overview import (
    FileTally, OverviewVerdict, overview_verdict, passing_checks, recent_syncs, tally_files, unlisted_sources,
)
from ..bedrock_kb.analysis.settings import _STORE_BILLED_BY, describe_chunking, describe_parsing, store_name
from ..bedrock_kb.helpers import sync_command
from ..bedrock_kb.models import FILE_STATES, DataSourceInfo, FileInventory, IngestionJob, KnowledgeBaseInfo
from .kb_pages import KbPages, StateCount, SyncStep, _kb_json, _state_counts
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings

SQUARES_MOST = 200
SYNC_DAYS = 30
OSS = "OPENSEARCH_SERVERLESS"
_KB_TYPES = {"VECTOR": "vector search", "KENDRA": "Kendra index", "SQL": "structured data (SQL)",
             "MANAGED": "managed"}


@dataclass
class Square:
    """
    One file as a square: its name and where it is, its data source, its state with what it's called and its tone.
    """

    name: str
    uri: str
    data_source: str
    state: str
    label: str
    tone: str


@dataclass
class PageSync:
    """
    One sync: its data source, when it started and last changed, its status, and what it did (documents scanned,
    new, modified, deleted and failed), with Bedrock's reasons when it failed.
    """

    data_source: str
    started: datetime | None
    updated: datetime | None
    status: str
    scanned: int
    new: int
    modified: int
    deleted: int
    failed: int
    reasons: list[str]


@dataclass
class PageSource:
    """
    A data source as "how it's built" shows it: its name and kind (S3, WEB, ...), where it reads from, how it chunks
    and parses, whether its chunks stay when it's deleted, its last sync's status, and how many of its files wait for
    a sync.
    """

    id: str
    name: str
    kind: str
    location: str
    chunking: str
    parsing: str
    keeps_chunks: bool
    last_status: str
    last_started: datetime | None
    waiting: int


@dataclass
class KbSetup:
    """
    What the knowledge base is: its kind, vector store (its name and, for OpenSearch Serverless, its collection),
    embedding model and its dimensions.
    """

    kind: str
    vector_store: str
    store_detail: str
    embedding_model: str
    embedding_dims: int | None


@dataclass
class CostPart:
    """
    One part of what the knowledge base costs: what it is, its USD a month (None when it's paid per use or by another
    service), how it's paid, and whether it's paid per use.
    """

    label: str
    monthly: float | None
    how: str
    per_use: bool = False


@dataclass
class OverviewPage:
    """
    A knowledge base's Overview (see the module's docstring).
    """

    kb: dict[str, str]
    setup: KbSetup
    verdict: OverviewVerdict
    tally: FileTally
    counts: list[StateCount]
    squares: list[Square]
    all_squares: bool
    unlisted: list[str]
    last_sync: PageSync | None
    newest_sync: PageSync | None
    syncs: list[PageSync]
    sync_days: int
    sources: list[PageSource]
    cost: list[CostPart]
    monthly: float | None
    findings: list[PageFinding]
    passing: list[str]
    sync_steps: list[SyncStep]
    errors: dict[str, str]
    read_at: datetime
    from_memory: bool
    answers: list[PageAnswer] = field(default_factory=list)


def _page_sync(ds: DataSourceInfo, job: IngestionJob) -> PageSync:
    return PageSync(ds.name or ds.id, job.started, job.updated, job.status, job.scanned, job.new, job.modified,
                    job.deleted, job.failed, list(job.failure_reasons))


def _squares(inventory: FileInventory) -> tuple[list[Square], bool]:
    """
    Every file as a square, problems first, when there are at most SQUARES_MOST; else only those that aren't indexed
    and up to date (at most SQUARES_MOST of them), and False.
    """
    files = sort_files(inventory.files, "problems")
    all_fit = len(files) <= SQUARES_MOST
    shown = files if all_fit else [f for f in files if f.state != "indexed"][:SQUARES_MOST]
    squares = []
    for f in shown:
        label, tone = FILE_STATES.get(f.state, (f.state, ""))
        squares.append(Square(f.name, f.uri, inventory.sources.get(f.data_source_id, f.data_source_id), f.state,
                              label, tone))
    return squares, all_fit


def _sources(info: KnowledgeBaseInfo, inventory: FileInventory) -> list[PageSource]:
    waiting: dict[str, int] = {}
    for f in inventory.files:
        if f.state in ("changed", "new", "deleted"):
            waiting[f.data_source_id] = waiting.get(f.data_source_id, 0) + 1
    found = []
    for ds in info.data_sources:
        last = ds.last_sync
        found.append(PageSource(
            ds.id, ds.name or ds.id, ds.source_type, ds.location, describe_chunking(ds.chunking),
            describe_parsing(ds.parsing), ds.deletion_policy == "RETAIN", last.status if last else "",
            last.started if last else None, waiting.get(ds.id, 0)))
    return found


def _setup(info: KnowledgeBaseInfo) -> KbSetup:
    detail = (info.vector_store_detail or {}).get("opensearchServerlessConfiguration") or {}
    collection = str(detail.get("collectionArn", "")).rsplit("/", 1)[-1]
    return KbSetup(_KB_TYPES.get(info.kb_type, info.kb_type.lower()), store_name(info.vector_store),
                   collection if info.vector_store == OSS else "", info.embedding_model,
                   info.embedding_dims)


def _cost(info: KnowledgeBaseInfo, prices: dict[str, float]) -> tuple[list[CostPart], float | None]:
    """
    What the knowledge base costs before any question: OpenSearch Serverless's minimum OCUs (the one part estimated),
    or the store's own service's bill; then embedding at each sync and answers, both per use.
    """
    monthly = vector_store_monthly_cost(info, prices)
    if monthly is not None:
        ocus, hourly = prices["opensearch_min_ocus"], prices["opensearch_ocu_hour"]
        store = CostPart(f"Vector store, {ocus:g} OCUs minimum", monthly, f"${hourly:g} an OCU-hour, around the clock")
    else:
        billed_by = _STORE_BILLED_BY.get(info.vector_store, store_name(info.vector_store))
        store = CostPart("Vector store", None, f"billed by {billed_by}, not estimated")
    return [store, CostPart("Embedding at each sync", None, "per file indexed", per_use=True),
            CostPart("Answers", None, "per question", per_use=True)], monthly


def _last_sync(syncs: list[PageSync]) -> PageSync | None:
    finished = [sync for sync in syncs if sync.status == "COMPLETE" and sync.started]
    return max(finished, key=lambda sync: sync.started) if finished else None


def _newest_sync(syncs: list[PageSync]) -> PageSync | None:
    started = [sync for sync in syncs if sync.started]
    return max(started, key=lambda sync: sync.started) if started else None


def _all_syncs(info: KnowledgeBaseInfo) -> list[PageSync]:
    return [_page_sync(ds, job) for ds in info.data_sources for job in ds.jobs]


def overview_page(pages: KbPages, kb: str, *, refresh: bool = False) -> OverviewPage:
    """
    A knowledge base's Overview: its verdict, files, syncs, how it's built, cost, findings and the checks it passed.
    """
    kb_id = pages._kb_id(kb)
    kept, from_memory = pages._files(kb_id, refresh=refresh)
    info, inventory = kept.info, kept.inventory
    core = pages._core()
    region, now = core.region, _utcnow()
    pairs = kb_findings(info, prices=core.prices, files=inventory) + inventory_findings(inventory)
    warnings = sum(1 for level, _ in pairs if level == "warn")
    since = now - timedelta(days=SYNC_DAYS)
    squares, all_squares = _squares(inventory)
    cost, monthly = _cost(info, core.prices)
    syncs = _all_syncs(info)
    return OverviewPage(
        kb=_kb_json(info, region), setup=_setup(info), verdict=overview_verdict(info, inventory, warnings, now),
        tally=tally_files(inventory), counts=_state_counts(inventory), squares=squares, all_squares=all_squares,
        unlisted=unlisted_sources(inventory), last_sync=_last_sync(syncs), newest_sync=_newest_sync(syncs),
        syncs=[_page_sync(ds, job) for ds, job in recent_syncs(info, since)], sync_days=SYNC_DAYS,
        sources=_sources(info, inventory), cost=cost, monthly=monthly, findings=page_findings(pairs),
        passing=passing_checks(info, inventory),
        sync_steps=[SyncStep(ds_id, inventory.sources.get(ds_id, ds_id), sync_command(kb_id, ds_id, region))
                    for ds_id in sync_needed(inventory)],
        errors=dict(info.errors), read_at=kept.read_when, from_memory=from_memory,
        answers=page_answers([missing_answer(info, inventory, region), wrong_answer(info, inventory, region)]),
    )
