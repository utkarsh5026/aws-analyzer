"""
DynamoDB's facts for a trial: every table in the region with its size, its cost and its last day from CloudWatch, then a
closer look at the few that make the best questions (throttled, the most warnings, one nobody uses, the dearest): its
keys and indexes, what its capacity is used for, how it's protected, and what its items look like. Read straight from
DynamoDBAnalyzer, not through the agent's tools, so a tool that summarizes something wrongly shows up as a wrong answer.

A table's items are read only when it's small enough to read whole (SMALL_ITEMS, SMALL_BYTES: one Scan of 128 read units
at most) and none of its reads are being turned away. Of a larger one a sample could miss what another sample finds, so
nothing is said about its items. No item's value reaches the sheet: only attributes' names and types, how many items have
each, and the shapes of the keys ('USER#<number>').
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from aws_analyzer._kit.fmt import _plural, human_money, human_size
from aws_analyzer.agent.results import hide_secrets, share_pct
from aws_analyzer.agent.toolkits.dynamodb_tools import _ddb_module

from .facts import ABOUT_ALL, NAMES_LISTED, Fact, FactSheet, Subject, Tell, listed, say_nothing
from .reading import Found, is_told_apart, region_fact

if TYPE_CHECKING:
    from aws_analyzer.dynamodb import (AttributeProfile, DynamoDBAnalyzer, IndexInfo, TableInfo, TableMetrics,
                                       TableProfile, TableReport)

TABLES = Subject("table", "tables", "the whole region", "region.tables",
                 "Asks why requests to it are slow or turned away, why a filter or a query leaves items out, or how to find "
                 "its items without reading them all, the way someone who has just run into it would.")
LOOKED_AT = 8
HOURS = 24
SMALL_ITEMS = 5_000
SMALL_BYTES = 1024 * 1024
_ATTRIBUTES_SHOWN = 30
_SHAPES_SHOWN = 6
_WARNINGS = 4
_COUNTED = f"By CloudWatch, over the last {HOURS} hours"
_ESTIMATE = "by DynamoDB's own estimate, which it refreshes about every 6 hours"

Amount = Callable[["TableReport"], float]
Words = Callable[["TableReport"], str]


def _fact(info: TableInfo, key: str, says: str, *, moves: bool = False) -> Fact:
    return Fact(f"{info.name}.{key}", info.name, says, moves)


def _units(units: float) -> str:
    """
    Read or write units, or units a second: '20,712', '4.31', '0.004'.
    """
    if units >= 100 or units == int(units):
        return f"{units:,.0f}"
    return f"{units:,.2f}" if units >= 0.01 else f"{units:.2g}"


def _cost(report: TableReport, prices: dict[str, float]) -> dict[str, float]:
    return _ddb_module().table_monthly_cost(report.info, prices, report.metrics)


# ================================================================ the region


def _most_first(reports: Iterable[TableReport], amount: Amount) -> list[TableReport]:
    """
    The tables that have any of it, the most first.
    """
    return sorted((report for report in reports if amount(report)), key=lambda report: -amount(report))


def _size(report: TableReport) -> int:
    return report.info.size_bytes or 0


def _used(report: TableReport) -> float:
    return report.metrics.all_read_units + report.metrics.all_write_units if report.metrics else 0.0


def _throttles(report: TableReport) -> int:
    return report.metrics.throttles if report.metrics else 0


def _usage_comparisons(reports: list[TableReport], prices: dict[str, float]) -> list[Fact]:
    """
    The tables compared by what CloudWatch counted. Nothing when one's numbers couldn't be read.
    """
    if any(report.metrics is None for report in reports):
        return []

    def rows(ranked: list[TableReport], words: Words) -> list[str]:
        return [f"{report.info.name} ({words(report)})" for report in ranked]

    costs = {report.info.name: sum(_cost(report, prices).values()) for report in reports}
    return [
        region_fact("throttled_24h", rows(_most_first(reports, _throttles), lambda each: _plural(_throttles(each), "request")),
                    f"{_COUNTED}, tables that had requests throttled (turned away), most first",
                    f"{_COUNTED}, no table had a request throttled.", moves=True),
        region_fact("busiest_24h", rows(_most_first(reports, _used), lambda each: (
            f"{_units(each.metrics.all_read_units)} read and {_units(each.metrics.all_write_units)} write units")),
                    f"{_COUNTED}, tables by the capacity they used, their indexes included, most first",
                    f"{_COUNTED}, no table was read or written.", moves=True),
        region_fact("unused_24h", [each.info.name for each in reports if not _used(each)],
                    f"{_COUNTED}, tables nothing read or wrote", f"{_COUNTED}, every table was read or written.", moves=True),
        Fact("region.costs", ABOUT_ALL, (
            f"The tables cost an estimated {human_money(sum(costs.values()))} a month in all, dearest first: "
            f"{listed(rows(_most_first(reports, lambda each: costs[each.info.name]), lambda each: human_money(costs[each.info.name])))}."
        ), moves=True)]


def _setup_comparisons(tables: list[TableInfo]) -> list[Fact]:
    """
    What the region's tables have in common. A setting that couldn't be read for one table is left out: a list with one
    missing would mark a right answer wrong.
    """
    unread = {section for info in tables for section in info.errors}
    comparisons = (
        ("no_recovery", "pitr", [info.name for info in tables if not info.pitr],
         "Tables with point-in-time recovery off, so a mistake can't be rolled back",
         "Every table has point-in-time recovery on."),
        ("no_deletion_protection", "", [info.name for info in tables if not info.deletion_protection],
         "Tables with deletion protection off", "Every table has deletion protection on."),
        ("expiring", "ttl", [f"{info.name} (by {info.ttl_attribute})" for info in tables if _expires(info)],
         "Tables that delete their old items by themselves (TTL on)", "No table deletes its old items by itself: TTL is off on all."),
        ("streams", "", [info.name for info in tables if info.stream], "Tables with a stream on", "No table has a stream on."),
        ("indexed", "", [f"{info.name} ({', '.join(index.name for index in info.indexes)})" for info in tables if info.indexes],
         "Tables with a secondary index", "No table has a secondary index."))
    return [region_fact(key, rows, some, none) for key, section, rows, some, none in comparisons if section not in unread]


def _region_facts(region: str, reports: list[TableReport], prices: dict[str, float]) -> list[Fact]:
    names = sorted(report.info.name for report in reports)
    facts = [Fact("region.tables", ABOUT_ALL, f"{region} has {_plural(len(names), 'DynamoDB table')}: "
                                              f"{', '.join(names[:NAMES_LISTED])}.")]
    if any("describe" in report.info.errors for report in reports):
        return facts
    tables = [report.info for report in reports]
    largest = [f"{each.info.name} ({_size_words(each.info)})" for each in _most_first(reports, _size)]
    return [*facts,
            region_fact("sizes", largest, f"Tables by size, {_ESTIMATE}, largest first", "No table holds anything yet.", moves=True),
            region_fact("provisioned", [f"{info.name} ({_capacity_words(info)})" for info in tables if not info.on_demand],
                        "Tables that pay for provisioned capacity, used or not (the others pay per request)",
                        "Every table is on-demand: it pays per request."),
            *_setup_comparisons(tables), *_usage_comparisons(reports, prices)]


def _worth_a_look(reports: list[TableReport], prices: dict[str, float], most: int) -> list[TableReport]:
    """
    The tables that make the best questions: up to half of them throttled, the one with the most warnings, one nothing
    uses, then the dearest.
    """
    known = [report for report in reports if "describe" not in report.info.errors]

    def warnings(report: TableReport) -> int:
        return len(_warnings_of(report, prices))

    unused = [report for report in known if report.metrics is not None and not _used(report)]
    dearest = sorted(known, key=lambda report: (-sum(_cost(report, prices).values()), report.info.name))
    order = [*_most_first(known, _throttles)[:most - most // 2], *_most_first(known, warnings)[:1], *unused[:1], *dearest]
    return list({report.info.name: report for report in order}.values())[:most]


# ================================================================ how one is set up


def _size_words(info: TableInfo) -> str:
    return f"{_plural(info.item_count or 0, 'item')}, {human_size(info.size_bytes or 0)}"


def _capacity_words(part: TableInfo | IndexInfo) -> str:
    return f"{part.read_capacity or 0:,} reads and {part.write_capacity or 0:,} writes a second"


def _key_words(info: TableInfo, name: str) -> str:
    """
    A key attribute and its type: 'pk (string)'.
    """
    types = _ddb_module().TYPE_NAMES
    kind = info.attribute_types.get(name, "")
    return f"{name} ({types.get(kind, kind)})" if kind else name


def _expires(info: TableInfo) -> bool:
    return info.ttl_status in ("ENABLED", "ENABLING") and bool(info.ttl_attribute)


def _keys_fact(info: TableInfo) -> Fact:
    sort = f" and its sort key is {_key_words(info, info.sort_key)}" if info.sort_key else " and it has no sort key"
    return _fact(info, "keys", f"The partition key of {info.name} is {_key_words(info, info.partition_key)}{sort}.")


def _holds(index: IndexInfo) -> str:
    """
    What an index can answer by itself.
    """
    if index.projection == "KEYS_ONLY":
        return "holds only the keys, so anything else about an item is read from the table"
    if index.projection == "INCLUDE":
        return f"holds only the keys and {', '.join(index.projected)}"
    return "holds every attribute"


def _indexes_fact(info: TableInfo) -> Fact:
    if not info.indexes:
        return _fact(info, "indexes", f"{info.name} has no secondary index.")
    rows = [f"{index.name}, {index.kind}, partition key {index.partition_key}"
            f"{f' and sort key {index.sort_key}' if index.sort_key else ''}, which {_holds(index)}" for index in info.indexes]
    counted = "a secondary index" if len(rows) == 1 else f"{len(rows)} secondary indexes"
    return _fact(info, "indexes", f"{info.name} has {counted}: {'; '.join(rows)}.")


def _ways_fact(info: TableInfo) -> Fact:
    """
    What a query can start from, which is all that finds an item without reading every one.
    """
    ways = [f"{info.partition_key}{f' (and {info.sort_key})' if info.sort_key else ''}, by the table's own key"]
    ways += [f"{index.partition_key}{f' (and {index.sort_key})' if index.sort_key else ''}, through the index {index.name}"
             for index in info.indexes]
    return _fact(info, "ways", f"A query can find items of {info.name} by: {'; '.join(ways)}. Looking for anything else means "
                               "a scan, which reads the whole table.")


def _billing_fact(info: TableInfo) -> Fact:
    if info.on_demand:
        return _fact(info, "billing", f"{info.name} is on-demand: it pays for each read and write, with no capacity to set.")
    own = [f"{index.name} {_capacity_words(index)}" for index in info.indexes if index.kind == "global"]
    besides = f"; its global indexes have their own: {listed(own)}" if own else ""
    return _fact(info, "billing", f"{info.name} has provisioned capacity, {_capacity_words(info)}, paid for used or not{besides}.")


def _safety_facts(info: TableInfo) -> list[Fact]:
    """
    What happens to its items when something goes wrong, or by themselves with time.
    """
    protection = "on" if info.deletion_protection else "off, so one call can delete the table"
    facts = [_fact(info, "deletion_protection", f"Deletion protection of {info.name} is {protection}.")]
    if "pitr" not in info.errors:
        recovery = ("on, so it can be restored to any second it keeps" if info.pitr
                    else "off, so deleted or overwritten items can't be brought back")
        facts.append(_fact(info, "recovery", f"Point-in-time recovery of {info.name} is {recovery}."))
    if "ttl" not in info.errors:
        says = (f"{info.name} deletes an item by itself once the time in its {info.ttl_attribute} attribute has passed (TTL is on)."
                if _expires(info) else f"{info.name} deletes nothing by itself: TTL is off, so old items stay.")
        facts.append(_fact(info, "expiry", says))
    return facts


def _setup_facts(info: TableInfo) -> list[Fact]:
    """
    What a table is made of.
    """
    stream = f"on, sending {info.stream}" if info.stream else "off, so nothing can be triggered by its changes"
    return [_keys_fact(info), _indexes_fact(info), _ways_fact(info), _billing_fact(info),
            _fact(info, "size", f"{info.name} holds {_size_words(info)}, {_ESTIMATE}.", moves=True),
            _fact(info, "stream", f"The stream of {info.name} is {stream}."), *_safety_facts(info)]


# ================================================================ its last day


def _busiest_words(info: TableInfo, metrics: TableMetrics) -> str:
    """
    The busiest few minutes of the table itself, against what's provisioned when it is.
    """
    parts = []
    for what, peak, capacity in (("read", metrics.peak_reads, info.read_capacity),
                                 ("write", metrics.peak_writes, info.write_capacity)):
        share = f" ({share_pct(peak or 0, capacity)}% of what's provisioned)" if capacity and not info.on_demand else ""
        parts.append(f"{_units(peak or 0)} {what} units a second{share}")
    return f"In its busiest {metrics.period // 60} minutes it averaged {' and '.join(parts)}"


def _used_fact(info: TableInfo, metrics: TableMetrics) -> Fact:
    if not metrics.has_data:
        return _fact(info, "used_24h", f"{_COUNTED}, nothing read or wrote {info.name}.", moves=True)
    indexes = [f"{index.index} {_units(index.read_units or 0)} read and {_units(index.write_units or 0)} write units"
               for index in metrics.indexes if index.read_units or index.write_units]
    besides = f" Its indexes, counted apart: {listed(indexes)}." if indexes else ""
    return _fact(info, "used_24h", (
        f"{_COUNTED}, {info.name} used {_units(metrics.read_units or 0)} read units and {_units(metrics.write_units or 0)} "
        f"write units. {_busiest_words(info, metrics)}.{besides}"), moves=True)


def _throttled_fact(info: TableInfo, metrics: TableMetrics) -> Fact:
    """
    What was turned away, and whether it was the table or one of its indexes that did.
    """
    if not metrics.throttles:
        return _fact(info, "throttled_24h", f"{_COUNTED}, no request to {info.name} was throttled.", moves=True)
    rows = [f"{metrics.read_throttles:,} reads and {metrics.write_throttles:,} writes on the table itself"]
    rows += [f"{index.read_throttles:,} reads and {index.write_throttles:,} writes on its index {index.index}"
             for index in metrics.indexes if index.throttles]
    return _fact(info, "throttled_24h", f"{_COUNTED}, {_plural(metrics.throttles, 'request')} to {info.name} were throttled "
                                        f"(turned away): {listed(rows)}.", moves=True)


def _warnings_of(report: TableReport, prices: dict[str, float]) -> list[str]:
    found = _ddb_module().table_findings(report.info, report.metrics, prices)
    return [text for level, text in found if level == "warn"]


def _cost_fact(report: TableReport, prices: dict[str, float]) -> Fact:
    parts = {part: usd for part, usd in _cost(report, prices).items() if usd}
    split = f" ({', '.join(f'{part} {human_money(usd)}' for part, usd in parts.items())})" if len(parts) > 1 else ""
    return _fact(report.info, "cost", f"{report.info.name} costs an estimated {human_money(sum(parts.values()))} a month{split}.",
                 moves=True)


def _number_facts(report: TableReport, prices: dict[str, float]) -> list[Fact]:
    """
    What a table did in the last day, what it costs, and what the analyzer warns about.
    """
    info, metrics = report.info, report.metrics
    facts = [] if metrics is None else [_used_fact(info, metrics), _throttled_fact(info, metrics), _cost_fact(report, prices)]
    return facts + [_fact(info, f"warning_{number}", f"A warning about {info.name}: {hide_secrets(text)}", moves=True)
                    for number, text in enumerate(_warnings_of(report, prices)[:_WARNINGS], 1)]


# ================================================================ its items


def _can_be_read_whole(report: TableReport) -> bool:
    """
    Whether reading every item costs next to nothing and takes no capacity from a table that's short of it.
    """
    info, metrics = report.info, report.metrics
    is_small = 0 < (info.item_count or 0) <= SMALL_ITEMS and (info.size_bytes or 0) <= SMALL_BYTES
    return is_small and metrics is not None and not metrics.read_throttles


def _types_words(attribute: AttributeProfile) -> str:
    """
    'number in 371 items and string in 1'.
    """
    types = _ddb_module().TYPE_NAMES
    return " and ".join(f"{types.get(kind, kind)} in {_plural(count, 'item')}" for kind, count in attribute.types.most_common())


def _mixed_fact(info: TableInfo, profile: TableProfile) -> Fact:
    """
    The attributes that hold more than one type, which a filter on one type leaves items out of. A null isn't a type here.
    """
    mixed = [each for each in profile.attributes.values() if len(set(each.types) - {"NULL"}) > 1]
    if not mixed:
        return _fact(info, "mixed_types", f"Every attribute of {info.name} holds one type of value in all its items.", moves=True)
    rows = [f"{each.path} ({_types_words(each)})" for each in mixed]
    return _fact(info, "mixed_types", f"Attributes of {info.name} that hold more than one type of value, so a filter or a key "
                                      f"condition on one type leaves the other items out: {listed(rows)}.", moves=True)


def _shapes_facts(info: TableInfo, profile: TableProfile) -> list[Fact]:
    """
    What the values of the table's own keys look like: in a table that holds several kinds of item, a shape each.
    """
    facts = []
    for key in info.keys:
        shapes = profile.key_patterns.get(key, {})
        rows = [f"{shape} ({_plural(count, 'item')})" for shape, count in list(shapes.items())[:_SHAPES_SHOWN]]
        more = f" and {len(shapes) - _SHAPES_SHOWN} more" if len(shapes) > _SHAPES_SHOWN else ""
        facts.append(_fact(info, f"shapes_{key}", f"In the items of {info.name}, {key} looks like: {', '.join(rows)}{more}.", moves=True))
    return facts


def _items_facts(core: DynamoDBAnalyzer, info: TableInfo) -> Found:
    """
    What a small table's items look like, all of them read. Nothing when it has grown past what's read.
    """
    module = _ddb_module()
    page = core.sample(info.name, SMALL_ITEMS, segments=1)
    if page.stats.truncated or not page.items:
        return Found()
    profile = module.profile_items(page.items, info.name, keys=info.keys)
    own = [each for each in profile.attributes.values() if not each.depth]
    rows = [f"{each.path} ({_types_words(each)})" for each in own]
    more = f" and {len(rows) - _ATTRIBUTES_SHOWN} more" if len(rows) > _ATTRIBUTES_SHOWN else ""
    facts = [
        _fact(info, "item_sizes", f"{_plural(profile.items, 'item')} of {info.name} were read, all it has: one is "
                                  f"{human_size(round(profile.avg_size))} on average, and the largest is "
                                  f"{human_size(profile.max_size)} (DynamoDB takes at most 400 KB).", moves=True),
        _fact(info, "attributes", f"The {profile.items:,} items of {info.name} have {_plural(len(own), 'attribute')} between them "
                                  f"({len(profile.attributes)} counting the fields inside maps): {', '.join(rows[:_ATTRIBUTES_SHOWN])}{more}.", moves=True),
        _mixed_fact(info, profile), *_shapes_facts(info, profile)]
    return Found(facts, {each.path for each in own if is_told_apart(each.path)})


# ================================================================ the sheet


def _table_facts(core: DynamoDBAnalyzer, report: TableReport) -> Found:
    """
    Everything looked up about one table.
    """
    info = report.info
    named = {*info.attribute_types, *(index.name for index in info.indexes), info.ttl_attribute or ""}
    found = Found([*_setup_facts(info), *_number_facts(report, core.prices)], {name for name in named if is_told_apart(name)})
    reads = [("items", lambda: _items_facts(core, info))] if _can_be_read_whole(report) else []
    return found.add(info.name, reads)


def _unread_words(reports: list[TableReport]) -> list[str]:
    """
    What couldn't be read, and what that leaves out.
    """
    unread = [f"{report.info.name}'s {section}: {code}" for report in reports for section, code in report.info.errors.items()]
    uncounted = [f"{report.info.name}'s numbers in CloudWatch: {report.metrics_error}, so nothing compares every table's use"
                 for report in reports if report.metrics_error]
    return unread + uncounted


def read_dynamodb_facts(core: DynamoDBAnalyzer, *, looked_at: int = LOOKED_AT, tell: Tell = say_nothing) -> FactSheet:
    """
    DynamoDB's facts in the analyzer's region now. `looked_at` is how many tables to look at closely, and `tell` hears
    what's being read. A part that can't be read is named in the sheet's problems; the list of tables itself failing raises.
    """
    tell(f"Reading the DynamoDB tables in {core.region}")
    reports = core.table_reports()
    sheet = FactSheet(TABLES, core.region, datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      names=sorted(report.info.name for report in reports))
    if not reports:
        return sheet
    sheet.facts, sheet.problems = _region_facts(core.region, reports, core.prices), _unread_words(reports)
    closer = _worth_a_look(reports, core.prices, looked_at)
    sheet.looked_at = [report.info.name for report in closer]

    def look(report: TableReport) -> Found:
        tell(f"Reading how {report.info.name} is set up, and its items if it's small")
        return _table_facts(core, report)

    with ThreadPoolExecutor(max_workers=max(len(closer), 1)) as pool:
        looks = list(pool.map(look, closer))
    for found in looks:
        sheet.facts += found.facts
        sheet.parts = sorted({*sheet.parts, *found.parts})
        sheet.problems += found.problems
    return sheet
