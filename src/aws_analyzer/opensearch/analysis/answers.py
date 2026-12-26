"""
Answers to what someone asks next about a domain, a collection or one of its indexes, pure: why documents aren't found,
whether what's wrong is serious, and what an empty one is billed for. A sentence that answers the question, then the
facts it rests on. One with nothing wrong has none.
"""

from __future__ import annotations

from ..._kit.answers import COST, SERIOUS, QuickAnswer
from ..._kit.fmt import human_money, human_size
from ..models import Collection, Domain, Endpoint, IndexInfo, StoreReport
from .findings import _open_to_anyone
from .overview import RED, missing_vectors
from .vectors import index_vector_memory

MISSING = "Why can't it find some documents?"
_SHOWN = 3
Store = Domain | Collection | Endpoint


def missing_answer(indexes: list[IndexInfo]) -> QuickAnswer | None:
    """
    Why vector search never returns some documents, from the indexes holding ones without a vector.
    """
    short = sorted((info for info in indexes if missing_vectors(info)), key=missing_vectors, reverse=True)
    if not short:
        return None
    total = sum(missing_vectors(info) for info in short)
    points = [f"{info.name}: {missing_vectors(info):,} of its {info.top_docs:,} documents." for info in short[:_SHOWN]]
    points.append("The two usual reasons: the embedding failed when they were indexed and nobody noticed, or they were "
                  "indexed before the vector field was there.")
    points.append("The Documents tab lists them. Embed their text and index them again under the same IDs, and search "
                  "finds them.")
    return QuickAnswer(MISSING, f"{total:,} of them have no vector, and that's what a search by meaning compares.",
                       points, "warn")


def _memory_needed(indexes: list[IndexInfo]) -> int:
    return sum(index_vector_memory(info, native=True) or 0 for info in indexes)


def _is_exposed(store: Store) -> bool:
    return isinstance(store, Domain) and _open_to_anyone(store) and not store.fine_grained


def _missing_seriousness(indexes: list[IndexInfo]) -> QuickAnswer | None:
    missing = sum(missing_vectors(info) for info in indexes)
    if not missing:
        return None
    everything = sum(info.top_docs or 0 for info in indexes if info.vectors)
    points = ["A search answers as if they weren't there: no error, and nothing in the results that says so."]
    if everything:
        points.append(f"They're {missing / everything:.1%} of the documents in its vector indexes.")
    points.append("If a chatbot or a recommender reads from it, it answers without them too.")
    return QuickAnswer(SERIOUS, "Quietly, yes: nobody who searches can tell they're missing.", points, "warn")


def serious_answer(store: Store, indexes: list[IndexInfo], *, is_red: bool,
                   knn_memory: float | None = None) -> QuickAnswer | None:
    """
    Whether what the page opens with is serious, worst first: open to anyone, shards gone, vectors that don't fit in
    memory, documents without one. None for anything else.
    """
    if _is_exposed(store):
        return QuickAnswer(SERIOUS, "Yes, close it now: a stranger can read, change and delete everything in it.",
                           ["Nothing asks who they are: no sign-in, no VPC, and a policy that allows everyone.",
                            "Open clusters are found by scanners. Assume what's in it has been read."], "bad")
    if is_red:
        return QuickAnswer(SERIOUS, "Yes: some documents can't be searched, and writing to them fails.",
                           ["A search still answers, from what's left, so its results look right and aren't whole.",
                            "They come back if the node that held them does. If it doesn't, restore the index from a "
                            "snapshot."], "bad")
    need = _memory_needed(indexes)
    if knn_memory and need > knn_memory:
        return QuickAnswer(SERIOUS, "It's slow, not wrong: the answers are the same, they just come late.",
                           [f"Its graphs take {human_size(need)} and the nodes can hold {human_size(knn_memory)}, so each "
                            "search loads part of them from disk.",
                            "It gets worse as you add documents, and past a point indexing is refused too."], "warn")
    return _missing_seriousness(indexes)


def cost_answer(store: Store, report: StoreReport | None, monthly: float | None) -> QuickAnswer | None:
    """
    Why one that holds nothing is billed; `monthly` is None when the bill is shared or unknown.
    """
    if report is None or report.indexes or not monthly or report.errors:
        return None
    if isinstance(store, Domain):
        return QuickAnswer(COST, "You pay for its nodes and their disks by the hour, not for what's in them.",
                           [f"About {human_money(monthly)} a month, empty or full.",
                            "It can't be paused: a domain costs this until it's deleted."], "warn")
    return QuickAnswer(COST, "Serverless keeps a minimum of capacity ready for it, used or not.",
                       [f"About {human_money(monthly)} a month at that minimum, before any search.",
                        "Collections with the same encryption key share it, so another one there costs little more."],
                       "warn")


def store_answers(store: Store, report: StoreReport | None, *, knn_memory: float | None = None,
                  monthly: float | None = None) -> list[QuickAnswer | None]:
    """
    Everything Nim can say about a domain or collection, None where its facts don't answer the question.
    """
    indexes = report.indexes if report else []
    is_red = bool(report and report.health and report.health.status == RED)
    return [missing_answer(indexes), serious_answer(store, indexes, is_red=is_red, knn_memory=knn_memory),
            cost_answer(store, report, monthly)]


def index_answers(store: Store, info: IndexInfo, *, knn_memory: float | None = None) -> list[QuickAnswer | None]:
    """
    The same about one index. Whether its store is open to anyone is the store's page to say.
    """
    if _is_exposed(store):
        return [missing_answer([info]), _missing_seriousness([info])]
    return [missing_answer([info]),
            serious_answer(store, [info], is_red=info.health == RED, knn_memory=knn_memory)]
