"""
The Search tab of an OpenSearch store's page (GET /api/opensearch/search): the documents whose vectors are nearest to a
question, embedded by a Bedrock model, or nearest to one of the index's own documents, with the verdict, the findings
and the Python that runs the same search. A question costs what embedding it does, which the answer says.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ..opensearch.analysis.documents import search_verdict
from ..opensearch.analysis.filter_text import parse_where
from ..opensearch.analysis.findings import search_findings
from ..opensearch.analysis.overview import StoreVerdict
from ..opensearch.analysis.parsing import similarity_name, source_of
from ..opensearch.analysis.code import ClientSetup, client_setup, query_python
from ..opensearch.analysis.queries import describe_filter
from ..opensearch.analysis.words import _hit_text
from ..opensearch.embeddings import _base_model
from ..opensearch.models import Hit, SearchResult
from ..opensearch.prices import EMBEDDING_MODELS
from .os_documents import DocumentField, other_fields
from .os_pages import found_store
from .page_parts import PageFinding, page_findings

USUAL_HITS = 10
MOST_HITS = 50
_SNIPPET_WIDTH = 700


@dataclass
class SearchAsked:
    """
    What to search with: a question, or `like`, the ID of a document in the index; how many to find, a filter as text,
    the vector field and the embedding model ('' for the usual one).
    """

    store: str
    index: str
    question: str = ""
    like: str = ""
    k: int = USUAL_HITS
    where: str = ""
    field: str = ""
    model: str = ""


@dataclass
class PageHit:
    """
    One document found: its rank and score, the similarity read back from it, `share` how full its bar is (0 to 1),
    and its text, source and a few other fields.
    """

    rank: int
    id: str
    score: float
    similarity: float | None
    share: float
    text: str
    source: str
    fields: list[DocumentField]


@dataclass
class PageEmbedding:
    """
    The model that turned the question into a vector, its tokens and what that cost.
    """

    model: str
    tokens: int | None
    cost: float | None


@dataclass
class SearchPage:
    """
    A search's results; `similarity` names what's read back from a score ('Cosine'), `python` the same search as code.
    """

    index: str
    field: str
    question: str
    like: str
    where: str
    k: int
    similarity: str
    verdict: StoreVerdict
    hits: list[PageHit]
    findings: list[PageFinding]
    embedding: PageEmbedding | None
    took_ms: int | None
    seconds: float
    python: str


def _model_label(model: str) -> str:
    spec = EMBEDDING_MODELS.get(_base_model(model))
    return spec[-1] if spec else model


def _bar_shares(hits: list[Hit]) -> list[float]:
    """
    How full each hit's bar is: its score, or its share of the best one when scores go over 1 (inner products).
    """
    best = max((hit.score for hit in hits), default=0.0)
    full = best if best > 1 else 1.0
    return [max(0.0, min(hit.score / full, 1.0)) for hit in hits]


def _page_hits(result: SearchResult) -> list[PageHit]:
    fields = other_fields([hit.source for hit in result.hits], result.info)
    return [
        PageHit(hit.rank, hit.id, hit.score, hit.similarity, share, _hit_text(hit.source, result.text_field, _SNIPPET_WIDTH),
                source_of(hit.source), others)
        for hit, share, others in zip(result.hits, _bar_shares(result.hits), fields)
    ]


def search_answer(result: SearchResult, setup: ClientSetup) -> SearchPage:
    """
    The tab's answer, from the search made (pure); `setup` is how its code reaches the store.
    """
    info = result.info
    vf = info.vector(result.field)
    embedded = result.embedding
    return SearchPage(
        index=result.index, field=result.field, question=result.text or "", like=result.like or "",
        where=describe_filter(result.where) if result.where else "", k=result.k, similarity=similarity_name(vf),
        verdict=search_verdict(result, vf, info), hits=_page_hits(result),
        findings=page_findings(search_findings(result, vf, result.hit_norms)),
        embedding=PageEmbedding(_model_label(embedded.model), embedded.tokens, embedded.cost) if embedded else None,
        took_ms=result.took_ms, seconds=result.seconds,
        python=query_python(result.query, result.index, setup, dimension=vf.dimension),
    )


def search_page(core: Any, asked: SearchAsked) -> SearchPage:
    """
    The nearest documents. ValueError for a search with nothing to look for, or a filter or field that can't be used.
    """
    question, like = asked.question.strip(), asked.like.strip()
    if bool(question) == bool(like):
        raise ValueError("Type a question, or give the ID of a document to find the ones nearest to it.")
    store = found_store(core, asked.store)
    result = core.search(
        store, asked.index, question or None, like=like or None,
        k=min(max(asked.k, 1), MOST_HITS), where=parse_where(asked.where), field=asked.field or None,
        model=asked.model or None,
    )
    return search_answer(result, client_setup(store, core.region or ""))
