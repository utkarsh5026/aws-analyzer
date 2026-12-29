"""
A DynamoDB table's items for its page's Items tab, read-only:

    items_page  a page of items (GET /api/dynamodb/items/<table>): Query when a partition key value is given, its sort
                key narrowed with one condition, else Scan from the start, or (`spread`) a sample of ITEMS_PER_PAGE
                items spread across the table; on the table or an index, filtered by `where`, and carried on from the last page's `next`. A filter is applied after DynamoDB has read (and
                billed) an item, so a filtered page stops after SCAN_LIMIT items read and says so.
    item_page   one item whole (GET /api/dynamodb/item/<table>?key=), read with GetItem by the key its row carries, so
                a row of an index that copies only some attributes still opens to all of them.

A cell is cut to CELL_CHARS, since an item can be 400 KB: the page asks for the item it opens. Maps, lists, sets, bytes
and longer text also come whole (`ItemRow.whole`), for the page to say what they hold and to search inside them, up to
WHOLE_CHARS a page; the ones past that are named in `left_out`. Keys travel as DynamoDB
JSON ({"pk": {"S": "USER#1"}}), binary ones as base64.
"""

from __future__ import annotations

import base64
import functools
import json
import re
from dataclasses import dataclass, field
from typing import Any

from boto3.dynamodb.conditions import Attr, ConditionBase
from boto3.dynamodb.types import Binary

from .._kit.render import _call
from ..dynamodb.analysis import key_condition, request_cost
from ..dynamodb.analyzer import DynamoDBAnalyzer
from ..dynamodb.helpers import (
    TYPE_NAMES, _number, _plain, dynamo_type, format_value, from_dynamo_item, item_size, to_dynamo, to_json,
)
from ..dynamodb.models import ItemPage, TableInfo, items_table
from ..dynamodb.snippets import ReadRequest, Snippet, get_snippets, read_snippets

ITEMS_PER_PAGE = 50
SCAN_LIMIT = 5_000
CELL_CHARS = 160
MOST_FILTERS = 10
WHOLE_CHARS = 2_000_000
SHORTEST_WHOLE = 20
LARGEST_EXACT = 2**53

_NUMBER_RE = re.compile(r"[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?")
_QUOTES = ("'", '"')
_BOOLEANS = {"true": True, "false": False}
_SORT_OPERATORS = ("=", "begins_with", "<", "<=", ">", ">=")
_EITHER = {"=": "eq", "contains": "contains"}
_ORDER = {"<": "lt", "<=": "lte", ">": "gt", ">=": "gte"}


@dataclass(frozen=True)
class ItemsAsked:
    """
    What the Items tab asks for, as its address holds it: `partition` '' reads from the start, `op` and `sort` narrow
    the sort key, `where` is JSON ([["status", "=", "failed"], ...]), `start` the last page's `next`, and `spread` reads a
    few items from each part of the table instead of from its start.
    """

    table: str
    index: str = ""
    partition: str = ""
    op: str = "="
    sort: str = ""
    descending: bool = False
    where: str = ""
    start: str = ""
    spread: bool = False


@dataclass
class ItemCell:
    """
    One attribute of a row: its type ('S', 'N', 'M' ...) and its value as text, cut to CELL_CHARS.
    """

    type: str
    text: str


@dataclass
class ItemRow:
    """
    One item: its key as DynamoDB JSON (what opens it), its size, its cells by attribute, the values that may hold more
    than a cell shows as JSON (`whole`), and the attributes too big to send with the rest of the page (`left_out`).
    """

    key: str
    size: int
    cells: dict[str, ItemCell]
    whole: dict[str, Any] = field(default_factory=dict)
    left_out: list[str] = field(default_factory=list)


@dataclass
class ItemsPage:
    """
    A page of items: the key attributes, which come first in `columns`, what the read did ('scan', 'query', 'sample' or
    'sql'), read and cost, `next` to carry on with ('' at the end), the same read as a call for a notebook cell, and as
    code to copy (`snippets`, none for a sample, which no single request makes).
    """

    operation: str
    keys: list[str]
    columns: list[str]
    rows: list[ItemRow]
    scanned: int
    read_units: float
    cost: float | None
    next: str
    call: str
    snippets: list[Snippet] = field(default_factory=list)


@dataclass
class SpecialValue:
    """
    A set, bytes or a set of bytes inside an attribute, by the path to it ([] is the attribute itself): JSON shows a
    sorted list or base64 text there, and the code that reaches it has to say so.
    """

    path: list[str]
    kind: str


@dataclass
class ItemField:
    """
    One attribute of an open item: its type in words, its part in the table's key ('partition key', 'sort key' or
    ''), its value as JSON, and the values in it that JSON has no type for (`special`).
    """

    name: str
    type: str
    role: str
    value: Any
    special: list[SpecialValue] = field(default_factory=list)


@dataclass
class ItemPath:
    """
    The other items that share a key value with an open item: on the table or an index, by which attribute and value.
    """

    index: str
    attribute: str
    value: str


@dataclass
class OneItem:
    """
    An item whole: its attributes with the key's first, its size, what reading it took, the item collections it's in,
    its JSON, the call that shows it in a notebook cell, and reading it as code to copy.
    """

    size: int
    fields: list[ItemField]
    paths: list[ItemPath]
    json: str
    call: str
    snippets: list[Snippet] = field(default_factory=list)


def key_text(key: dict[str, dict[str, Any]]) -> str:
    """
    A key as DynamoDB gives it ({'pk': {'S': 'USER#1'}}) -> JSON text, binary values as base64.
    """

    def plain(value: Any) -> Any:
        return base64.b64encode(bytes(value)).decode() if isinstance(value, (bytes, bytearray)) else value

    return json.dumps({name: {kind: plain(value) for kind, value in typed.items()} for name, typed in key.items()},
                      separators=(",", ":"))


def read_key(text: str) -> dict[str, dict[str, Any]]:
    """
    key_text() back: the key DynamoDB takes. Raises ValueError for text that isn't one.
    """
    try:
        key = json.loads(text)
        return {name: {kind: base64.b64decode(value) if kind == "B" else str(value) for kind, value in typed.items()}
                for name, typed in key.items()}
    except (ValueError, AttributeError, TypeError) as exc:
        raise ValueError("That isn't a key this page made: open the item from the list again.") from exc


def typed_values(text: str) -> list[Any]:
    """
    What a filter's text could mean: '42' -> [42, '42'], 'true' -> [True, 'true'], "'42'" -> ['42'], 'paid' ->
    ['paid']. DynamoDB compares one type at a time, and the reader shouldn't have to know which one an attribute holds.
    """
    if len(text) > 1 and text[0] in _QUOTES and text[-1] == text[0]:
        return [text[1:-1]]
    if text.lower() in _BOOLEANS:
        return [_BOOLEANS[text.lower()], text]
    return [_number(text), text] if _NUMBER_RE.fullmatch(text) else [text]


def _type_code(text: str) -> str:
    """
    A type as DynamoDB names it, from its code or in words: 'string' -> 'S', 'n' -> 'N'.
    """
    codes = {name: code for code, name in TYPE_NAMES.items()}
    code = codes.get(text.strip().lower(), text.strip().upper())
    if code not in TYPE_NAMES:
        raise ValueError(f"There's no type {text!r}: use one of {', '.join(codes)}.")
    return code


def _one_condition(name: str, op: str, text: str) -> ConditionBase:
    attribute = Attr(name)
    if op == "exists":
        return attribute.exists()
    if op == "not_exists":
        return attribute.not_exists()
    if op == "begins_with":
        return attribute.begins_with(text)
    if op == "type":
        return attribute.attribute_type(_type_code(text))
    values = typed_values(text)
    if op in _ORDER:
        return getattr(attribute, _ORDER[op])(values[0])
    if op == "!=":
        return functools.reduce(lambda a, b: a & b, [attribute.ne(value) for value in values])
    if op in _EITHER:
        return functools.reduce(lambda a, b: a | b, [getattr(attribute, _EITHER[op])(value) for value in values])
    raise ValueError(f"A filter can't use {op!r}.")


def filter_of(where: str) -> ConditionBase | None:
    """
    The tab's filters ([["total", ">", "300"], ["status", "=", "failed"]] as JSON), which must all match, as a boto3
    condition; None without any.
    """
    if not where:
        return None
    try:
        filters = [(str(name), str(op), str(text)) for name, op, text in json.loads(where)]
    except (ValueError, TypeError) as exc:
        raise ValueError("Those filters can't be read: each is an attribute, a comparison and a value.") from exc
    if len(filters) > MOST_FILTERS:
        raise ValueError(f"At most {MOST_FILTERS} filters at a time.")
    if not filters:
        return None
    return functools.reduce(lambda a, b: a & b, [_one_condition(*each) for each in filters])


def _written_value(op: str, text: str) -> Any:
    if op == "type":
        return _type_code(text)
    return text if op == "begins_with" else typed_values(text)[0]


def _filters_written(where: str) -> dict[str, Any] | None:
    """
    The tab's filters as scan()'s where= takes them, each value in its likeliest type; None when one attribute has two,
    which a dict can't hold.
    """
    filters = json.loads(where) if where else []
    written: dict[str, Any] = {}
    for name, op, text in filters:
        value = _written_value(op, text)
        written[name] = value if op == "=" else (op,) if op in ("exists", "not_exists") else (op, value)
    return written if len(written) == len(filters) else None


def _call_of(asked: ItemsAsked) -> str:
    """
    The same read as a call for a notebook cell, or '' when a call can't say it.
    """
    where = _filters_written(asked.where)
    if where is None:
        return ""
    options: dict[str, Any] = {}
    if asked.sort:
        options["sort"] = asked.sort if asked.op == "=" else (asked.op, asked.sort)
    if where:
        options["where"] = where
    if asked.index:
        options["index"] = asked.index
    if not asked.partition:
        return f"ui.{_call('sample' if asked.spread else 'scan', asked.table, **options)}"
    if asked.descending:
        options["descending"] = True
    return f"ui.{_call('query', asked.table, asked.partition, **options)}"


def request_of(info: TableInfo, region: str, asked: ItemsAsked) -> ReadRequest:
    """
    What the tab asks for as one Query or Scan, to write as code.
    """
    sort = (asked.op, asked.sort) if asked.sort else None
    key = key_condition(info, asked.partition, sort, index=asked.index or None) if asked.partition else None
    return ReadRequest(info.name, region, asked.index, key, filter_of(asked.where), asked.descending)


def _read(core: DynamoDBAnalyzer, asked: ItemsAsked) -> ItemPage:
    options = {"where": filter_of(asked.where), "index": asked.index or None,
               "start_key": read_key(asked.start) if asked.start else None, "scan_limit": SCAN_LIMIT}
    if not asked.partition:
        if asked.sort:
            raise ValueError("A sort key only narrows one partition key: fill in the partition key too.")
        if asked.spread:
            return core.sample(asked.table, ITEMS_PER_PAGE, where=options["where"], index=options["index"],
                               scan_limit=SCAN_LIMIT)
        return core.scan(asked.table, ITEMS_PER_PAGE, **options)
    if asked.op not in _SORT_OPERATORS:
        raise ValueError(f"A sort key can't be compared with {asked.op!r}: use one of {', '.join(_SORT_OPERATORS)}.")
    sort = (asked.op, asked.sort) if asked.sort else None
    return core.query(asked.table, asked.partition, sort, n=ITEMS_PER_PAGE, descending=asked.descending, **options)


def item_row(item: dict[str, Any], key_names: list[str]) -> ItemRow:
    key = {name: to_dynamo(item[name]) for name in key_names if name in item}
    cells = {name: ItemCell(dynamo_type(value), format_value(value, CELL_CHARS)) for name, value in item.items()}
    return ItemRow(key_text(key), item_size(item), cells)


def _may_hold_more(value: Any) -> bool:
    """
    Whether an attribute can hold a payload: nested, bytes, or text longer than a word.
    """
    is_nested = isinstance(value, (dict, list, set, frozenset, bytes, bytearray, Binary))
    return is_nested or (isinstance(value, str) and len(value) > SHORTEST_WHOLE)


def item_rows(items: list[dict[str, Any]], key_names: list[str]) -> list[ItemRow]:
    """
    A page's items as rows, with whole values until they come to WHOLE_CHARS.
    """
    left = WHOLE_CHARS
    rows = []
    for item in items:
        row = item_row(item, key_names)
        for name in filter(lambda each: _may_hold_more(item[each]), item):
            value = _exact(_plain(item[name]))
            size = len(value) if isinstance(value, str) else len(json.dumps(value))
            if size > left:
                row.left_out.append(name)
                continue
            left -= size
            row.whole[name] = value
        rows.append(row)
    return rows


def items_page(core: DynamoDBAnalyzer, asked: ItemsAsked) -> ItemsPage:
    """
    One page of a table's items (see the module's docstring), its rows in the order DynamoDB gives them. A sample reads
    a few more than it keeps, so without a filter it says how many it kept: nothing was left out for not matching.
    """
    info = core.table(asked.table)
    page = _read(core, asked)
    columns, _ = items_table(page.items, page.keys, flatten=False)
    cost = request_cost(page.stats.read_units, 0.0, core.prices) if info.on_demand else None
    scanned = page.stats.scanned if asked.where or not asked.spread else len(page.items)
    snippets = [] if page.operation == "sample" else read_snippets(request_of(info, core.region or "", asked))
    return ItemsPage(page.operation, page.keys, columns, item_rows(page.items, info.keys),
                     scanned, page.stats.read_units, cost, key_text(page.last_key) if page.last_key else "",
                     _call_of(asked), snippets)


def _exact(value: Any) -> Any:
    """
    JSON a browser reads exactly: a whole number past 2^53, which JavaScript would round, goes as text.
    """
    if isinstance(value, dict):
        return {name: _exact(each) for name, each in value.items()}
    if isinstance(value, list):
        return [_exact(each) for each in value]
    is_too_large = isinstance(value, int) and not isinstance(value, bool) and abs(value) > LARGEST_EXACT
    return str(value) if is_too_large else value


def _special_kind(value: Any) -> str:
    if isinstance(value, (bytes, bytearray, Binary)):
        return "binary"
    if not isinstance(value, (set, frozenset)):
        return ""
    return "binary set" if any(_special_kind(each) for each in value) else "set"


def special_values(value: Any, path: tuple[str, ...] = ()) -> list[SpecialValue]:
    """
    The sets and bytes in an attribute's value, and where each is.
    """
    kind = _special_kind(value)
    if kind:
        return [SpecialValue(list(path), kind)]
    inside = value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ()
    return [found for name, each in inside for found in special_values(each, (*path, str(name)))]


def _item_paths(info: TableInfo, item: dict[str, Any]) -> list[ItemPath]:
    """
    The item collections an item is in: its partition on the table, when partitions hold several items, and on each
    index it's in.
    """
    sources = [("", info)] if info.sort_key else []
    sources += [(index.name, index) for index in info.indexes if all(key in item for key in index.keys)]
    return [ItemPath(name, source.partition_key, str(item[source.partition_key])) for name, source in sources
            if dynamo_type(item[source.partition_key]) in ("S", "N")]


def item_page(core: DynamoDBAnalyzer, table: str, key: str) -> OneItem:
    """
    One item whole, by the key its row carries. LookupError when it's gone (deleted or expired since it was listed).
    """
    info = core.table(table)
    primary = from_dynamo_item(read_key(key))
    item = core.get(table, primary)
    if item is None:
        raise LookupError("That item isn't there any more: it was deleted or it expired since the list was read.")
    roles = dict(zip(info.keys, ("partition key", "sort key")))
    names = [name for name in info.keys if name in item] + [name for name in item if name not in roles]
    fields = [ItemField(name, TYPE_NAMES.get(dynamo_type(item[name]), dynamo_type(item[name])), roles.get(name, ""),
                        _exact(_plain(item[name])), special_values(item[name])) for name in names]
    call = f"ui.{_call('get', table, *[primary[name] for name in info.keys if name in primary])}"
    ordered = {name: item[name] for name in names}
    return OneItem(item_size(item), fields, _item_paths(info, item), to_json(ordered, indent=2), call,
                   get_snippets(info.name, {name: item[name] for name in info.keys}, core.region or ""))
