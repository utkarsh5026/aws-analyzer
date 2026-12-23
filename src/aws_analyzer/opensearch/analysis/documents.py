"""
What a sample of an index's documents shows, pure: how each document's vector looks (there, missing, all zeros, a
repeat of another's, or not a vector at all), the verdict on the sample, and the first sentence about a search's results.
"""

from __future__ import annotations

import math
from collections import Counter
from typing import Any

from ..._kit.fmt import _plural
from ..._kit.text import _clip
from ..helpers import values_at
from ..models import Hit, IndexInfo, Sample, SearchResult, VectorField
from .overview import StoreVerdict
from .parsing import similarity_name, source_of
from .words import _hit_text

FINE, MISSING, ZEROS, REPEAT, BROKEN = "fine", "missing", "zeros", "repeat", "broken"
_NAME_WIDTH = 60
_STATE_WORDS = {
    MISSING: ("have no vector", "vector search never returns them"),
    BROKEN: ("hold a vector that isn't numbers", "embed them again"),
    ZEROS: ("hold a vector of zeros", "it matches nothing"),
    REPEAT: ("repeat another's vector", "the same text was indexed twice"),
}


def _numbers(vector: Any) -> tuple[float, ...] | None:
    """
    A vector as numbers; None for one that's empty, or holds something that isn't a finite number.
    """
    if not isinstance(vector, (list, tuple)) or not vector:
        return None
    try:
        numbers = tuple(float(x) for x in vector)
    except (TypeError, ValueError):
        return None
    return numbers if all(math.isfinite(x) for x in numbers) else None


def _vector_state(vectors: list[Any], seen: set[tuple[float, ...]]) -> str:
    if not vectors:
        return MISSING
    numbers = [_numbers(vector) for vector in vectors]
    if any(each is None for each in numbers):
        return BROKEN
    known = [each for each in numbers if each is not None]
    is_repeat = any(each in seen for each in known)
    seen.update(known)
    if any(not any(each) for each in known):
        return ZEROS
    return REPEAT if is_repeat else FINE


def document_states(sample: Sample, field: VectorField | None) -> list[str]:
    """
    How each sampled document's vector in `field` looks, in the sample's order: 'fine', 'missing', 'zeros', 'repeat'
    (of one before it) or 'broken'; '' for every one when the index has no vector field, or when the mapping leaves
    vectors out of what OpenSearch returns, so none can be told.
    """
    check = sample.checks.get(field.path) if field else None
    if field is None or check is None or (sample.docs and not check.vectors and not _returns_vectors(sample)):
        return [""] * len(sample.docs)
    seen: set[tuple[float, ...]] = set()
    return [_vector_state(values_at(doc, field.path), seen) for doc in sample.docs]


def _returns_vectors(sample: Sample) -> bool:
    """
    Whether the mapping leaves nothing out of _source, so a document that comes back without a vector really has none.
    """
    return sample.info is not None and not sample.info.source_excludes


def sample_verdict(sample: Sample, states: list[str]) -> StoreVerdict:
    """
    The first sentence about the sample: what's most often wrong with its vectors, else that they look healthy.
    """
    looked = f"{_plural(len(states), 'document')} looked at"
    total = f" of {sample.total:,}" if sample.total is not None else ""
    how = "picked at random" if sample.random else "the first ones"
    detail = f"{looked}{total}, {how}."
    if not states:
        return StoreVerdict("No document to show", "None matches, or the index is empty.", "")
    counts = Counter(state for state in states if state)
    wrong = [(count, state) for state, count in counts.items() if state != FINE]
    if not counts:
        return StoreVerdict("Its documents, with no vector to check", detail, "")
    if not wrong:
        return StoreVerdict("The vectors look healthy", f"One size, no zeros, no repeats. {detail}", "ok")
    count, state = max(wrong)
    said, why = _STATE_WORDS[state]
    everyone = "All of them" if count == len(states) else f"{count:,} of {len(states):,}"
    return StoreVerdict(f"{everyone} {said}", f"{why.capitalize()}. {detail}", "warn")


def document_name(source: dict[str, Any], doc_id: str) -> str:
    """
    What to call a document in a sentence: the file it came from, else its ID.
    """
    origin = source_of(source).rstrip("/").rsplit("/", 1)[-1]
    return _clip(origin or doc_id, _NAME_WIDTH)


def similarity_words(hit: Hit, field: VectorField) -> str:
    """
    'cosine 0.97', or 'score 0.97' when the similarity can't be told from the score.
    """
    if hit.similarity is None:
        return f"score {hit.score:.2f}"
    name = similarity_name(field)
    return f"{name[:1].lower()}{name[1:]} {hit.similarity:.2f}"


def search_verdict(result: SearchResult, field: VectorField, info: IndexInfo) -> StoreVerdict:
    """
    The first sentence about a search: the document that matches best and how close it is, or that nothing came back.
    """
    if not result.hits:
        narrowed = "The filter may keep everything out." if result.where else "The index may hold no vector yet."
        return StoreVerdict("Nothing came back", narrowed, "warn")
    best, last = result.hits[0], result.hits[-1]
    name = document_name(best.source, best.id)
    asked = "is nearest to it" if result.like is not None else "is the nearest match"
    said = _hit_text(best.source, info.text_field, 140)
    span = f"The last of {len(result.hits)} is at {similarity_words(last, field)}." if len(result.hits) > 1 else ""
    return StoreVerdict(f"{name} {asked}, {similarity_words(best, field)}", f"{said} {span}".strip(), "ok")
