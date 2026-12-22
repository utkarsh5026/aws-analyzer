"""
What a table's items look like, pure: the kinds of item that share the table (a single-table design keeps profiles and
orders side by side, told apart by their keys), which attributes each kind has, the values each attribute takes, and
the verdict on whether anything in them will trip up a query. From a sample of items, or any list of plain dicts.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterable

from .._kit.fmt import Stat, _fmt_dt, _plural, human_size

from .analysis import key_pattern, profile_findings, profile_items
from .helpers import KB, TYPE_NAMES, _MISSING, dynamo_type, format_value, get_path, item_size
from .models import AttributeProfile, TableInfo, TableProfile
from .overview import TableVerdict
from .words import _range_label

MOST_KINDS = 5
MOST_ATTRIBUTES = 500
MOST_KEY_SHAPES = 12
MOST_VALUES = 8
FEW_VALUES = 50
VALUE_CHARS = 60
LARGE_ITEM_BYTES = 300 * KB
TYPICAL_ITEM_BYTES = 4 * KB
OTHER_KINDS = "other kinds"
ONE_KIND = "every item"

_COUNTED_TYPES = ("S", "N", "BOOL")
_PLACEHOLDER = re.compile(r"<[^>]*>")
_LETTER = re.compile(r"[A-Za-z]")


@dataclass
class KeyCondition:
    """
    One condition that finds a kind's items: sk begins_with 'ORDER#', or sk = 'PROFILE'.
    """

    attribute: str
    op: str
    value: str


@dataclass
class ItemKind:
    """
    Items whose keys have the same shape: its label ('ORDER#<number>'), how many of the sample are it, their total
    size, and the conditions that find them (none when the key's shape can't be asked for).
    """

    label: str
    items: int = 0
    size: int = 0
    conditions: list[KeyCondition] = field(default_factory=list)


@dataclass
class TypeCount:
    """
    One type an attribute holds, its code ('S') and in words, and in how many items.
    """

    code: str
    name: str
    items: int


@dataclass
class ValueCount:
    """
    One value of an attribute as text, and how many of the sampled items hold it.
    """

    text: str
    items: int


@dataclass
class SchemaAttribute:
    """
    One attribute, or a field of a map (path 'address.city', depth 1): its parts in the table's keys, its types, in
    how many items it is (`by_kind`, in the kinds' order), its values the most common first when they're few, else
    examples, what they span, and in how many items it's an empty text.
    """

    path: str
    name: str
    depth: int
    roles: list[str]
    types: list[TypeCount]
    items: int
    by_kind: list[int]
    distinct: int
    is_distinct_capped: bool
    values: list[ValueCount]
    examples: list[str]
    span: str
    empty: int


@dataclass
class TableShape:
    """
    What `table_shape` works out (see the module's docstring).
    """

    profile: TableProfile
    kinds: list[ItemKind]
    attributes: list[SchemaAttribute]
    attributes_total: int
    verdict: TableVerdict
    findings: list[tuple[str, str]]
    passing: list[str]


def _names_a_kind(pattern: str) -> bool:
    """
    Whether a key's shape holds a word of its own ('ORDER#<number>'), rather than only data ('<id>').
    """
    return bool(_LETTER.search(_PLACEHOLDER.sub("", pattern)))


def _telling_keys(items: list[dict[str, Any]], keys: list[str]) -> list[str]:
    """
    The keys that tell kinds of item apart: more than one shape, at least one with a word in it, and not so many that
    the words are data themselves (country codes, tickers).
    """
    telling = []
    for key in keys:
        shapes = {key_pattern(item[key]) for item in items if key in item}
        is_data = len(shapes) > MOST_KEY_SHAPES or not any(_names_a_kind(shape) for shape in shapes)
        if len(shapes) > 1 and not is_data:
            telling.append(key)
    return telling


def _condition_for(key: str, pattern: str) -> KeyCondition | None:
    literal = pattern.split("<")[0]
    if not _names_a_kind(pattern) or not literal:
        return None
    return KeyCondition(key, "=" if literal == pattern else "begins_with", literal)


def item_kinds(items: Iterable[dict[str, Any]], keys: Iterable[str]) -> tuple[list[ItemKind], list[int]]:
    """
    The kinds of item among these, the most common first, and each item's kind as its place in that list. Items are
    one kind when their keys have the same shape ('USER#1' and 'USER#2'); past MOST_KINDS, the rest are one, "other
    kinds". A table whose keys tell nothing apart has a single kind.
    """
    items = list(items)
    telling = _telling_keys(items, list(keys))
    shapes: list[tuple[str, ...]] = []
    for item in items:
        patterns = [key_pattern(item[key]) if key in item else "" for key in telling]
        shapes.append(tuple(pattern if _names_a_kind(pattern) else "" for pattern in patterns))

    ranked = [shape for shape, _ in Counter(shapes).most_common()]
    named = ranked if len(ranked) <= MOST_KINDS else ranked[: MOST_KINDS - 1]
    kinds = [_shaped_kind(shape, telling) for shape in named]
    if len(named) < len(ranked):
        kinds.append(ItemKind(OTHER_KINDS))

    place = {shape: min(at, len(kinds) - 1) for at, shape in enumerate(ranked)}
    places = [place[shape] for shape in shapes]
    for item, at in zip(items, places):
        kinds[at].items += 1
        kinds[at].size += item_size(item)
    return kinds, places


def _shaped_kind(shape: tuple[str, ...], telling: list[str]) -> ItemKind:
    if not telling:
        return ItemKind(ONE_KIND)
    label = " + ".join(pattern or f"any other {key}" for key, pattern in zip(telling, shape))
    found = [_condition_for(key, pattern) for key, pattern in zip(telling, shape)]
    conditions = [condition for condition in found if condition]
    return ItemKind(label, conditions=conditions if len(conditions) == len(found) else [])


def _roles(info: TableInfo) -> dict[str, list[str]]:
    """
    What each attribute does for the table: {'pk': ['partition key'], 'status': ['by-status key'], ...}.
    """
    roles: dict[str, list[str]] = defaultdict(list)
    roles[info.partition_key].append("partition key")
    if info.sort_key:
        roles[info.sort_key].append("sort key")
    for index in info.indexes:
        for key in index.keys:
            roles[key].append(f"{index.name} key")
    if info.ttl_attribute and info.ttl_status == "ENABLED":
        roles[info.ttl_attribute].append("expiry")
    return dict(roles)


def _value_text(value: Any) -> str:
    return "(empty text)" if value == "" else format_value(value, VALUE_CHARS)


def _expiry_span(attribute: AttributeProfile) -> str:
    """
    When a time-to-live attribute's items expire, as dates instead of epoch seconds.
    """
    try:
        ends = [datetime.fromtimestamp(float(end), timezone.utc) for end in (attribute.low, attribute.high)]
    except (TypeError, ValueError, OverflowError, OSError):
        return _range_label(attribute)
    return " … ".join(_fmt_dt(end) for end in ends)


def _is_worth_counting(attribute: AttributeProfile) -> bool:
    is_repeated = attribute.distinct < attribute.count or attribute.count == 1
    return (attribute.main_type in _COUNTED_TYPES and not attribute.distinct_capped
            and attribute.distinct <= FEW_VALUES and is_repeated)


@dataclass
class _Tally:
    """
    What one pass over the items counts for an attribute: the items of each kind that have it, and its values.
    """

    by_kind: list[int]
    values: Counter


def _tallies(items: list[dict[str, Any]], places: list[int], kinds: int,
             attributes: list[AttributeProfile]) -> dict[str, _Tally]:
    tallies = {attribute.path: _Tally([0] * kinds, Counter()) for attribute in attributes}
    counted = {attribute.path for attribute in attributes if _is_worth_counting(attribute)}
    for item, at in zip(items, places):
        for path, tally in tallies.items():
            value = get_path(item, path, _MISSING)
            if value is _MISSING:
                continue
            tally.by_kind[at] += 1
            code = dynamo_type(value)
            if path in counted and code in _COUNTED_TYPES:
                tally.values[(code, value)] += 1
    return tallies


def _schema_attribute(attribute: AttributeProfile, tally: _Tally, roles: list[str]) -> SchemaAttribute:
    types = [TypeCount(code, TYPE_NAMES.get(code, code), count) for code, count in attribute.types.most_common()]
    values = [ValueCount(_value_text(value), count) for (_, value), count in tally.values.most_common(MOST_VALUES)]
    span = _expiry_span(attribute) if "expiry" in roles else _range_label(attribute)
    return SchemaAttribute(
        path=attribute.path, name=attribute.name, depth=attribute.depth, roles=roles, types=types,
        items=attribute.count, by_kind=tally.by_kind, distinct=attribute.distinct,
        is_distinct_capped=attribute.distinct_capped, values=values,
        examples=[_value_text(example) for example in attribute.examples], span=span, empty=attribute.empty)


def _kinds_of_value(attribute: AttributeProfile) -> list[tuple[str, int]]:
    """
    The types an attribute holds besides null, the most common first.
    """
    return [(code, count) for code, count in attribute.types.most_common() if code != "NULL"]


def _mixed(profile: TableProfile) -> list[AttributeProfile]:
    return [attribute for attribute in profile.attributes.values() if len(_kinds_of_value(attribute)) > 1]


def _shape_facts(profile: TableProfile, kinds: list[ItemKind]) -> str:
    top = sum(1 for attribute in profile.attributes.values() if attribute.depth == 0)
    of_kinds = f" in {len(kinds)} kinds of item" if len(kinds) > 1 else ""
    coverage = "a sample spread across the table" if profile.stats.truncated else "the whole table"
    return f"{_plural(top, 'attribute')}{of_kinds}, from {_plural(profile.items, 'item')}, {coverage}."


def _mixed_headline(mixed: list[AttributeProfile]) -> str:
    if len(mixed) > 1:
        return f"{len(mixed)} attributes hold more than one type, so filters on them miss items"
    (usual, usual_items), *others = _kinds_of_value(mixed[0])
    odd = ", ".join(f"a {TYPE_NAMES.get(code, code)} in {count:,}" for code, count in others)
    return f"'{mixed[0].path}' is a {TYPE_NAMES.get(usual, usual)} in {_plural(usual_items, 'item')} but {odd}"


def schema_verdict(profile: TableProfile, kinds: list[ItemKind]) -> TableVerdict:
    """
    What matters most about how the items look: an attribute with mixed types (a filter silently misses items), then
    items near DynamoDB's size limit, else that nothing in them will trip up a query.
    """
    if not profile.items:
        return TableVerdict("There are no items to look at", "The table is empty.", "")
    facts = _shape_facts(profile, kinds)
    mixed = _mixed(profile)
    if mixed:
        return TableVerdict(_mixed_headline(mixed), f"A filter matches one type and skips the rest. {facts}", "warn")
    if profile.max_size >= LARGE_ITEM_BYTES:
        return TableVerdict(f"The largest item is {human_size(profile.max_size)}, close to the 400 KB limit", facts,
                            "warn")
    return TableVerdict("Every attribute keeps to one type", facts, "ok")


def schema_passing(profile: TableProfile) -> list[str]:
    """
    What was checked about the sampled items and found fine.
    """
    if not profile.items:
        return []
    checks = [
        (not _mixed(profile), "Every attribute keeps to one type"),
        (not any(attribute.empty for attribute in profile.attributes.values()), "No empty texts"),
        (not profile.size_histogram.get("300 - 400 KB", Stat()).count, "No item near the 400 KB limit"),
        (profile.avg_size <= TYPICAL_ITEM_BYTES, "Items are 4 KB or less on average"),
    ]
    return [words for is_fine, words in checks if is_fine]


def table_shape(items: Iterable[dict[str, Any]], info: TableInfo, *, truncated: bool = False) -> TableShape:
    """
    What the items look like (see the module's docstring), from a sample of the table's items; `truncated` says there
    are more in the table than these. At most MOST_ATTRIBUTES attributes come back, `attributes_total` counting all.
    """
    items = list(items)
    profile = profile_items(items, info.name, keys=info.keys)
    profile.stats.truncated = truncated
    kinds, places = item_kinds(items, info.keys)
    shown = list(profile.attributes.values())[:MOST_ATTRIBUTES]
    tallies = _tallies(items, places, len(kinds), shown)
    roles = _roles(info)
    attributes = [_schema_attribute(each, tallies[each.path], roles.get(each.path, [])) for each in shown]
    return TableShape(profile, kinds, attributes, len(profile.attributes), schema_verdict(profile, kinds),
                      profile_findings(profile), schema_passing(profile))
