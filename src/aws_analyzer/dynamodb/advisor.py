"""
Which way to ask a table for what a program needs, pure: from what it knows about the items ("customer_id is C42"), the
order it wants them in and the table's keys.

    ways_to_ask   the ways that go by a key, on the table and on each index, and why the others can't
    scan_units    what reading the whole table instead takes
    design_index  the index that would answer it when nothing does, from a sample of items: its keys, what it would
                  cost, and the command that creates it
    advice_verdict  the answer in a sentence

The rules are DynamoDB's: a Query needs one exact value for a partition key and can narrow the sort key with one
condition. Every other condition is a filter, checked after the items were read and billed.
"""

from __future__ import annotations

import json
import re
import shlex
from collections import Counter
from dataclasses import dataclass, field, replace
from typing import Any, Iterable

from .._kit.fmt import HOURS_PER_MONTH, _plural

from .analysis import capacity_cost, request_cost
from .helpers import GB, KB, dynamo_type, item_size, write_units
from .models import IndexInfo, TableInfo, TableMetrics
from .overview import TableVerdict

GET = "get"
QUERY = "query"
EQUALS = "="
SORT_OPERATORS = {"=", "begins_with", "<", "<=", ">", ">="}
NEEDS_NO_VALUE = {"exists", "not_exists"}
OPERATORS = SORT_OPERATORS | NEEDS_NO_VALUE | {"!=", "contains", "type"}
MOST_KNOWN = 10
MOST_INDEXES = 20
FEW_VALUES = 10
ENOUGH_SAMPLED = 20
SMALL_SCAN_UNITS = 128
FEW_ITEMS_READ = 200

_KEY_TYPES = {"S", "N", "B"}
_UNIT_BYTES = 4 * KB
_READY = "ACTIVE"
_OP_WORDS = {
    "=": "is", "!=": "isn't", "begins_with": "starts with", "contains": "contains", "exists": "is there",
    "not_exists": "is missing", "type": "is of type",
}


@dataclass(frozen=True)
class Known:
    """
    One thing known about the items wanted: 'status' '=' 'paid'.
    """

    attribute: str
    op: str
    value: str = ""

    def words(self) -> str:
        """
        'status is paid', 'created >= 2026-01-01'.
        """
        return " ".join(part for part in (self.attribute, _OP_WORDS.get(self.op, self.op), self.value) if part)


@dataclass(frozen=True)
class Need:
    """
    What a program asks a table for: what it knows about the items, the attribute it wants them in the order of (''
    for any order), and how many of them (0 for all).
    """

    known: tuple[Known, ...]
    order_by: str = ""
    descending: bool = False
    count: int = 0


@dataclass
class Way:
    """
    One way that goes by a key: a GetItem ('get') or a Query on the table (`index` '') or an index. `keys` are what
    DynamoDB finds the items by, `filters` what it checks after reading them, and `in_code` what it can't check, so the
    program has to. `is_ordered`: they come back in the order asked for. `notes` say what else to know.
    """

    kind: str
    index: str
    keys: list[Known]
    filters: list[Known] = field(default_factory=list)
    in_code: list[Known] = field(default_factory=list)
    is_ordered: bool = True
    notes: list[str] = field(default_factory=list)


@dataclass
class NoWay:
    """
    A key that can't answer it, on the table (`index` '') or an index, and why.
    """

    index: str
    why: str


@dataclass
class IndexIdea:
    """
    An index that would answer it: its keys with their types, about how many items it would hold, what it would cost
    (`writes_monthly` None when CloudWatch wasn't read), and the command that creates it.
    """

    name: str
    partition_key: str
    partition_type: str
    sort_key: str
    sort_type: str
    items: int
    size_bytes: int
    storage_monthly: float
    writes_monthly: float | None
    build_cost: float
    command: str
    notes: list[str]


def check_need(need: Need) -> None:
    """
    Raises ValueError, in words, for a need that can't be read.
    """
    if not need.known:
        raise ValueError("Say one thing you know about the items first: an attribute and its value.")
    if len(need.known) > MOST_KNOWN:
        raise ValueError(f"At most {MOST_KNOWN} conditions at a time.")
    repeated = [name for name, count in Counter(each.attribute for each in need.known).items() if count > 1]
    if repeated:
        raise ValueError(f"One condition per attribute: {repeated[0]} has two.")
    for each in need.known:
        if each.op not in OPERATORS:
            raise ValueError(f"{each.attribute} can't be compared with {each.op!r}.")
        if not each.value and each.op not in NEEDS_NO_VALUE:
            raise ValueError(f"Give an example value for {each.attribute}: it's also what the cost is measured with.")


def _copied(info: TableInfo, index: IndexInfo) -> set[str] | None:
    """
    The attributes an index copies, or None when it copies them all.
    """
    return None if index.projection == "ALL" else {*index.keys, *info.keys, *index.projected}


def _top_level(path: str) -> str:
    return re.split(r"[.\[]", path, maxsplit=1)[0]


def _why_not(info: TableInfo, source: TableInfo | IndexInfo, known: dict[str, Known]) -> str:
    """
    Why a key can't answer it, '' when it can.
    """
    partition = known.get(source.partition_key)
    if partition is None:
        return f"it needs an exact {source.partition_key}, which you don't have"
    if partition.op != EQUALS:
        return f"it needs one exact {source.partition_key}, not a range or a part of it"
    missing = next((name for name in source.keys if name in known and known[name].op == "not_exists"), "")
    if missing:
        return f"every item in it has a {missing}"
    if not isinstance(source, IndexInfo):
        return ""
    if source.backfilling or (source.status and source.status != _READY):
        return "it isn't ready yet"
    copied = _copied(info, source)
    unseen = next((name for name in known if copied is not None and _top_level(name) not in copied), "")
    return f"it doesn't copy {unseen}, so it can't check it" if unseen else ""


def _index_notes(info: TableInfo, index: IndexInfo, known: dict[str, Known]) -> list[str]:
    notes = []
    unasked = [name for name in index.keys if name not in known and name not in info.keys]
    if unasked:
        notes.append(f"An item without a {unasked[0]} isn't in this index, so it won't come back.")
    if _copied(info, index) is not None:
        notes.append("The index copies only some attributes: read an item by its key for the rest.")
    if index.kind == "global":
        notes.append("An index is a moment behind the table, so something written just now may be missing.")
    return notes


def _way(info: TableInfo, source: TableInfo | IndexInfo, need: Need) -> Way:
    known = {each.attribute: each for each in need.known}
    index = source if isinstance(source, IndexInfo) else None
    sort = known.get(source.sort_key or "")
    keys = [known[source.partition_key]]
    in_code = []
    if sort is not None:
        (keys if sort.op in SORT_OPERATORS else in_code).append(sort)

    filters = [each for each in need.known if each not in keys and each not in in_code]
    has_whole_key = index is None and len(keys) == len(info.keys) and all(each.op == EQUALS for each in keys)
    is_ordered = not need.order_by or has_whole_key or need.order_by == source.sort_key
    kind = GET if has_whole_key and not filters else QUERY
    notes = _index_notes(info, index, known) if index else []
    if in_code:
        notes.insert(0, f"DynamoDB can't check whether {in_code[0].words()} here, since it's the sort key: check it in "
                        "your code.")
    if not is_ordered:
        notes.insert(0, f"They don't come back in {need.order_by} order: read them all, then sort in your code.")
    return Way(kind, index.name if index else "", keys, filters, in_code, is_ordered, notes)


def ways_to_ask(info: TableInfo, need: Need) -> tuple[list[Way], list[NoWay]]:
    """
    The ways that go by a key, the likeliest to read the least first (by how many conditions the key takes), and why
    each other key can't. With no way, only a Scan answers it.
    """
    check_need(need)
    known = {each.attribute: each for each in need.known}
    ways, refused = [], []
    for source in (info, *info.indexes):
        why = _why_not(info, source, known)
        if why:
            refused.append(NoWay(source.name if isinstance(source, IndexInfo) else "", why))
        else:
            ways.append(_way(info, source, need))
    ways.sort(key=lambda way: (way.kind != GET, -len(way.keys), not way.is_ordered, len(way.notes)))
    return ways, refused


def scan_units(info: TableInfo) -> float | None:
    """
    The read units a Scan of the whole table takes, half a unit per 4 KB, from DynamoDB's own estimate of its size;
    None when it gives none, or says 0, which is also what a table made in the last few hours says.
    """
    return info.size_bytes / _UNIT_BYTES / 2 if info.size_bytes else None


def with_sampled_size(info: TableInfo, items: list[dict[str, Any]]) -> TableInfo:
    """
    The table with its size worked out from a sample when DynamoDB hasn't estimated it yet but has counted its items.
    """
    if info.size_bytes or not info.item_count or not items:
        return info
    average = sum(item_size(item) for item in items) / len(items)
    return replace(info, size_bytes=round(average * info.item_count))


@dataclass
class _Seen:
    """
    An attribute across the sample: the one type a key could have ('' when it has several, or none a key takes), how
    many items have it and how many values it takes.
    """

    type: str
    items: int
    values: int


def _seen(info: TableInfo, items: list[dict[str, Any]], name: str) -> _Seen:
    values = [item[name] for item in items if name in item]
    types = {dynamo_type(value) for value in values}
    declared = info.attribute_types.get(name, "")
    kind = declared or (types.pop() if len(types) == 1 else "")
    distinct = {bytes(value) if isinstance(value, bytearray) else value for value in values} if kind in _KEY_TYPES else set()
    return _Seen(kind if kind in _KEY_TYPES else "", len(values), len(distinct))


def _sort_choice(need: Need, partition: str) -> list[str]:
    """
    What the index could sort by, the most useful first: the order asked for, then a range, then another exact value.
    """
    others = [each for each in need.known if each.attribute != partition]
    ranges = [each.attribute for each in others if each.op in SORT_OPERATORS and each.op != EQUALS]
    exact = [each.attribute for each in others if each.op == EQUALS]
    wanted = [need.order_by] if need.order_by and need.order_by != partition else []
    missing = {each.attribute for each in others if each.op == "not_exists"}
    return [name for name in (*wanted, *ranges, *exact) if name not in missing]


def _index_keys(info: TableInfo, need: Need, items: list[dict[str, Any]]) -> tuple[str, str]:
    """
    The partition and sort key ('' for none) of the index that would answer it; ('', '') when none can. It never sorts
    by an attribute that no sampled item with the partition key has: such an index would hold nothing.
    """
    exact = [each.attribute for each in need.known if each.op == EQUALS]
    usable = [name for name in exact if _seen(info, items, name).type]
    if not usable:
        return "", ""
    partition = max(usable, key=lambda name: _seen(info, items, name).values)
    held = [item for item in items if partition in item]
    choices = [(name, _seen(info, held, name)) for name in _sort_choice(need, partition)]
    sorts = [name for name, seen in choices if seen.type and (seen.items or not held)]
    return partition, sorts[0] if sorts else ""


def _index_name(info: TableInfo, keys: list[str]) -> str:
    name = "by-" + "-".join(re.sub(r"[^A-Za-z0-9_.-]", "-", key) for key in keys)
    taken = {index.name for index in info.indexes}
    return f"{name}-2" if name in taken else name


def _create_command(info: TableInfo, name: str, keys: list[tuple[str, str]]) -> str:
    """
    The command that creates the index; on a provisioned table it starts with the table's own capacity.
    """
    schema = [{"AttributeName": key, "KeyType": role} for (key, _), role in zip(keys, ("HASH", "RANGE"))]
    created: dict[str, Any] = {"IndexName": name, "KeySchema": schema, "Projection": {"ProjectionType": "ALL"}}
    if not info.on_demand:
        created["ProvisionedThroughput"] = {"ReadCapacityUnits": info.read_capacity or 1,
                                            "WriteCapacityUnits": info.write_capacity or 1}
    definitions = " ".join(shlex.quote(f"AttributeName={key},AttributeType={kind}") for key, kind in keys)
    return (f"aws dynamodb update-table --table-name {info.name} --attribute-definitions {definitions} "
            f"--global-secondary-index-updates {shlex.quote(json.dumps([{'Create': created}]))}")


def _writes_cost(info: TableInfo, metrics: TableMetrics | None, share: float, prices: dict[str, float]) -> float | None:
    """
    What keeping the index up to date costs a month: its own capacity on a provisioned table, else a write for each
    write to the table that has its keys; None when CloudWatch wasn't read.
    """
    if not info.on_demand:
        return capacity_cost(info.read_capacity or 1, info.write_capacity or 1, prices)
    if metrics is None:
        return None
    return request_cost(0.0, (metrics.write_units or 0.0) * share, prices) * HOURS_PER_MONTH / metrics.hours_covered


def _idea_notes(info: TableInfo, partition: str, seen: _Seen, sort: str) -> list[str]:
    notes = []
    if seen.items >= ENOUGH_SAMPLED and seen.values <= FEW_VALUES:
        notes.append(f"{partition} took only {_plural(seen.values, 'value')} in the {seen.items:,} sampled items that have it, so many items "
                     "share one: past about 1,000 writes a second to one value, DynamoDB throttles it.")
    if sort:
        notes.append(f"Only items with both {partition} and {sort} are in it.")
    if len(info.indexes) >= MOST_INDEXES:
        notes.append(f"The table already has {len(info.indexes)} indexes, and {MOST_INDEXES} global ones is the usual "
                     "limit.")
    return notes


def design_index(info: TableInfo, need: Need, items: Iterable[dict[str, Any]], prices: dict[str, float],
                 metrics: TableMetrics | None = None) -> tuple[IndexIdea | None, str]:
    """
    The global index that would answer `need`, worked out from a sample of the table's items (their types, how many
    have its keys), or None and why no index can. ('' when the table or an index has those keys already.)
    """
    items = list(items)
    if not any(each.op == EQUALS for each in need.known):
        return None, ("An index needs one attribute you know exactly, and you only know a range or a part of one. "
                      "Storing something exact beside it, such as the month of a date, gives an index one to go by.")
    partition, sort = _index_keys(info, need, items)
    if not partition:
        names = ", ".join(each.attribute for each in need.known if each.op == EQUALS)
        return None, (f"An index can't be made on {names}: in the {_plural(len(items), 'item')} sampled it's missing, "
                      "nested, or not always a text or always a number.")
    if any(source.keys == [name for name in (partition, sort) if name] for source in (info, *info.indexes)):
        return None, ""

    keys = [(name, _seen(info, items, name)) for name in (partition, sort) if name]
    holding = sum(all(name in item for name, _ in keys) for item in items)
    share = holding / len(items) if items else 1.0
    held = round((info.item_count or 0) * share)
    size = round((info.size_bytes or 0) * share)
    item_write = write_units(round(info.avg_item_size)) if info.avg_item_size else 0
    storage = prices["storage_ia" if info.table_class == "STANDARD_INFREQUENT_ACCESS" else "storage"]
    name = _index_name(info, [key for key, _ in keys])
    return IndexIdea(
        name=name, partition_key=partition, partition_type=keys[0][1].type, sort_key=sort,
        sort_type=keys[1][1].type if sort else "", items=held, size_bytes=size, storage_monthly=size / GB * storage,
        writes_monthly=_writes_cost(info, metrics, share, prices),
        build_cost=request_cost(0.0, held * item_write, prices) if info.on_demand else 0.0,
        command=_create_command(info, name, [(key, seen.type) for key, seen in keys]),
        notes=_idea_notes(info, partition, keys[0][1], sort),
    ), ""


def with_index(info: TableInfo, idea: IndexIdea) -> TableInfo:
    """
    The table as it would be with the index, so its query is worked out like any other's.
    """
    index = IndexInfo(idea.name, "global", idea.partition_key, idea.sort_key or None)
    types = {idea.partition_key: idea.partition_type, idea.sort_key: idea.sort_type}
    return replace(info, indexes=[*info.indexes, index], attribute_types={**info.attribute_types, **types})


def _idea_keys(idea: IndexIdea) -> str:
    return " and ".join(name for name in (idea.partition_key, idea.sort_key) if name)


def advice_verdict(info: TableInfo, best: Way | None, idea: IndexIdea | None) -> TableVerdict:
    """
    The answer in a sentence: the way to ask, or that only reading the whole table does it, and what to do then.
    """
    if best is not None:
        where = f"the index {best.index}" if best.index else "the table"
        if best.kind == GET:
            return TableVerdict("Get it by its key", "You know the whole key, so DynamoDB reads that one item.", "ok")
        asked = " and ".join(each.words() for each in best.keys)
        if not best.filters:
            sorting = "" if best.is_ordered else " They come back in another order, so sort them in your code."
            return TableVerdict(f"Query {where}", f"It reads only the items where {asked}.{sorting}", "ok")
        checked = " and ".join(each.words() for each in best.filters)
        better = f" An index on {_idea_keys(idea)} would read fewer." if idea else ""
        return TableVerdict(f"Query {where}, then filter", f"It reads every item where {asked}, and keeps the ones "
                            f"where {checked}. You pay for all it reads.{better}",
                            "warn" if idea else "ok")
    units = scan_units(info)
    if units is not None and units <= SMALL_SCAN_UNITS:
        return TableVerdict("No key fits, but the table is small enough to read whole",
                            "A Scan is fine at this size. It gets slower and dearer as the table grows.", "")
    fix = f" An index on {_idea_keys(idea)} would fix it." if idea else ""
    return TableVerdict("No key fits, so this reads the whole table",
                        f"DynamoDB finds items only by a key, and checks everything else after reading them.{fix}", "warn")
