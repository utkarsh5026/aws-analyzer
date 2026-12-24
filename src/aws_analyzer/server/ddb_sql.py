"""
A PartiQL SELECT for a DynamoDB table's page (GET /api/dynamodb/partiql), a page of its items at a time, as its
PartiQL tab shows them. Only a SELECT is sent: PartiQL can also insert, update and delete, and nothing here writes.

DynamoDB filters after it reads, so a SELECT that matches little could read a whole table: each page sends at most
MOST_REQUESTS requests of READ_PER_REQUEST items, stops once ITEMS_PER_PAGE came back, and `next` carries on.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .._kit.render import _call
from ..dynamodb.analysis import request_cost
from ..dynamodb.analyzer import DynamoDBAnalyzer
from ..dynamodb.models import ItemPage, items_table
from .ddb_items import ITEMS_PER_PAGE, ItemsPage, item_row, typed_values

READ_PER_REQUEST = 200
MOST_REQUESTS = 10
_SELECT_RE = re.compile(r"\s*SELECT\b", re.IGNORECASE)


def values_of(text: str) -> list[Any]:
    """
    The boxes for a statement's ? placeholders (a JSON list of texts) as the values DynamoDB compares with: '42' is a
    number and "'42'" a text.
    """
    if not text:
        return []
    try:
        boxes = json.loads(text)
    except ValueError as exc:
        raise ValueError("The values can't be read: they're a JSON list, one text per ?.") from exc
    if not isinstance(boxes, list):
        raise ValueError("The values can't be read: they're a JSON list, one text per ?.")
    return [typed_values(str(box))[0] for box in boxes]


def _read(core: DynamoDBAnalyzer, statement: str, values: list[Any], start: str) -> ItemPage:
    """
    One request after another until a page of items came back, there's nothing left, or MOST_REQUESTS were sent.
    """
    page = core.sql(statement, *values, n=ITEMS_PER_PAGE, next_token=start or None, read_limit=READ_PER_REQUEST)
    for _ in range(MOST_REQUESTS - 1):
        if not page.last_key or len(page.items) >= ITEMS_PER_PAGE:
            break
        more = core.sql(statement, *values, n=ITEMS_PER_PAGE, next_token=page.last_key, read_limit=READ_PER_REQUEST)
        page.items += more.items
        page.stats.add(more.stats)
        page.last_key = more.last_key
    return page


def sql_page(core: DynamoDBAnalyzer, table: str, statement: str, values: str = "", start: str = "") -> ItemsPage:
    """
    One page of what a SELECT finds. A row opens (carries its key) when the statement reads `table` and selected its
    whole key. Raises ValueError for a statement that isn't a SELECT, before anything is sent.
    """
    if not _SELECT_RE.match(statement):
        raise ValueError("Only a SELECT runs here: this page reads your table and never changes it.")
    asked = values_of(values)
    info = core.table(table)
    page = _read(core, statement.strip(), asked, start)
    rows = [item_row(item, info.keys) for item in page.items]
    for row, item in zip(rows, page.items):
        can_open = page.table == table and all(key in item for key in info.keys)
        row.key = row.key if can_open else ""
    columns, _ = items_table(page.items, page.keys, flatten=False)
    units = page.stats.read_units
    cost = request_cost(units, 0.0, core.prices) if info.on_demand else None
    return ItemsPage("sql", page.keys, columns, rows, len(rows), units, cost, page.last_key or "",
                     f"ui.{_call('sql', statement.strip(), *asked)}")
