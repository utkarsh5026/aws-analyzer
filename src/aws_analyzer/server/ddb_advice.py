"""
The best way to ask for some items, for the Pick fields side of a DynamoDB table's Query tab (GET /api/dynamodb/advice/<table>?known=&order=&descending=&count=): what
the program knows about the items it wants, and the order it wants them in, answered by the pure dynamodb/advisor.py with
the ways to ask, measured, and as code (dynamodb/snippets.py).

It reads a little of the table, eventually consistent: each of the likeliest MOST_MEASURED ways (a Scan, when no key
fits) is tried with the example values given, up to about 1 MB each, so what it says a way costs is what it did cost;
and when no way is good enough, a sample of at most SAMPLED items says what an index on them would be like. `spent` is
what that took.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from ..dynamodb.advisor import (
    FEW_ITEMS_READ, GET, IndexIdea, Known, Need, NoWay, Way, advice_verdict, check_need, design_index, scan_units,
    ways_to_ask, with_index, with_sampled_size,
)
from ..dynamodb.analysis import key_value, request_cost
from ..dynamodb.analyzer import DynamoDBAnalyzer
from ..dynamodb.helpers import MB
from ..dynamodb.models import TableInfo, TableMetrics
from ..dynamodb.overview import TableVerdict
from ..dynamodb.snippets import Snippet, get_snippets, read_snippets
from .ddb_items import ItemsAsked, filter_of, request_of

MOST_MEASURED = 3
MOST_READ = 1_000
FEWEST_READ = 25
SAMPLED = 200
MOST_COUNT = 1_000
SCAN = "scan"
_QUOTES = ("'", '"')


@dataclass
class Measured:
    """
    What trying a way took: the items that came back, how many were read for them, the read units, and whether it
    stopped before the end (`is_partial`: the real read takes more).
    """

    items: int
    scanned: int
    read_units: float
    is_partial: bool


@dataclass
class PageWay:
    """
    One way as the page shows it: what DynamoDB finds the items by, checks after reading and leaves to the program, in
    words; what trying it took (None when it wasn't tried); the read as the Items tab asks it; and as code.
    """

    kind: str
    index: str
    keys: list[str]
    filters: list[str]
    in_code: list[str]
    is_ordered: bool
    notes: list[str]
    measured: Measured | None
    asked: ItemsAsked
    snippets: list[Snippet] = field(default_factory=list)


@dataclass
class AdvicePage:
    """
    The answer: its verdict, the ways by a key, the best first (a single 'scan' when there's none), why other keys
    can't, what reading the whole table takes (`scan_cost` None on provisioned capacity), the index that would do better,
    or why none can, with the query it would answer, and the read units the advice itself used.
    """

    verdict: TableVerdict
    ways: list[PageWay]
    refused: list[NoWay]
    scan_units: float | None
    scan_cost: float | None
    index: IndexIdea | None
    no_index: str
    index_snippets: list[Snippet]
    attributes: list[str]
    spent: float


def read_need(known: str, order: str = "", descending: bool = False, count: int = 0) -> Need:
    """
    The address's need: `known` is JSON, [["customer_id", "=", "C42"], ...]. Raises ValueError for one that can't be
    read.
    """
    try:
        given = tuple(Known(str(name).strip(), str(op), str(value)) for name, op, value in json.loads(known or "[]"))
    except (ValueError, TypeError) as exc:
        raise ValueError("What you know can't be read: each is an attribute, a comparison and a value.") from exc
    if not 0 <= count <= MOST_COUNT:
        raise ValueError(f"Ask for up to {MOST_COUNT:,} items, or for all of them.")
    need = Need(given, order.strip(), descending, count)
    check_need(need)
    return need


def _key_text(value: str) -> str:
    """
    A key's value without the quotes that say a filter's 42 is text: a key's type is declared, so it needs none.
    """
    is_quoted = len(value) > 1 and value[0] in _QUOTES and value[-1] == value[0]
    return value[1:-1] if is_quoted else value


def _asked(table: str, need: Need, way: Way | None) -> ItemsAsked:
    """
    A way as the Items tab asks it; None is a Scan with every condition as a filter.
    """
    filters = way.filters if way else need.known
    where = json.dumps([[each.attribute, each.op, each.value] for each in filters]) if filters else ""
    if way is None:
        return ItemsAsked(table, where=where)
    partition, *sort = way.keys
    is_reversed = need.descending and bool(need.order_by) and way.is_ordered
    return ItemsAsked(table, way.index, _key_text(partition.value), sort[0].op if sort else "=",
                      _key_text(sort[0].value) if sort else "", is_reversed, where)


def _stops_early(need: Need, way: Way) -> bool:
    """
    Whether DynamoDB can stop at the first `count` items: they come in order and nothing is left out after the read.
    """
    return bool(need.count) and way.is_ordered and not way.filters and not way.in_code


def _snippets(info: TableInfo, region: str, need: Need, way: Way | None, asked: ItemsAsked) -> list[Snippet]:
    """
    A way as code, on the table as `info` says it is (or would be, with an index it hasn't got yet).
    """
    if way is not None and way.kind == GET:
        key = {each.attribute: key_value(info, each.attribute, _key_text(each.value)) for each in way.keys}
        return get_snippets(info.name, key, region)
    request = request_of(info, region, asked)
    request.limit = need.count if way is not None and _stops_early(need, way) else 0
    return read_snippets(request)


class _Advising:
    """
    One question about one table, and the read units answering it has used so far.
    """

    def __init__(self, core: DynamoDBAnalyzer, table: str, need: Need) -> None:
        self.core = core
        self.need = need
        self.info: TableInfo = core.table(table)
        self.region = core.region or ""
        self.spent = 0.0

    def _most_read(self) -> int:
        """
        How many items to read at most in one go: about 1 MB of them.
        """
        average = self.info.avg_item_size or 1
        return int(min(MOST_READ, max(FEWEST_READ, MB / average)))

    def measure(self, way: Way) -> PageWay:
        """
        The way, tried with the example values.
        """
        asked = _asked(self.info.name, self.need, way)
        count = self.need.count if _stops_early(self.need, way) else None
        sort = (asked.op, asked.sort) if asked.sort else None
        page = self.core.query(self.info.name, asked.partition, sort, n=count, where=filter_of(asked.where),
                               index=asked.index or None, descending=asked.descending, scan_limit=self._most_read())
        self.spent += page.stats.read_units
        has_enough = count is not None and len(page.items) >= count
        measured = Measured(len(page.items), page.stats.scanned, page.stats.read_units,
                            page.last_key is not None and not has_enough)
        return self.shown(way, asked, measured)

    def shown(self, way: Way, asked: ItemsAsked, measured: Measured | None = None) -> PageWay:
        """
        A way in the page's words, with its code.
        """
        return PageWay(way.kind, way.index, [each.words() for each in way.keys], [each.words() for each in way.filters],
                       [each.words() for each in way.in_code], way.is_ordered, way.notes, measured, asked,
                       _snippets(self.info, self.region, self.need, way, asked))

    def scan(self) -> PageWay:
        """
        Reading the whole table, for when no key fits: its start is read, so the page can say what the example finds.
        """
        asked, need = _asked(self.info.name, self.need, None), self.need
        page = self.core.scan(self.info.name, n=None, where=filter_of(asked.where), scan_limit=self._most_read())
        self.spent += page.stats.read_units
        measured = Measured(len(page.items), page.stats.scanned, page.stats.read_units, page.last_key is not None)
        notes = [f"They don't come back in {need.order_by} order: sort them in your code."] if need.order_by else []
        return PageWay(SCAN, "", [], [each.words() for each in need.known], [], not need.order_by, notes, measured,
                       asked, _snippets(self.info, self.region, need, None, asked))

    def sample(self) -> list[dict[str, Any]]:
        """
        A few items from across the table.
        """
        page = self.core.sample(self.info.name, min(SAMPLED, self._most_read()))
        self.spent += page.stats.read_units
        return page.items

    def metrics(self) -> TableMetrics | None:
        """
        The table's last day, for what an index's writes would cost; None when CloudWatch can't be read.
        """
        try:
            return self.core.table_metrics(self.info.name)
        except (ClientError, BotoCoreError):
            return None


def _is_good_enough(way: PageWay) -> bool:
    """
    Whether a way needs no index of its own: nothing it reads is thrown away or left to sort, or it reads few items.
    """
    has_waste = bool(way.filters or way.in_code) or not way.is_ordered
    read = way.measured
    return not has_waste or (read is not None and not read.is_partial and read.scanned <= FEW_ITEMS_READ)


def _by_what_it_took(way: PageWay) -> tuple[bool, float]:
    """
    A sort key for tried ways: the ones that got to the end first, then the cheapest.
    """
    return (way.measured.is_partial, way.measured.read_units) if way.measured else (True, float("inf"))


def _index_snippets(advising: _Advising, idea: IndexIdea) -> list[Snippet]:
    """
    The query the index would answer, once it's there.
    """
    info, need = with_index(advising.info, idea), advising.need
    way = next(way for way in ways_to_ask(info, need)[0] if way.index == idea.name)
    return _snippets(info, advising.region, need, way, _asked(info.name, need, way))


def _attribute_names(info: TableInfo, items: list[dict[str, Any]]) -> list[str]:
    """
    The names the form offers: the keys, then what the sampled items have.
    """
    keys = [name for source in (info, *info.indexes) for name in source.keys]
    return list(dict.fromkeys([*keys, *(name for item in items for name in item)]))


def advice_page(core: DynamoDBAnalyzer, table: str, need: Need) -> AdvicePage:
    """
    The advice (see the module's docstring).
    """
    advising = _Advising(core, table, need)
    info = advising.info
    found, refused = ways_to_ask(info, need)
    tried = sorted((advising.measure(way) for way in found[:MOST_MEASURED]), key=_by_what_it_took)
    others = [advising.shown(way, _asked(info.name, need, way)) for way in found[MOST_MEASURED:]]

    idea, no_index, items = None, "", []
    if not tried or not _is_good_enough(tried[0]):
        items = advising.sample()
        info = with_sampled_size(info, items)
        idea, no_index = design_index(info, need, items, core.prices, advising.metrics())

    best = next((way for way in found if tried and way.index == tried[0].index), None)
    units = scan_units(info)
    has_price = units is not None and info.on_demand
    return AdvicePage(
        verdict=advice_verdict(info, best, idea), ways=[*tried, *others] or [advising.scan()], refused=refused,
        scan_units=units, scan_cost=request_cost(units, 0.0, core.prices) if has_price else None, index=idea,
        no_index=no_index, index_snippets=_index_snippets(advising, idea) if idea else [],
        attributes=_attribute_names(info, items), spent=advising.spent,
    )
