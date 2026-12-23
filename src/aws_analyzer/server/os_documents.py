"""
The Documents tab of an OpenSearch store's page: a sample of an index's documents with how each one's vector looks (GET
/api/opensearch/documents, one search of at most MOST_DOCUMENTS), and one document whole (GET /api/opensearch/document).
A vector never goes to the page as a thousand numbers: it's sent as its size, its length and its first numbers.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Any

from ..opensearch.analysis.documents import document_states, sample_verdict
from ..opensearch.analysis.filter_text import parse_where
from ..opensearch.analysis.findings import vector_findings
from ..opensearch.analysis.overview import StoreVerdict
from ..opensearch.analysis.parsing import source_field, source_of
from ..opensearch.analysis.queries import describe_filter
from ..opensearch.analysis.words import _flat, _hit_text, _metadata_columns, _vectors_summarized
from ..opensearch.helpers import _format_value, values_at, vector_norm
from ..opensearch.models import IndexInfo, Sample, VectorCheck, VectorField
from .os_pages import found_store
from .page_parts import PageFinding, page_findings

USUAL_DOCUMENTS = 50
MOST_DOCUMENTS = 200
_SNIPPET_WIDTH = 400
_FIELD_WIDTH = 80
_MOST_FIELDS = 3
_BEDROCKS_OWN = ("AMAZON_BEDROCK_", "x-amz-bedrock-kb-")


@dataclass
class DocumentField:
    """
    One of a document's other fields, as text.
    """

    name: str
    value: str


@dataclass
class PageDocument:
    """
    One document's line: its text, where it came from, a few of its other fields, and how its vector looks ('fine',
    'missing', 'zeros', 'repeat', 'broken', or '' when that can't be told).
    """

    id: str
    text: str
    source: str
    fields: list[DocumentField]
    state: str


@dataclass
class PageCheck:
    """
    What the vectors looked at are like: how many, their sizes (dimensions, count), their lengths, and what's wrong.
    """

    field: str
    vectors: int
    dimensions: list[tuple[int, int]]
    length_min: float | None
    length_max: float | None
    length_mean: float | None
    missing: int
    zeros: int
    repeats: int
    broken: int


@dataclass
class DocumentsPage:
    """
    A sample of an index's documents: how many it has in all (matching the filter), the ones read, and their check.
    """

    index: str
    field: str
    where: str
    total: int | None
    is_random: bool
    took_ms: int | None
    verdict: StoreVerdict
    documents: list[PageDocument]
    states: dict[str, int]
    check: PageCheck | None
    findings: list[PageFinding]


@dataclass
class DocumentVector:
    """
    One vector a document holds: its field, dimensions, length and first numbers.
    """

    field: str
    dimensions: int
    length: float | None
    starts: list[Any]


@dataclass
class DocumentPage:
    """
    One document whole: its text, where it came from, every field (vectors in a few words) and its vectors.
    """

    index: str
    id: str
    text: str
    source: str
    fields: dict[str, Any]
    vectors: list[DocumentVector]


@dataclass
class DocumentsAsked:
    """
    What the tab asks for: the store, the index, how many documents, a filter as text and the vector field checked.
    """

    store: str
    index: str
    n: int = USUAL_DOCUMENTS
    where: str = ""
    field: str = ""


def other_fields(sources: list[dict[str, Any]], info: IndexInfo | None) -> list[list[DocumentField]]:
    """
    For each document, the few fields most of them have besides the text, the source, the vectors and what a Bedrock
    knowledge base keeps for itself.
    """
    skip = {vf.path for vf in info.vectors} if info else set()
    skip |= {info.text_field} if info and info.text_field else set()
    skip |= {name for name in (source_field(source) for source in sources) if name}
    names = [name for name in _metadata_columns(sources, skip, 0) if not name.startswith(_BEDROCKS_OWN)][:_MOST_FIELDS]
    rows = []
    for source in sources:
        flat = _flat(source)
        rows.append([DocumentField(name, _format_value(flat[name], _FIELD_WIDTH)) for name in names if name in flat])
    return rows


def _page_check(check: VectorCheck | None) -> PageCheck | None:
    if check is None:
        return None
    return PageCheck(check.field, check.vectors, check.dims.most_common(), check.norm_min, check.norm_max,
                     check.norm_mean, check.missing, check.zeros, check.repeats, check.bad)


def _field_of(info: IndexInfo | None, name: str) -> VectorField | None:
    """
    The vector field asked for, the index's first by default; None for an index without one.
    """
    return info.vector(name or None) if info and info.vectors else None


def documents_answer(sample: Sample, asked: DocumentsAsked, where: dict[str, Any] | None) -> DocumentsPage:
    """
    The tab, from the sample read (pure).
    """
    vf = _field_of(sample.info, asked.field)
    states = document_states(sample, vf)
    check = sample.checks.get(vf.path) if vf else None
    text_field = sample.info.text_field if sample.info else None
    documents = [
        PageDocument(str(doc.get("_id")), _hit_text(doc, text_field, _SNIPPET_WIDTH), source_of(doc), fields, state)
        for doc, fields, state in zip(sample.docs, other_fields(sample.docs, sample.info), states)
    ]
    return DocumentsPage(
        index=sample.index, field=vf.path if vf else "", where=describe_filter(where) if where else "",
        total=sample.total, is_random=sample.random, took_ms=sample.took_ms, verdict=sample_verdict(sample, states),
        documents=documents, states=dict(Counter(state for state in states if state)), check=_page_check(check),
        findings=page_findings(vector_findings(check, vf)) if check else [],
    )


def documents_page(core: Any, asked: DocumentsAsked) -> DocumentsPage:
    """
    A sample of an index's documents. ValueError for a filter or field that can't be used.
    """
    where = parse_where(asked.where)
    n = min(max(asked.n, 1), MOST_DOCUMENTS)
    sample = core.sample(found_store(core, asked.store), asked.index, n, check=n, where=where)
    return documents_answer(sample, asked, where)


def _document_vectors(source: dict[str, Any], info: IndexInfo) -> list[DocumentVector]:
    shown = 6
    return [DocumentVector(vf.path, len(vector), vector_norm(vector), list(vector[:shown]))
            for vf in info.vectors for vector in values_at(source, vf.path) if isinstance(vector, list)]


def document_page(core: Any, store: str, index: str, doc_id: str) -> DocumentPage:
    """
    One document whole. LookupError when the index holds none of that ID.
    """
    held_in = found_store(core, store)
    try:
        info, doc = core.document(held_in, index, doc_id)
    except ValueError as exc:
        raise LookupError(f"There's no document {doc_id!r} in {index}.") from exc
    source = {name: value for name, value in doc.items() if name != "_id"}
    text = values_at(source, info.text_field) if info.text_field else []
    return DocumentPage(
        index=info.name, id=str(doc["_id"]), text=str(text[0]) if text and text[0] is not None else "",
        source=source_of(source), fields=_vectors_summarized(source, [vf.path for vf in info.vectors]),
        vectors=_document_vectors(source, info),
    )
