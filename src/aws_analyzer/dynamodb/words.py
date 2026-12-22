"""
A table's settings in plain words: its keys with their types, how it's billed, its class, stream and time to live, and
what an index copies. The reports, the explorer window and the web page all say them this way.
"""

from __future__ import annotations

from .._kit.fmt import _count

from .helpers import TYPE_NAMES
from .models import IndexInfo, TableInfo


def _keys_label(info: TableInfo | IndexInfo, types: dict[str, str]) -> str:
    """
    'pk (string) + sk (number)'.
    """
    return (
        " + ".join(
            f"{k} ({TYPE_NAMES.get(types.get(k, ''), '?')})" for k in info.keys if k
        )
        or "-"
    )


def _capacity_label(read: int | None, write: int | None) -> str:
    return f"{_count(read)} read / {_count(write)} write units"


def _billing_label(info: TableInfo) -> str:
    if info.on_demand:
        return "on-demand"
    return "provisioned: " + _capacity_label(info.read_capacity, info.write_capacity)


_TABLE_CLASSES = {
    "STANDARD": "standard",
    "STANDARD_INFREQUENT_ACCESS": "standard-infrequent access (cheaper storage)",
}

_STREAM_VIEWS = {
    "KEYS_ONLY": "on: keys only",
    "NEW_IMAGE": "on: new item",
    "OLD_IMAGE": "on: old item",
    "NEW_AND_OLD_IMAGES": "on: old and new item",
}

_TTL_STATES = {"DISABLED": "off", "ENABLING": "turning on", "DISABLING": "turning off"}


def _projection_label(idx: IndexInfo) -> str:
    if idx.projection == "INCLUDE":
        return "keys + " + ", ".join(idx.projected)
    return {"ALL": "all attributes", "KEYS_ONLY": "keys only"}.get(
        idx.projection, idx.projection
    )
