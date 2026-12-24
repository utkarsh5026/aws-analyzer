"""
Every knowledge base of the region on one map: the buckets and sites that feed them, the databases that hold their
vectors and the models that made them, each drawn once however many knowledge bases share it, so it's plain what a
change to one would reach. Pure: worked out from list_knowledge_bases(), agents() and the region's vector collections.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._bedrock.prices import short_model
from ..._kit.fmt import _plural, human_money

from ..models import AgentLinks, DataSourceInfo, KnowledgeBaseInfo
from .connections import (
    _SOURCE_WORDS, FILES, MODEL, STORE, ConnectionFact, ConnectionMap, ConnectionNode, ConnectionWire, Opening,
    _source_name,
    _source_note, _store_icon, store_opening,
)
from .cost import vector_store_monthly_cost
from .findings import kb_findings
from .listing import kb_status, problem_rank
from .store_place import StorePlace, store_place

KB = "kb"
_NAMED_MOST = 3


@dataclass
class SpareCollection:
    """
    An OpenSearch Serverless vector collection of the region: its name, ID and ARN.
    """

    name: str
    id: str
    arn: str


@dataclass
class _Shared:
    """
    One thing on the map as it's put together: its node, and the knowledge bases that use it.
    """

    node: ConnectionNode
    kbs: list[str] = field(default_factory=list)


def _users_named(names: list[str]) -> str:
    """
    'support-docs, hr-policies and 2 more'.
    """
    unique = list(dict.fromkeys(names))
    shown, more = unique[:_NAMED_MOST], len(unique) - _NAMED_MOST
    if more > 0:
        return f"{', '.join(shown)} and {more} more"
    return " and ".join(filter(None, [", ".join(shown[:-1]), shown[-1]])) if shown else ""


def _kb_node(info: KnowledgeBaseInfo, prices: dict[str, float] | None, links: AgentLinks,
             *, has_shared_name: bool) -> tuple[ConnectionNode, tuple[float, ...]]:
    found = [] if "describe" in info.errors else kb_findings(info, prices=prices)
    warnings = sum(level == "warn" for level, _ in found)
    status = kb_status(info, warnings)
    ref = info.id if has_shared_name or not info.name else info.name
    agents = [agent.name or agent.id for agent in links.asking(info.id)]
    asked = _users_named(agents) or ("not known" if links.error or links.not_known else "no agent")
    facts = [ConnectionFact("Status", status.label, status.tone if status.tone in ("bad", "warn", "ok") else ""),
             ConnectionFact("Data sources", f"{len(info.data_sources):,}"), ConnectionFact("Asked by", asked)]
    node = ConnectionNode(
        f"kb:{info.id}", KB, "bedrock", info.name or info.id, "Knowledge base",
        info.description or "It has no description.",
        " · ".join(part for part in (status.label, status.why) if part), status.tone, facts,
        [Opening("See its connections", "kb", ref, {"tab": "connections"}), Opening("Open it", "kb", ref)],
        f"{_users_named(agents)} can't answer from its documents." if agents else "")
    return node, problem_rank(status, info, warnings)


def _source_shared(ds: DataSourceInfo) -> _Shared:
    is_bucket = bool(ds.bucket)
    opens = [Opening("Open the bucket", "bucket", f"s3://{ds.bucket}/")] if is_bucket else []
    return _Shared(ConnectionNode(
        f"files:{ds.bucket or ds.location or ds.id}", FILES, "s3" if is_bucket else "globe", _source_name(ds),
        _SOURCE_WORDS.get(ds.source_type, ds.source_type.replace("_", " ").capitalize()), "", opens=opens))


def _store_shared(place: StorePlace, region: str) -> _Shared:
    return _Shared(ConnectionNode(
        f"store:{place.key}", STORE, _store_icon(place.kind), place.name,
        f"{place.title} {place.container_words}".strip(), "", facts=[], opens=store_opening(place, region)))


def _model_shared(info: KnowledgeBaseInfo) -> _Shared:
    dims = f"{info.embedding_dims:,} numbers a chunk" if info.embedding_dims else ""
    return _Shared(ConnectionNode(
        f"model:{info.embedding_model}", MODEL, "cpu", short_model(info.embedding_model), "Embedding model on Bedrock",
        "", dims, facts=[ConnectionFact("Model", info.embedding_model, code=True)],
        opens=[Opening("See the model", "models", info.embedding_model)]))


class _RegionMap:
    """
    The region's map as it's put together, a knowledge base at a time.
    """

    def __init__(self, region: str, prices: dict[str, float] | None) -> None:
        self.region, self.prices = region, prices
        self.kbs: list[ConnectionNode] = []
        self.shared: dict[str, _Shared] = {}
        self.wires: dict[tuple[str, str], ConnectionWire] = {}

    def _use(self, thing: _Shared, name: str) -> _Shared:
        kept = self.shared.setdefault(thing.node.key, thing)
        if name not in kept.kbs:
            kept.kbs.append(name)
        return kept

    def _wire(self, start: str, end: str, tone: str = "") -> None:
        wire = self.wires.setdefault((start, end), ConnectionWire(start, end, tone))
        wire.tone = "bad" if tone == "bad" else wire.tone

    def add(self, info: KnowledgeBaseInfo, node: ConnectionNode) -> None:
        """
        A knowledge base, with what feeds it, holds its vectors and makes them.
        """
        self.kbs.append(node)
        for ds in info.data_sources:
            source = self._use(_source_shared(ds), node.name)
            note, tone = _source_note(ds, {})
            if tone == "bad":
                source.node.note, source.node.tone = note, tone
            self._wire(source.node.key, node.key, tone)
        place = store_place(info.vector_store, info.vector_store_detail)
        last = node.key
        if place:
            store = self._use(_store_shared(place, self.region), node.name)
            self._tell_store(store.node, info, place)
            self._wire(node.key, store.node.key, store.node.tone)
            last = store.node.key
        if info.embedding_model:
            self._wire(last, self._use(_model_shared(info), node.name).node.key)

    def _tell_store(self, node: ConnectionNode, info: KnowledgeBaseInfo, place: StorePlace) -> None:
        if place.index:
            node.facts.append(ConnectionFact(f"{place.index_words} of {info.name or info.id}", place.index, code=True))
        monthly = vector_store_monthly_cost(info, self.prices)
        if info.status == "FAILED":
            node.note, node.tone = "Its knowledge base failed", "bad"
        elif monthly is not None and not node.tone:
            node.note = f"At least {human_money(monthly)} a month"

    def add_spares(self, collections: list[SpareCollection]) -> None:
        """
        The vector collections no knowledge base here points at.
        """
        used = {thing.node.key.rsplit("/", 1)[-1] for thing in self.shared.values()}
        for each in collections:
            if each.id in used:
                kept = next(thing for thing in self.shared.values() if thing.node.key.endswith(f"/{each.id}"))
                kept.node.name = each.name
                continue
            place = StorePlace("OPENSEARCH_SERVERLESS", "OpenSearch Serverless", each.name, each.arn, "collection")
            thing = _store_shared(place, self.region)
            thing.node.note, thing.node.tone = "No knowledge base uses it", "warn"
            self.shared[thing.node.key] = thing

    def nodes(self) -> list[ConnectionNode]:
        """
        Every node, each shared thing with what relies on it said.
        """
        for thing in self.shared.values():
            _tell_users(thing)
        return [*self.kbs, *(thing.node for thing in self.shared.values())]


def _tell_users(thing: _Shared) -> None:
    node, users = thing.node, thing.kbs
    node.users = users
    if not users:
        node.says = ("No knowledge base in this region points at this vector collection. It may be left over from one "
                     "that was deleted, or an application of yours may use it directly. A collection is paid for "
                     "around the clock.")
        return
    named, one = _users_named(users), len(users) == 1
    node.facts.insert(0, ConnectionFact("Used by", _plural(len(users), "knowledge base")))
    says, gone = {
        FILES: (f"Feeds {named}.", f"{named} {'gets' if one else 'get'} no new files. What's already indexed stays."),
        STORE: (f"Holds the vectors of {named}.", f"{named} {'stops' if one else 'stop'} answering."),
        MODEL: (f"Makes the vectors of {named}, and turns every question asked of {'it' if one else 'them'} into "
                "numbers.", f"{named} {'stops' if one else 'stop'} answering."),
    }[node.lane]
    node.says, node.gone = says, gone


def region_map(kbs: list[KnowledgeBaseInfo], links: AgentLinks, collections: list[SpareCollection], *, region: str,
               prices: dict[str, float] | None = None) -> ConnectionMap:
    """
    The region's knowledge bases, the ones with a problem first, with everything they share drawn once.
    """
    names = [info.name.lower() for info in kbs]
    ranked = [(info, *_kb_node(info, prices, links, has_shared_name=names.count(info.name.lower()) > 1))
              for info in kbs]
    ranked.sort(key=lambda each: each[2], reverse=True)
    drawn = _RegionMap(region, prices)
    for info, node, _ in ranked:
        drawn.add(info, node)
    drawn.add_spares(collections)
    return ConnectionMap(drawn.nodes(), list(drawn.wires.values()))


def region_headline(drawn: ConnectionMap) -> str:
    """
    The region in one sentence: '4 knowledge bases, 5 vector databases, and 1 that nothing here uses'.
    """
    kbs = sum(node.lane == KB for node in drawn.nodes)
    stores = [node for node in drawn.nodes if node.lane == STORE]
    spare = sum(not node.users for node in stores)
    words = f"{_plural(kbs, 'knowledge base')} and {_plural(len(stores), 'vector database')}"
    return f"{words}, {spare} of them used by no knowledge base here" if spare else words
