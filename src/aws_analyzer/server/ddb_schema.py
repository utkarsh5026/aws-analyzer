"""
What a DynamoDB table's items look like, for its page's Schema tab (GET /api/dynamodb/schema/<table>?n=), read-only:
one sample of about `n` items spread across the table (DynamoDBAnalyzer.sample()), then the pure dynamodb/shapes.py's
kinds of item, attributes, verdict and checks, the items by size and the largest ones, each with the key that opens it
in the Items tab. A sample uses the table's read units, so the page says how many.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .._kit.fmt import _utcnow
from .._kit.render import _call
from ..dynamodb.analysis import request_cost
from ..dynamodb.analyzer import DynamoDBAnalyzer
from ..dynamodb.helpers import format_value, to_dynamo
from ..dynamodb.models import TableProfile
from ..dynamodb.overview import TableVerdict
from ..dynamodb.shapes import ItemKind, SchemaAttribute, table_shape
from .ddb_items import CELL_CHARS, key_text
from .ddb_routes import USUAL_SAMPLE
from .page_parts import PageFinding, page_findings

MOST_SAMPLED = 10_000
LARGEST_SHOWN = 5


@dataclass
class SizeBand:
    """
    How many of the sampled items are in one band of size ('1 - 4 KB').
    """

    label: str
    items: int


@dataclass
class LargeItem:
    """
    One of the largest items: its key as text and as DynamoDB JSON (what opens it), and its size.
    """

    name: str
    key: str
    size: int


@dataclass
class SchemaPage:
    """
    The tab (see the module's docstring): `items_about` is DynamoDB's own estimate of the table's items, `is_whole`
    whether every item was read, and `cost` the read's in dollars (None on provisioned capacity).
    """

    read_at: datetime
    sampled: int
    items_about: int | None
    is_whole: bool
    read_units: float
    cost: float | None
    average_size: float
    largest_size: int
    verdict: TableVerdict
    kinds: list[ItemKind]
    attributes: list[SchemaAttribute]
    attributes_total: int
    sizes: list[SizeBand]
    largest: list[LargeItem]
    findings: list[PageFinding]
    passing: list[str]
    call: str


def _large_items(profile: TableProfile) -> list[LargeItem]:
    def name_of(key: dict[str, Any]) -> str:
        return " / ".join(format_value(value, CELL_CHARS) for value in key.values())

    return [LargeItem(name_of(key), key_text({name: to_dynamo(value) for name, value in key.items()}), size)
            for size, key in profile.largest[:LARGEST_SHOWN]]


def schema_page(core: DynamoDBAnalyzer, table: str, n: int = USUAL_SAMPLE) -> SchemaPage:
    """
    One table's Schema tab, from about `n` of its items. Raises ValueError for a sample that's too small or too big.
    """
    if not 1 <= n <= MOST_SAMPLED:
        raise ValueError(f"A sample is between 1 and {MOST_SAMPLED:,} items here; schema() takes any number.")
    info = core.describe(table)
    sample = core.sample(table, n)
    shape = table_shape(sample.items, info, truncated=sample.stats.truncated)
    profile, units = shape.profile, sample.stats.read_units
    return SchemaPage(
        read_at=_utcnow(), sampled=profile.items, items_about=info.item_count, is_whole=not sample.stats.truncated,
        read_units=units, cost=request_cost(units, 0.0, core.prices) if info.on_demand else None,
        average_size=profile.avg_size, largest_size=profile.max_size, verdict=shape.verdict, kinds=shape.kinds,
        attributes=shape.attributes, attributes_total=shape.attributes_total,
        sizes=[SizeBand(label, stat.count) for label, stat in profile.size_histogram.items()],
        largest=_large_items(profile), findings=page_findings(shape.findings), passing=shape.passing,
        call=f"ui.{_call('schema', table, *([n] if n != USUAL_SAMPLE else []))}")
