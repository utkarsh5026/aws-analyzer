"""
The page of an OpenSearch domain or Serverless collection as data for the web page: its Overview (GET
/api/opensearch/store: the verdict, the numbers, its indexes, what to fix, what it costs and how it's set up) and one of
its indexes (GET /api/opensearch/index: its vector fields, the fields to filter on, the query to copy, its mapping).

Both come from one read, `indexes()` beside the Serverless capacity, kept for PAGE_KEPT seconds, and are worked out by
the pure analysis in opensearch/analysis/. A store whose endpoint can't be reached from here still has a page: its
settings, and why its indexes can't be read.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.errors import _why
from .._kit.fmt import _utcnow
from ..opensearch.analysis.answers import index_answers, store_answers
from ..opensearch.analysis.capacity import ServerlessCapacity, group_of, region_capacity
from ..opensearch.analysis.code import client_setup, query_python
from ..opensearch.analysis.cost import domain_monthly_cost
from ..opensearch.analysis.filter_text import FilterField, filterable_fields
from ..opensearch.analysis.findings import _is_serverless, index_findings, store_findings
from ..opensearch.analysis.listing import kind_words, reach_words, settings_findings
from ..opensearch.analysis.overview import (
    IndexStatus, StoreVerdict, idle_findings, index_status, index_verdict, missing_vectors, passing_checks,
    store_verdict, vectors_line, warnings_inside,
)
from ..opensearch.analysis.parsing import _SPACE_NAMES, score_meaning
from ..opensearch.analysis.queries import knn_query
from ..opensearch.analysis.refusals import explain_request
from ..opensearch.analysis.vectors import domain_knn_memory, index_vector_memory, vector_count, vector_memory
from ..opensearch.analysis.words import (
    _NETWORK, _compression_label, _method_settings, _node_label, _shards_label, _storage_label,
)
from ..opensearch.http import OpenSearchError
from ..opensearch.models import Collection, Domain, Endpoint, IndexInfo, Overview, StoreReport, VectorField
from ..opensearch.prices import EMBEDDING_MODELS, usual_model
from .os_list import StoreCost, store_cost
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "opensearch"
PAGE_KEPT = 120.0
_EXAMPLE_HITS = 10
_ARN_REGION = 3
_READ_WORDS = {
    "_cat/indices": "the indexes' sizes and document counts",
    "_mapping": "some indexes' fields",
    "_settings": "some indexes' settings",
    "segments": "how many segments each index has",
    "health": "the cluster's health",
    "k-NN stats": "the k-NN plugin's memory use",
}

Store = Domain | Collection | Endpoint


@dataclass
class PageSetting:
    """
    One line of how it's set up.
    """

    label: str
    value: str


@dataclass
class PageStore:
    """
    The domain, collection or address the page is about. `kind` is 'domain', 'collection' or 'endpoint', `reach` who
    can reach it, `dashboard` the address of its OpenSearch Dashboards.
    """

    kind: str
    name: str
    id: str
    arn: str
    region: str
    kind_words: str
    description: str
    endpoint: str
    dashboard: str
    reach: str
    created: datetime | None
    is_serverless: bool


@dataclass
class PageIndex:
    """
    One index's line: what it holds, its first vector field in words, its status, and the paths of its vector fields.
    `missing` is how many documents have no vector, `memory` what its graphs need over every copy.
    """

    name: str
    documents: int | None
    size_bytes: int | None
    vectors: str
    vector_fields: list[str]
    missing: int
    memory: int | None
    text_field: str
    created: datetime | None
    status: IndexStatus


@dataclass
class StoreNumbers:
    """
    The strip's numbers, over all its indexes; `knn_memory` is what the data nodes can hold (None on Serverless).
    """

    indexes: int
    vector_indexes: int
    documents: int
    size_bytes: int
    missing: int
    vector_memory: int | None
    knn_memory: float | None
    health: str


@dataclass
class PageCostPart:
    """
    A part of what a domain costs a month; `monthly` None when its price isn't known.
    """

    label: str
    monthly: float | None


@dataclass
class StorePage:
    """
    The page of one domain, collection or address: see the module's words. `unread` says why its indexes can't be read
    from here ('' when they were), and `notes` what else couldn't be.
    """

    store: PageStore
    read_at: datetime
    verdict: StoreVerdict
    numbers: StoreNumbers | None
    indexes: list[PageIndex]
    findings: list[PageFinding]
    answers: list[PageAnswer]
    passing: list[str]
    cost: StoreCost
    cost_parts: list[PageCostPart]
    capacity: ServerlessCapacity | None
    settings: list[PageSetting]
    unread: list[dict[str, Any]]
    notes: list[str] = field(default_factory=list)


@dataclass
class EmbeddingChoice:
    """
    A Bedrock model whose vectors fit a field, for embedding a question.
    """

    id: str
    label: str


@dataclass
class PageVector:
    """
    One vector field: what it holds, how its graph is built, how to read a score in it, the models that fit it, and the one a question is
    embedded with when none is picked ('' when there's no saying).
    """

    path: str
    dimension: int | None
    engine: str
    similarity: str
    graph: str
    compression: str
    documents: int | None
    memory: int | None
    nested_in: str
    score_meaning: str
    models: list[EmbeddingChoice]
    usual_model: str


@dataclass
class IndexPage:
    """
    One index: its line, the verdict, its vector fields, the fields a filter can use, a k-NN query to copy, its mapping
    and its settings.
    """

    index: PageIndex
    verdict: StoreVerdict
    shards: str
    vectors: list[PageVector]
    filters: list[FilterField]
    findings: list[PageFinding]
    answers: list[PageAnswer]
    query: str
    mapping: dict[str, Any]
    settings: list[PageSetting]
    notes: list[str]


@dataclass
class StoreRead:
    """
    What one read of a store gave: itself, its indexes (None when they couldn't be read, `problem` saying why), and
    for a collection the region's Serverless capacity.
    """

    store: Store
    report: StoreReport | None
    problem: str
    region: Overview | None
    read_at: datetime
    seconds_at: float

    @property
    def knn_memory(self) -> float | None:
        return domain_knn_memory(self.store) if isinstance(self.store, Domain) else None


def _page_store(store: Store, region: str) -> PageStore:
    if isinstance(store, Endpoint):
        return PageStore("endpoint", store.name, "", "", store.region or "", "OpenSearch by its address", "", store.url,
                         "", "", None, _is_serverless(store))
    is_domain = isinstance(store, Domain)
    arn_parts = store.arn.split(":")
    in_arn = arn_parts[_ARN_REGION] if len(arn_parts) > _ARN_REGION else ""
    dashboard = (f"{store.url}/_dashboards" if store.url and store.engine == "OpenSearch" else "") if is_domain \
        else store.dashboard
    return PageStore(
        kind="domain" if is_domain else "collection", name=store.name, id="" if is_domain else store.id, arn=store.arn,
        region=in_arn or region, kind_words=kind_words(store), description="" if is_domain else store.description,
        endpoint=store.url or "", dashboard=dashboard or "", reach=reach_words(store),
        created=None if is_domain else store.created, is_serverless=not is_domain,
    )


def _index_warnings(info: IndexInfo, read: StoreRead) -> list[tuple[str, str]]:
    store = read.store
    is_domain = isinstance(store, Domain)
    return index_findings(info, store, knn_memory=read.knn_memory, stats=read.report.knn if read.report else None,
                          version=store.version if is_domain else None,
                          data_nodes=store.instance_count if is_domain else None)


def page_index(info: IndexInfo, read: StoreRead) -> PageIndex:
    """
    One index's line.
    """
    warnings = sum(level == "warn" for level, _ in _index_warnings(info, read))
    return PageIndex(
        name=info.name, documents=info.documents, size_bytes=info.size_bytes, vectors=vectors_line(info),
        vector_fields=[vf.path for vf in info.vectors], missing=missing_vectors(info),
        memory=index_vector_memory(info), text_field=info.text_field or "", created=info.created,
        status=index_status(info, warnings),
    )


def _numbers(read: StoreRead) -> StoreNumbers | None:
    report = read.report
    if report is None:
        return None
    memory = [need for need in (index_vector_memory(info, native=True) for info in report.vector_indexes)
              if need is not None]
    return StoreNumbers(
        indexes=len(report.indexes), vector_indexes=len(report.vector_indexes),
        documents=sum(info.documents or 0 for info in report.indexes),
        size_bytes=sum(info.size_bytes or 0 for info in report.indexes),
        missing=sum(missing_vectors(info) for info in report.vector_indexes),
        vector_memory=sum(memory) if memory else None, knn_memory=read.knn_memory,
        health=report.health.status if report.health else "",
    )


def _on_or_off(value: bool | None) -> str:
    return "not known" if value is None else "on" if value else "off"


def _domain_settings(domain: Domain) -> list[PageSetting]:
    zones = "with standby" if domain.standby else ("one zone" if domain.zones == 1 else f"{domain.zones} zones")
    rows = [
        ("Data nodes", _node_label(domain).replace("\n", ", ")),
        ("Zones", zones),
        ("Storage", _storage_label(domain)),
        ("Reached from", f"VPC {domain.vpc}" if domain.vpc else "the internet"),
        ("Sign-in inside", _on_or_off(domain.fine_grained)),
        ("Encrypted at rest", _on_or_off(domain.encrypted)),
        ("HTTPS only", _on_or_off(domain.https_only)),
        ("Update waiting", domain.update_version or "yes" if domain.update_available else "none"),
    ]
    return [PageSetting(label, value) for label, value in rows]


def _collection_settings(collection: Collection) -> list[PageSetting]:
    is_own_key = collection.kms_key in (None, "", "auto")
    network = _NETWORK.get(collection.network or "", "not known")
    rows = [
        ("Second copy", "on, in another zone" if collection.standby else "off (development)"),
        ("Reached from", "the internet" if collection.network == "public" else network),
        ("Network policy", collection.network_policy or "not known"),
        ("Encryption", "a key AWS owns" if is_own_key else f"KMS key {collection.kms_key}"),
    ]
    if collection.group:
        rows.append(("Collection group", collection.group))
    return [PageSetting(label, value) for label, value in rows]


def _settings(store: Store) -> list[PageSetting]:
    if isinstance(store, Domain):
        return _domain_settings(store)
    return _collection_settings(store) if isinstance(store, Collection) else []


def _read_notes(errors: dict[str, str]) -> list[str]:
    return [f"Couldn't read {_READ_WORDS.get(section, section)} ({error})." for section, error in errors.items()]


def _capacity_notes(region: Overview | None) -> list[str]:
    if region is None:
        return []
    permissions = {"capacity": ("the account's Serverless limits", "aoss:GetAccountSettings"),
                   "usage": ("the OCUs Serverless used", "cloudwatch:GetMetricData")}
    return [f"Couldn't read {words} ({_why(region.errors[section], permission)})."
            for section, (words, permission) in permissions.items() if section in region.errors]


def _cost_parts(store: Store, prices: dict[str, float]) -> list[PageCostPart]:
    if not isinstance(store, Domain):
        return []
    return [PageCostPart(label[:1].upper() + label[1:], monthly) for label, monthly in domain_monthly_cost(store, prices).items()]


def store_page(read: StoreRead, prices: dict[str, float], region: str) -> StorePage:
    """
    The page, from what was read (pure).
    """
    store, report = read.store, read.report
    capacity = region_capacity(read.region, prices) if read.region else None
    is_address = isinstance(store, Endpoint)
    cost = StoreCost(None, "") if is_address else store_cost(store, capacity, prices)
    found = [] if is_address else settings_findings(store, prices)
    if report is not None:
        found = found + store_findings(report, read.knn_memory) + warnings_inside(report)
        if not is_address:
            group = group_of(store, capacity) if isinstance(store, Collection) else None
            found += idle_findings(store, report, cost.monthly, group)
    found = list(dict.fromkeys(found))
    warnings = sum(level == "warn" for level, _ in found)
    paid_alone = None if cost.shares_with else cost.monthly
    return StorePage(
        store=_page_store(store, region), read_at=read.read_at,
        verdict=store_verdict(store, report, warnings=warnings, knn_memory=read.knn_memory, monthly=paid_alone),
        numbers=_numbers(read), indexes=[page_index(info, read) for info in report.indexes] if report else [],
        findings=page_findings(found),
        answers=page_answers(store_answers(store, report, knn_memory=read.knn_memory, monthly=paid_alone)),
        passing=passing_checks(store, report, read.knn_memory), cost=cost,
        cost_parts=_cost_parts(store, prices), capacity=capacity, settings=_settings(store),
        unread=_prose_parts(read.problem) if read.problem else [],
        notes=[*_read_notes(report.errors if report else {}), *_capacity_notes(read.region)],
    )


def fitting_models(vf: VectorField) -> list[EmbeddingChoice]:
    """
    The Bedrock models that can embed a question into this field's number of dimensions.
    """
    return [EmbeddingChoice(model, spec[-1]) for model, spec in EMBEDDING_MODELS.items()
            if vf.dimension is None or vf.dimension in spec[2]]


def _page_vector(info: IndexInfo, vf: VectorField) -> PageVector:
    vectors = vector_count(info, vf)
    memory = vector_memory(vf, vectors) if vectors is not None else None
    engine = "trained model" if vf.model_id else f"{vf.engine or 'default engine'} {vf.algorithm.upper()}"
    return PageVector(
        path=vf.path, dimension=vf.dimension, engine=engine, similarity=_SPACE_NAMES.get(vf.space, vf.space),
        graph=_method_settings(vf), compression=_compression_label(vf), documents=info.with_vector.get(vf.path),
        memory=None if memory is None else memory * info.copies, nested_in=vf.nested or "",
        score_meaning=score_meaning(vf), models=fitting_models(vf), usual_model=usual_model(vf.dimension),
    )


def _example_query(info: IndexInfo, store: Store, region: str) -> str:
    if not info.vectors:
        return ""
    body = knn_query(info.vectors[0], [0.0], _EXAMPLE_HITS, exclude=[vf.path for vf in info.vectors])
    return query_python(body, info.name, client_setup(store, region), dimension=info.vectors[0].dimension)


def index_page(info: IndexInfo, read: StoreRead, region: str) -> IndexPage:
    """
    One index's page, from what was read (pure).
    """
    found = _index_warnings(info, read)
    warnings = sum(level == "warn" for level, _ in found)
    return IndexPage(
        index=page_index(info, read), verdict=index_verdict(info, warnings=warnings, knn_memory=read.knn_memory),
        shards="managed by Serverless" if _is_serverless(read.store) else _shards_label(info),
        vectors=[_page_vector(info, vf) for vf in info.vectors], filters=filterable_fields(info),
        findings=page_findings(found),
        answers=page_answers(index_answers(read.store, info, knn_memory=read.knn_memory)),
        query=_example_query(info, read.store, region), mapping=info.mapping or {},
        settings=[PageSetting(key, str(value)) for key, value in sorted((info.settings or {}).items())],
        notes=_read_notes(info.errors),
    )


def index_names(core: Any, store: Any) -> list[str]:
    """
    A store's own indexes, for the closest names to one that isn't there; [] when they can't be listed.
    """
    try:
        return [info.name for info in core.cat_indices(store) if not info.name.startswith(".")]
    except OpenSearchError:
        return []


class StorePages:
    """
    Domains' and collections' pages, each read kept for PAGE_KEPT seconds, so moving between a page's tabs and indexes
    reads nothing.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[str, StoreRead] = {}
        self._locks: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)

    def page(self, name: str, *, refresh: bool = False) -> StorePage:
        """
        One store's page. LookupError when there's no domain or collection of that name.
        """
        core = self.runner.core(SERVICE)
        return store_page(self._read(core, name, refresh=refresh), core.prices, core.region)

    def index(self, name: str, index: str, *, refresh: bool = False) -> IndexPage:
        """
        One index's page: from the store's read, or read by itself when that left it out (a hidden index, an alias).
        """
        core = self.runner.core(SERVICE)
        read = self._read(core, name, refresh=refresh)
        known = read.report.indexes if read.report else []
        info = next((each for each in known if each.name == index), None)
        return index_page(info or core.index(read.store, index), read, core.region or "")

    def _read(self, core: Any, name: str, *, refresh: bool) -> StoreRead:
        with self._locks[name]:
            kept = self._kept.get(name)
            if kept is not None and not refresh and time.monotonic() - kept.seconds_at < PAGE_KEPT:
                return kept
            read = self._read_now(core, name)
            self._kept[name] = read
            return read

    @staticmethod
    def _read_now(core: Any, name: str) -> StoreRead:
        store = found_store(core, name)
        if isinstance(store, Domain):
            store = core.domain(store.name, refresh=True)
        elif isinstance(store, Collection):
            store = core.collection(store.id or store.name, refresh=True)
        is_running = not isinstance(store, Collection) or store.status in ("", "ACTIVE")
        report, problem = None, ""
        if is_running:
            try:
                report = core.indexes(store)
            except OpenSearchError as exc:
                problem = explain_request(exc, lambda at: index_names(core, at))
        region = core.serverless() if isinstance(store, Collection) else None
        return StoreRead(store, report, problem, region, _utcnow(), time.monotonic())


def found_store(core: Any, name: str) -> Store:
    """
    The domain, collection or address a page is about; LookupError, with the closest names, when there's none.
    """
    try:
        return core.resolve(name)
    except ValueError as exc:
        raise LookupError(str(exc)) from exc
