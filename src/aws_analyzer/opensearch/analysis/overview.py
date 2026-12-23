"""
What the page of a domain, a Serverless collection or one of its indexes says first, pure: the verdict (one sentence,
the numbers behind it and its tone), how each index stands, the warnings found inside its indexes, what an empty one
still costs, and the checks that passed.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.fmt import _plural, human_money, human_size
from ..helpers import version_at_least
from ..models import Collection, Domain, IndexInfo, StoreReport
from .capacity import CapacityGroup
from .findings import _open_to_anyone, index_findings
from .queries import describe_vector_field
from .vectors import index_vector_memory, vector_count

RED, YELLOW, GREEN = "red", "yellow", "green"


@dataclass
class StoreVerdict:
    """
    A page's first sentence (`headline`), the numbers behind it (`detail`) and its tone: 'bad', 'warn', 'ok' or ''.
    """

    headline: str
    detail: str
    tone: str


@dataclass
class IndexStatus:
    """
    How one index stands: a word or two, the tone of its pill, and why in a few words.
    """

    label: str
    tone: str
    why: str = ""


def missing_vectors(info: IndexInfo) -> int:
    """
    How many of an index's documents have no vector in the field missing the most; 0 when every one has, or when they
    couldn't be counted.
    """
    if not info.top_docs:
        return 0
    counts = [info.with_vector[vf.path] for vf in info.vectors if info.with_vector.get(vf.path) is not None]
    return max((info.top_docs - count for count in counts), default=0)


def index_status(info: IndexInfo, warnings: int) -> IndexStatus:
    """
    An index's status, the worst first: documents that can't be searched, documents without a vector, `warnings` about
    how it's set up, else fine. One with no vector field isn't searchable by meaning, which isn't a fault.
    """
    if info.health == RED:
        return IndexStatus("Shards missing", "bad", "some documents can't be searched")
    if info.status == "close":
        return IndexStatus("Closed", "idle", "it can't be searched until it's opened")
    missing = missing_vectors(info)
    if missing:
        return IndexStatus("Vectors missing", "warn", f"{missing:,} documents without one")
    if warnings:
        return IndexStatus("Worth a look", "warn", f"{_plural(warnings, 'warning')} about its setup")
    if not info.vectors:
        return IndexStatus("No vectors", "idle", "no field to search by meaning")
    return IndexStatus("Fine", "ok")


def vectors_line(info: IndexInfo) -> str:
    """
    '1,024 dims · faiss HNSW · cosine' for its first vector field, with how many more there are; '' without one.
    """
    if not info.vectors:
        return ""
    first = describe_vector_field(info.vectors[0])
    more = len(info.vectors) - 1
    return f"{first} and {_plural(more, 'more field')}" if more else first


def _said_of(info: IndexInfo, message: str) -> str:
    starts_a_sentence = message[:1].isupper() and not message[1:2].isupper()
    return f"In {info.name}, {message[:1].lower() + message[1:] if starts_a_sentence else message}"


def warnings_inside(report: StoreReport) -> list[tuple[str, str]]:
    """
    The warnings about each of its indexes, each naming its index: 'In legacy-faq, ...'.
    """
    store = report.store
    version = store.version if isinstance(store, Domain) else None
    nodes = store.instance_count if isinstance(store, Domain) else None
    return [(level, _said_of(info, message)) for info in report.indexes
            for level, message in index_findings(info, store, version=version, data_nodes=nodes) if level == "warn"]


def idle_findings(store: Domain | Collection, report: StoreReport | None, monthly: float | None,
                  group: CapacityGroup | None = None) -> list[tuple[str, str]]:
    """
    A warning about one that holds no index and is paid for all the same, with what would stop the bill.
    """
    if report is None or report.indexes or not monthly or store.errors.get("_cat/indices"):
        return []
    cost = f"{human_money(monthly)}/month"
    if isinstance(store, Domain):
        return [("warn", f"The domain is empty and costs about {cost}: its nodes are billed whether or not they hold "
                         "an index. If nobody needs it, delete it in the console (Actions, Delete).")]
    others = [name for name in (group.names if group else []) if name != store.name]
    if others:
        return [("info", f"The collection is empty: it adds nothing to the bill while it shares its OCUs with "
                         f"{', '.join(others)}, so deleting it alone saves nothing.")]
    ocus = group.ocus if group else 2.0
    return [("warn", f"The collection is empty and costs about {cost}: Serverless bills a minimum of "
                     f"{ocus:g} OCU{'' if ocus == 1 else 's'} for it even with no traffic. If nobody needs it, "
                     "delete it: aws opensearchserverless delete-collection --id " + (store.id or "<id>"))]


def _memory_verdict(report: StoreReport, knn_memory: float | None) -> StoreVerdict | None:
    need = sum(index_vector_memory(info, native=True) or 0 for info in report.vector_indexes)
    if not knn_memory or need <= knn_memory:
        return None
    return StoreVerdict(
        "Its vectors need more memory than its nodes have",
        f"The search graphs take about {human_size(need)}, and the data nodes can hold {human_size(knn_memory)}: "
        "searches load the rest from disk, which is slow.", "bad")


def _contents_words(report: StoreReport) -> str:
    documents = sum(info.documents or 0 for info in report.indexes)
    vectors = len(report.vector_indexes)
    if len(report.indexes) == 1:
        return f"1 index {'with' if vectors else 'without'} vectors, {documents:,} documents."
    return f"{len(report.indexes):,} indexes, {vectors or 'none'} with vectors, {documents:,} documents."


def _inside_verdict(report: StoreReport, knn_memory: float | None, warnings: int) -> StoreVerdict:
    """
    The verdict from what its indexes hold: red shards, graphs that don't fit, documents without a vector, other
    warnings, else that it's ready.
    """
    contents = _contents_words(report)
    if report.health and report.health.status == RED:
        return StoreVerdict("Some of its documents can't be searched",
                            f"{report.health.unassigned_shards:,} shards have no node to live on. {contents}", "bad")
    tight = _memory_verdict(report, knn_memory)
    if tight is not None:
        return tight
    missing = {info.name: missing_vectors(info) for info in report.vector_indexes}
    total = sum(missing.values())
    if total:
        where = max(missing, key=lambda name: missing[name])
        return StoreVerdict(f"Vector search can't find {total:,} of its documents",
                            f"They have no vector, most of them in {where}. {contents}", "warn")
    if warnings:
        return StoreVerdict(f"It works, with {_plural(warnings, 'thing')} to fix", contents, "warn")
    if not report.vector_indexes:
        return StoreVerdict("Running, with no vectors to search by meaning", contents, "ok")
    return StoreVerdict("Ready to search", contents, "ok")


def _state_verdict(store: Domain | Collection) -> StoreVerdict | None:
    if isinstance(store, Domain):
        if _open_to_anyone(store) and not store.fine_grained:
            return StoreVerdict("Anyone on the internet can read and change it",
                                "Its access policy allows everyone, it isn't in a VPC and it asks for no sign-in.", "bad")
        return None
    if store.status == "FAILED":
        return StoreVerdict("The collection was never created", store.failure or "AWS gives no reason.", "bad")
    if store.status and store.status != "ACTIVE":
        return StoreVerdict(f"The collection is {store.status.lower().replace('_', ' ')}",
                            "It can't be searched until it's active.", "warn")
    return None


def store_verdict(store: Domain | Collection, report: StoreReport | None, *, warnings: int,
                  knn_memory: float | None = None, monthly: float | None = None) -> StoreVerdict:
    """
    The first sentence of a domain's or collection's page. `report` is None when its indexes couldn't be read, and
    `warnings` counts every warning on the page.
    """
    state = _state_verdict(store)
    if state is not None:
        return state
    if report is None:
        return StoreVerdict("It's running, but its indexes can't be read from here",
                            "Its settings are below; what kept the indexes out is said under them.", "warn")
    if not report.indexes:
        cost = f", and still costs about {human_money(monthly)} a month" if monthly else ""
        return StoreVerdict(f"It's empty{cost}", "No index has been made in it yet.", "warn" if monthly else "")
    return _inside_verdict(report, knn_memory, warnings)


def _domain_checks(domain: Domain) -> list[str]:
    checks = []
    if not _open_to_anyone(domain):
        checks.append("Not open to everyone")
    if domain.encrypted:
        checks.append("Encrypted at rest")
    if domain.https_only:
        checks.append("HTTPS only")
    if domain.instance_count > 1:
        checks.append("More than one data node")
    if domain.engine == "OpenSearch" and version_at_least(domain.version, (2, 17)):
        checks.append("Can compress vectors on disk")
    return checks


def _collection_checks(collection: Collection) -> list[str]:
    checks = ["Active", "Encrypted at rest"] if collection.status == "ACTIVE" else []
    if collection.standby:
        checks.append("A copy in a second zone")
    if collection.network in ("vpc", "aws services"):
        checks.append("Not on the public internet")
    return checks


def _contents_checks(report: StoreReport, knn_memory: float | None) -> list[str]:
    checks = []
    if report.health and report.health.status == GREEN:
        checks.append("Every shard has its copies")
    counted = [info for info in report.vector_indexes if info.with_vector]
    if counted and len(counted) == len(report.vector_indexes) and not any(missing_vectors(info) for info in counted):
        checks.append("Every document has its vector")
    need = sum(index_vector_memory(info, native=True) or 0 for info in report.vector_indexes)
    if need and knn_memory and need <= knn_memory:
        checks.append("Vectors fit in memory")
    return checks


def passing_checks(store: Domain | Collection, report: StoreReport | None,
                   knn_memory: float | None = None) -> list[str]:
    """
    The checks it passed, each a few words, only for what was read.
    """
    checks = _domain_checks(store) if isinstance(store, Domain) else _collection_checks(store)
    return checks + (_contents_checks(report, knn_memory) if report and report.indexes else [])


def index_verdict(info: IndexInfo, *, warnings: int, knn_memory: float | None = None) -> StoreVerdict:
    """
    The first sentence about one index: whether it can be searched by meaning, and what keeps documents out.
    """
    documents = f"{info.documents or 0:,} documents, {human_size(info.size_bytes)}."
    if info.health == RED:
        return StoreVerdict("Some of its documents can't be searched", f"Shards are missing. {documents}", "bad")
    if not info.vectors:
        return StoreVerdict("It can't be searched by meaning", f"It has no vector field. {documents}", "")
    native = index_vector_memory(info, native=True)
    if native and knn_memory and native > knn_memory:
        return StoreVerdict("Its vectors don't fit in memory, so searches are slow",
                            f"They need about {human_size(native)}; the data nodes have {human_size(knn_memory)}.",
                            "bad")
    missing = missing_vectors(info)
    if missing:
        share = missing / (info.top_docs or missing)
        return StoreVerdict(f"Vector search can't find {missing:,} of its documents",
                            f"{share:.1%} of them have no vector. {documents}", "warn")
    if warnings:
        return StoreVerdict(f"It can be searched, with {_plural(warnings, 'thing')} to fix", documents, "warn")
    vectors = vector_count(info, info.vectors[0])
    held = f"{vectors:,} vectors, {describe_vector_field(info.vectors[0])}." if vectors is not None else documents
    return StoreVerdict("Ready to search by meaning", held, "ok")
