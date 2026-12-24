"""
What a Bedrock knowledge base is connected to, as data, in three pages:

    GET /api/bedrock_kb/kbs/<kb>/connections         the map: its data sources, how they're cut, the embedding model,
                                                     the vector database with its index and fields, and the agents
                                                     (with their Lambda functions) that search it, each with what it
                                                     is, what stops without it and what opens it
    GET /api/bedrock_kb/kbs/<kb>/connections/checks  what's slower to ask, so the map doesn't wait for it: the index
                                                     as OpenSearch itself describes it, held against what the
                                                     knowledge base expects, and what IAM's policy simulator says its
                                                     role may do
    GET /api/bedrock_kb/kbs/<kb>/trace?uri=          one file followed into the index: how far it got, its chunks, and
                                                     the field each part of a chunk is in
    GET /api/bedrock_kb/connections                  the region's knowledge bases on one map, what they share drawn
                                                     once

The analysis is pure, in bedrock_kb/analysis/ (connections, region_connections, store_place, role, trace). The region's
agents are kept for AGENTS_KEPT seconds, since every page needs all of them. Nothing here writes to AWS.
"""

from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_name, _why
from .._kit.fmt import _utcnow
from ..bedrock_kb.analysis.connections import (
    INDEX_KEY, STORE_KEY, ConnectionNode, ConnectionWire, ConnectionFact, agent_notes, arn_region, connection_map,
    connections_headline, console_page, embedding_name, field_key,
)
from ..bedrock_kb.analysis.region_connections import SpareCollection, region_headline, region_map
from ..bedrock_kb.analysis.role import DENIED, UNKNOWN, RoleCheck, role_needs
from ..bedrock_kb.analysis.store_place import VECTOR_ROLE, StoreField, StorePlace, store_place
from ..bedrock_kb.analysis.trace import FileTrace, file_trace
from ..bedrock_kb.helpers import sync_command
from ..bedrock_kb.models import AgentLinks, KnowledgeBaseInfo
from .kb_pages import FilePage, KbPages, _kb_json

AGENTS_KEPT = 300.0
OPENSEARCH = "opensearch"
VECTOR_SEARCH = "VECTORSEARCH"
_LEADING_COUNT = re.compile(r"^\d+\+? chunks?, ")
_OPENSEARCH_KINDS = ("OPENSEARCH_SERVERLESS", "OPENSEARCH_MANAGED_CLUSTER")


@dataclass
class PageRole:
    """
    The IAM role a knowledge base runs as: its name and the console page that shows its policies ('' when there's
    none to link to).
    """

    name: str
    console: str


@dataclass
class ConnectionsPage:
    """
    A knowledge base's map: see bedrock_kb/analysis/connections.py's ConnectionMap.
    """

    kb: dict[str, str]
    headline: str
    nodes: list[ConnectionNode]
    wires: list[ConnectionWire]
    notes: list[str]
    role: PageRole
    read_at: datetime
    from_memory: bool


@dataclass
class NodeNews:
    """
    What a check found out about one thing on the map: facts to add, and a better name, note or tone when it has one.
    """

    key: str
    facts: list[ConnectionFact] = field(default_factory=list)
    name: str = ""
    note: str = ""
    tone: str = ""


@dataclass
class PageCheck:
    """
    One thing the role needs: what for in words, what IAM's simulator decided ('allowed', 'denied', 'unknown'), the
    permission and resource it was asked about, and why it isn't known.
    """

    words: str
    decision: str
    action: str
    resource: str
    node: str
    why: str = ""


@dataclass
class ConnectionChecks:
    """
    What the slower reads found: news about the map's things, the role's permissions with what the check can't see,
    problems in a sentence each, and notes on what couldn't be read.
    """

    news: list[NodeNews] = field(default_factory=list)
    role: list[PageCheck] = field(default_factory=list)
    role_note: str = ""
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)


@dataclass
class TraceField:
    """
    A field of the index and the part of a chunk that's in it ('text', 'metadata', 'vector', ...).
    """

    role: str
    name: str


@dataclass
class TracePage:
    """
    One file followed into the index: the file with its chunks and metadata, how far it got, the model that makes its
    vectors, where they're kept and in which fields, and the sync command when a sync is what it needs.
    """

    page: FilePage
    trace: FileTrace
    cut: str
    model: str
    dims: int | None
    store: str
    store_name: str
    index: str
    fields: list[TraceField]
    sync_command: str


@dataclass
class RegionConnections:
    """
    The region's map.
    """

    region: str
    headline: str
    nodes: list[ConnectionNode]
    wires: list[ConnectionWire]
    notes: list[str]
    read_at: datetime


def _page_role(info: KnowledgeBaseInfo, region: str) -> PageRole:
    name = info.role_arn.rsplit("/", 1)[-1]
    return PageRole(name, console_page(info.role_arn, region, f"iam/home#/roles/details/{name}") if name else "")


def _field_problem(each: StoreField, index: Any, info: KnowledgeBaseInfo) -> str:
    """
    What's wrong between what Bedrock writes to a field and what the index's mapping holds, '' when nothing is.
    """
    if each.role != VECTOR_ROLE:
        return ""
    vector = next((vf for vf in index.vectors if vf.path == each.name), None)
    if vector is None:
        return (f"The index has no vector field named {each.name}, which is where Bedrock is set to write: syncs and "
                "searches fail until the names match.")
    dims = info.embedding_dims
    if dims and vector.dimension and dims != vector.dimension:
        return (f"The model makes {dims:,} numbers a chunk and the field {each.name} takes {vector.dimension:,}: syncs "
                "fail until the index is made again to match.")
    return ""


def _field_news(each: StoreField, index: Any, problem: str) -> NodeNews:
    news = NodeNews(field_key(each.role))
    vector = next((vf for vf in index.vectors if vf.path == each.name), None)
    kind = "knn_vector" if vector else index.fields.get(each.name, "")
    if kind:
        news.facts.append(ConnectionFact("Type in the index", kind, code=True))
    if vector and vector.dimension:
        tone = "bad" if problem else "ok"
        news.facts.append(ConnectionFact("Dimensions the index takes", f"{vector.dimension:,}", tone))
    if problem:
        news.note, news.tone = "Doesn't match the model" if vector else "Not in the index", "bad"
    return news


def index_checks(info: KnowledgeBaseInfo, place: StorePlace, index: Any) -> ConnectionChecks:
    """
    The index as OpenSearch describes it (its IndexInfo), held against what the knowledge base expects of it.
    """
    checks = ConnectionChecks()
    about = NodeNews(INDEX_KEY)
    if index.top_docs is not None:
        about.facts.append(ConnectionFact("Entries", f"{index.top_docs:,}"))
        about.note = f"{index.top_docs:,} {'entry' if index.top_docs == 1 else 'entries'}"
    checks.news.append(about)
    for each in place.fields:
        problem = _field_problem(each, index, info)
        checks.news.append(_field_news(each, index, problem))
        if problem:
            checks.problems.append(problem)
    return checks


def _check_why(check: RoleCheck) -> str:
    if check.error:
        return _why(check.error, "iam:SimulatePrincipalPolicy")
    if check.missing:
        return f"its policy depends on {', '.join(check.missing)}"
    return ""


def role_page_checks(found: list[RoleCheck]) -> tuple[list[PageCheck], str, list[str]]:
    """
    The role's checks as the page draws them, what they can't see, and a problem per refusal.
    """
    checks = [PageCheck(each.need.words, each.decision, each.need.action, each.need.resource, each.need.node,
                        _check_why(each)) for each in found]
    if found and all(each.decision == UNKNOWN and each.error for each in found):
        return [], f"What the role may do couldn't be checked ({_check_why(found[0])}).", []
    problems = [f"The role's IAM policies don't let it {each.need.words} ({each.need.action} on "
                f"{each.need.resource})." for each in found if each.decision == DENIED]
    note = ("From the role's IAM policies alone. A bucket's own policy, a KMS key or a collection's data access policy "
            "can still refuse it.") if found else ""
    return checks, note, problems


class KbConnections:
    """
    The connection pages' reads, over the knowledge base pages' own (KbPages), the region's agents kept between them.
    """

    def __init__(self, pages: KbPages) -> None:
        self.pages = pages
        self._agents: AgentLinks | None = None
        self._agents_at = 0.0
        self._lock = threading.Lock()

    def _links(self, *, refresh: bool = False) -> AgentLinks:
        with self._lock:
            is_fresh = time.monotonic() - self._agents_at < AGENTS_KEPT
            if self._agents is None or refresh or not is_fresh:
                self._agents, self._agents_at = self.pages._core().agents(), time.monotonic()
            return self._agents

    def page(self, kb: str, *, refresh: bool = False) -> ConnectionsPage:
        """
        A knowledge base's map.
        """
        core = self.pages._core()
        kept, from_memory = self.pages._files(self.pages._kb_id(kb), refresh=refresh)
        links = self._links(refresh=refresh)
        drawn = connection_map(kept.info, kept.inventory, links, region=core.region, prices=core.prices)
        return ConnectionsPage(
            kb=_kb_json(kept.info, core.region), headline=connections_headline(kept.info, links), nodes=drawn.nodes,
            wires=drawn.wires, notes=drawn.notes, role=_page_role(kept.info, core.region), read_at=kept.read_when,
            from_memory=from_memory)

    def checks(self, kb: str) -> ConnectionChecks:
        """
        What the index and the role say, each part that couldn't be read a note.
        """
        kept, _ = self.pages._files(self.pages._kb_id(kb))
        info = kept.info
        place = store_place(info.vector_store, info.vector_store_detail)
        checks = self._index(info, place) if place and place.kind in _OPENSEARCH_KINDS else ConnectionChecks()
        needs = role_needs(info) if info.role_arn else []
        found, checks.role_note, problems = role_page_checks(
            self.pages._core().check_role(info.role_arn, needs) if needs else [])
        checks.role = found
        checks.problems += problems
        return checks

    def _index(self, info: KnowledgeBaseInfo, place: StorePlace) -> ConnectionChecks:
        from ..opensearch.analysis.refusals import explain_request
        from ..opensearch.http import OpenSearchError

        region = self.pages._core().region
        where = arn_region(place.address)
        if where and where != region:
            return ConnectionChecks(notes=[f"The index is in {where}, and this page reads {region} only."])
        core = self.pages.runner.core(OPENSEARCH)
        try:
            is_collection = place.kind == "OPENSEARCH_SERVERLESS"
            store = core.collection(place.name) if is_collection else core.domain(place.name)
        except (ClientError, BotoCoreError) as exc:
            return ConnectionChecks(notes=[f"The vector database couldn't be looked up ({_error_name(exc)})."])
        except ValueError as exc:
            return ConnectionChecks(news=[NodeNews(STORE_KEY, note="Not found", tone="bad")], problems=[f"{exc}."])
        named = [NodeNews(STORE_KEY, name=store.name)]
        try:
            checks = index_checks(info, place, core.index(store, place.index))
        except OpenSearchError as exc:
            words = explain_request(exc, lambda _: [])
            return ConnectionChecks(news=named, notes=[f"What's in the index couldn't be read. {words}"])
        checks.news += named
        return checks

    def trace(self, kb: str, uri: str) -> TracePage:
        """
        One file followed into the index.
        """
        page = self.pages.file_page(kb, uri)
        kept, _ = self.pages._files(self.pages._kb_id(kb))
        info = kept.info
        f = self.pages._file(kept, page.file.uri)
        trace = file_trace(f)
        place = store_place(info.vector_store, info.vector_store_detail)
        cut = next((step.says for step in page.steps if step.step == "Cut into chunks"), "")
        cut = _LEADING_COUNT.sub("", cut)
        command = sync_command(info.id, f.data_source_id, self.pages._core().region) if trace.needs_sync else ""
        return TracePage(
            page=page, trace=trace, cut=cut, model=embedding_name(info), dims=info.embedding_dims,
            store=place.title if place else "", store_name=place.name if place else "",
            index=place.index if place else "",
            fields=[TraceField(each.role, each.name) for each in place.fields] if place else [], sync_command=command)

    def region(self, *, refresh: bool = False) -> RegionConnections:
        """
        The region's knowledge bases on one map, with the vector collections none of them uses.
        """
        core = self.pages._core()
        kbs = core.list_knowledge_bases(details=True)
        links = self._links(refresh=refresh)
        collections, note = self._collections()
        drawn = region_map(kbs, links, collections, region=core.region, prices=core.prices)
        return RegionConnections(core.region, region_headline(drawn), drawn.nodes, drawn.wires,
                                 ([note] if note else []) + agent_notes(links), _utcnow())

    def _collections(self) -> tuple[list[SpareCollection], str]:
        try:
            found = self.pages.runner.core(OPENSEARCH).list_collections()
        except (ClientError, BotoCoreError) as exc:
            why = _why(_error_name(exc), "aoss:ListCollections")
            return [], f"The region's OpenSearch collections couldn't be listed ({why}), so unused ones aren't shown."
        return [SpareCollection(each.name, each.id, each.arn) for each in found if each.kind == VECTOR_SEARCH], ""
