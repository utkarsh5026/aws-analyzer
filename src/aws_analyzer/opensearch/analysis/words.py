"""
How reports say a domain, a collection, an index and a document in words: its nodes and storage, its shards, a vector
field's graph settings and compression, a document's text and fields, and how good a status is. Pure: the notebook's
reports, the explorer window and the web page all say them this way.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from ..._kit.fmt import _plural
from ..._kit.text import _clip

from ..helpers import values_at, vector_summary
from ..models import Domain, Endpoint, IndexInfo, VectorField

_COLLECTION_KINDS = {"VECTORSEARCH": "vector search", "SEARCH": "search", "TIMESERIES": "time series"}

_NETWORK = {"public": "public", "vpc": "VPC endpoints", "aws services": "AWS services only"}


def _state_tone(status: str) -> str:
    """
    '' for a healthy status, 'bad' for a failed one, 'warn' for anything in between.
    """
    lowered = (status or "").lower()
    if lowered in ("active", "green", "open", ""):
        return ""
    return "bad" if lowered in ("failed", "red", "update_failed", "isolated") else "warn"


def _target_arg(store: Any) -> str:
    """
    What to pass to a command to name this domain, collection or endpoint.
    """
    return store.url if isinstance(store, Endpoint) else store.name


def _node_label(domain: Domain) -> str:
    """
    '3 × r6g.large.search' (+ masters and UltraWarm).
    """
    parts = [f"{domain.instance_count} × {domain.instance_type or '?'}"]
    if domain.master_type:
        parts.append(f"{domain.master_count} masters")
    if domain.warm_type:
        parts.append(f"{domain.warm_count} UltraWarm")
    return "\n".join(parts)


def _storage_label(domain: Domain) -> str:
    if not domain.volume_type:
        return "instance disks"
    return f"{domain.volume_gb:,} GB {domain.volume_type} × {domain.instance_count}"


def _shards_label(info: IndexInfo) -> str:
    """
    '3 primaries, 1 replica each' / '1 primary, no replicas'.
    """
    if not info.shards:
        return "-"
    primaries = f"{info.shards} primar{'y' if info.shards == 1 else 'ies'}"
    if info.replicas is None:
        return primaries
    return primaries + (f", {_plural(info.replicas, 'replica')} each" if info.replicas else ", no replicas")


def _method_settings(vf: VectorField) -> str:
    """
    'm=16 · ef_construction=512 · ef_search=100', defaults marked.
    """
    if vf.model_id:
        return f"trained model {vf.model_id}"
    if vf.algorithm == "ivf":
        return f"nlist={vf.nlist or 4}" + ("" if vf.nlist else " (default)")
    parts = []
    for name, value, default in (("m", vf.m, 16), ("ef_construction", vf.ef_construction, 100),
                                 ("ef_search", vf.ef_search, 100)):
        parts.append(f"{name}={value}" if value else f"{name}={default} (default)")
    return " · ".join(parts)


def _compression_label(vf: VectorField) -> str:
    factor = vf.compression_factor
    parts = []
    if vf.mode == "on_disk":
        parts.append("on disk")
    if vf.data_type != "float":
        parts.append(f"{vf.data_type} vectors")
    if vf.encoder:
        parts.append(vf.encoder)
    label = ", ".join(parts) or "none (32-bit floats)"
    return label + (f", {factor:g}x smaller" if factor > 1 else "")


def _hit_text(source: dict[str, Any], text_field: str | None, width: int = 300) -> str:
    values = values_at(source, text_field) if text_field else []
    value = values[0] if values else ""
    return _clip(" ".join(str(value).split()), width) if value not in (None, "") else ""


def _flat(doc: dict[str, Any], prefix: str = "") -> dict[str, Any]:
    """
    A document with its objects spread into dotted fields ('metadata.page'); lists stay values.
    """
    flat: dict[str, Any] = {}
    for key, value in doc.items():
        if isinstance(value, dict) and value:
            flat.update(_flat(value, f"{prefix}{key}."))
        else:
            flat[f"{prefix}{key}"] = value
    return flat


def _metadata_columns(docs: list[dict[str, Any]], skip: set[str], limit: int) -> list[str]:
    """
    The fields most documents have (objects spread into dotted fields), besides the text, source and vectors.
    """
    counts: Counter = Counter()
    for doc in docs:
        counts.update(k for k in _flat(doc) if k not in skip and not k.startswith("_"))
    return [name for name, _ in counts.most_common(limit or None)]


def _vectors_summarized(value: Any, paths: list[str], prefix: str = "") -> Any:
    """
    A document's fields with each vector (at one of `paths`, nested documents too) replaced by its summary
    ('[0.0123, -0.0441, …] 1,024 dims · length 1.00'), so a tree of the fields isn't a thousand numbers long.
    """
    if isinstance(value, list):
        return [_vectors_summarized(item, paths, prefix) for item in value]
    if not isinstance(value, dict):
        return value
    summarized: dict[str, Any] = {}
    for key, item in value.items():
        path = f"{prefix}{key}"
        if path in paths and isinstance(item, (list, tuple)):
            summarized[key] = vector_summary(item)
        else:
            summarized[key] = _vectors_summarized(item, paths, f"{path}.")
    return summarized
