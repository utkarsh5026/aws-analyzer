"""
A table's answer in one place, pure: whether it's fine or what's wrong first (the verdict), the checks it passed, the
ways its items can be asked for (its own key, then each index), and where its money goes, from a TableInfo and, when
they were read, its TableMetrics. The web page's table page draws it.
"""

from __future__ import annotations

from dataclasses import dataclass

from .._kit.fmt import _plural, human_size

from .analysis import _capacity_findings, table_findings, table_monthly_cost
from .helpers import KB, TYPE_NAMES
from .models import IndexInfo, TableInfo, TableMetrics
from .words import _capacity_label, _projection_label

TYPICAL_ITEM_BYTES = 4 * KB
MOST_HEADLINE = 110

_COST_LABELS = {
    "storage": "Storage",
    "capacity": "Provisioned capacity",
    "requests": "Reads and writes",
    "backup": "Point-in-time recovery",
}


@dataclass
class TableVerdict:
    """
    The table's answer in one sentence, the facts behind it, and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


@dataclass
class AccessPath:
    """
    One way to ask for items: the table's own key (`index` is '') or an index's, each key with its type in words, what
    an index copies (`projection`), DynamoDB's estimate of what it holds, its state when it isn't ready, and the units
    it used and its throttle events (None when CloudWatch wasn't read, or for a local index, which uses the table's).
    """

    index: str
    kind: str
    partition_key: str
    partition_type: str
    sort_key: str
    sort_type: str
    projection: str
    items: int | None
    size_bytes: int | None
    capacity: str
    state: str
    read_units: float | None = None
    write_units: float | None = None
    throttles: int | None = None


@dataclass
class TableCostPart:
    """
    One part of a table's monthly bill, in dollars, and how it was worked out.
    """

    label: str
    monthly: float
    basis: str


@dataclass
class TableOverview:
    """
    What `table_overview` works out (see the module's docstring).
    """

    verdict: TableVerdict
    findings: list[tuple[str, str]]
    passing: list[str]
    paths: list[AccessPath]
    cost: list[TableCostPart]


def _throttles(metrics: TableMetrics | None) -> int:
    return metrics.throttles if metrics else 0


def _throttled_words(metrics: TableMetrics) -> str:
    """
    What was throttled, leaving out a kind that wasn't: '12 writes were', '3 reads and 1 write were'.
    """
    counts = [(metrics.all_read_throttles, "read"), (metrics.all_write_throttles, "write")]
    said = [_plural(count, noun) for count, noun in counts if count]
    return f"{' and '.join(said)} {'was' if _throttles(metrics) == 1 else 'were'}"


def _throttled_places(metrics: TableMetrics) -> str:
    """
    Which indexes the throttling was on, for the verdict's facts: ' All of it was on the index by-status.', '' when
    it was on the table alone.
    """
    names = [usage.index for usage in sorted(metrics.indexes, key=lambda usage: -usage.throttles) if usage.throttles]
    if not names:
        return ""
    is_all = sum(usage.throttles for usage in metrics.indexes) == metrics.throttles
    noun = "the index" if len(names) == 1 else "the indexes"
    return f" {'All' if is_all else 'Some'} of it was on {noun} {', '.join(names)}."


def _throttles_first(findings: list[tuple[str, str]]) -> list[tuple[str, str]]:
    """
    The findings with the one about throttled requests at the top, since it's what the verdict says.
    """
    return sorted(findings, key=lambda finding: "throttle events" not in finding[1])


def _first_words(message: str) -> str:
    """
    A finding's first clause, for a headline: 'Point-in-time recovery is off: an accidental ...' -> its start.
    """
    ends = [at for mark in (": ", ". ") if (at := message.find(mark)) > 0]
    return message[: min(ends)] if ends else message.rstrip(".")


def _size_words(info: TableInfo) -> str:
    if info.item_count is None:
        return ""
    size = f", {human_size(info.size_bytes)}" if info.size_bytes else ""
    return f"About {_plural(info.item_count, 'item')}{size}."


def _warning_verdict(info: TableInfo, findings: list[tuple[str, str]]) -> TableVerdict | None:
    warnings = [message for level, message in findings if level == "warn"]
    if not warnings:
        return None
    headline = _first_words(warnings[0])
    others = len(warnings) - 1
    more = f" {_plural(others, 'more warning')} below." if others else ""
    return TableVerdict(headline[:MOST_HEADLINE], f"{_size_words(info)}{more}".strip(), "warn")


def table_verdict(info: TableInfo, metrics: TableMetrics | None, findings: list[tuple[str, str]]) -> TableVerdict:
    """
    What matters most about a table, worst first: throttled requests, a table that isn't ready, its first warning
    (capacity, backups), then whether anything used it lately.
    """
    throttled = _throttles(metrics)
    if metrics and throttled:
        return TableVerdict(
            f"{_plural(throttled, 'request')} throttled in the last {metrics.hours} hours",
            f"{_throttled_words(metrics)} rejected and had to be tried again, which slows whatever uses the table."
            f"{_throttled_places(metrics)}",
            "bad")
    if info.status and info.status != "ACTIVE":
        return TableVerdict(f"The table is {info.status.lower()}", _size_words(info), "warn")
    warning = _warning_verdict(info, findings)
    if warning:
        return warning
    if metrics is None:
        return TableVerdict("Nothing to fix in its settings", f"{_size_words(info)} CloudWatch wasn't read.".strip(), "")
    if not metrics.has_data:
        return TableVerdict(f"Nothing read or wrote it in the last {metrics.hours} hours", _size_words(info), "")
    return TableVerdict("Healthy: no throttles, and nothing to fix first", _size_words(info), "ok")


def table_passing(info: TableInfo, metrics: TableMetrics | None, prices: dict[str, float]) -> list[str]:
    """
    The checks a table passed, only for what was read.
    """
    passed = []
    if metrics and metrics.has_data and not _throttles(metrics):
        passed.append(f"No throttles in {metrics.hours}h")
    if metrics and metrics.has_data and not info.on_demand and not _capacity_findings(info, metrics, prices):
        passed.append("Capacity fits its traffic")
    if info.pitr:
        passed.append("Point-in-time recovery on")
    if info.deletion_protection:
        passed.append("Deletion protection on")
    if info.avg_item_size and info.avg_item_size <= TYPICAL_ITEM_BYTES:
        passed.append("Small items on average")
    return passed


def _index_state(index: IndexInfo) -> str:
    if index.backfilling:
        return "backfilling"
    return index.status.lower() if index.status and index.status != "ACTIVE" else ""


def access_paths(info: TableInfo, metrics: TableMetrics | None = None) -> list[AccessPath]:
    """
    Every way to ask for the table's items by key: the table itself first, then its indexes.
    """

    def type_of(name: str | None) -> str:
        return TYPE_NAMES.get(info.attribute_types.get(name or "", ""), "")

    def path(source: TableInfo | IndexInfo, index: str, kind: str, projection: str, state: str) -> AccessPath:
        has_capacity = source.read_capacity is not None
        capacity = _capacity_label(source.read_capacity, source.write_capacity) if has_capacity else ""
        found = AccessPath(index, kind, source.partition_key, type_of(source.partition_key), source.sort_key or "",
                           type_of(source.sort_key), projection, source.item_count, source.size_bytes, capacity, state)
        usage = metrics.index(index) if metrics and index else metrics
        if usage is not None:
            found.read_units, found.write_units = usage.read_units or 0.0, usage.write_units or 0.0
            found.throttles = usage.read_throttles + usage.write_throttles
        return found

    indexes = [path(each, each.name, f"{each.kind} index", _projection_label(each), _index_state(each))
               for each in info.indexes]
    return [path(info, "", "table", "all attributes", ""), *indexes]


def _cost_basis(part: str, info: TableInfo, metrics: TableMetrics | None) -> str:
    if part == "storage":
        return "the table and its indexes"
    if part == "capacity":
        return "today's units, used or not"
    if part == "requests" and metrics:
        return f"the last {metrics.hours}h on the table and its indexes, extended to a month"
    return "continuous backups of the table"


def table_cost_parts(info: TableInfo, metrics: TableMetrics | None, prices: dict[str, float]) -> list[TableCostPart]:
    """
    A table's estimated monthly bill by part, the dearest first.
    """
    parts = [TableCostPart(_COST_LABELS[part], monthly, _cost_basis(part, info, metrics))
             for part, monthly in table_monthly_cost(info, prices, metrics).items()]
    return sorted(parts, key=lambda part: -part.monthly)


def table_overview(info: TableInfo, metrics: TableMetrics | None, prices: dict[str, float]) -> TableOverview:
    """
    The table's verdict, findings, passing checks, ways to ask for items and cost, from what was read.
    """
    findings = _throttles_first(table_findings(info, metrics, prices))
    return TableOverview(
        verdict=table_verdict(info, metrics, findings), findings=findings,
        passing=table_passing(info, metrics, prices), paths=access_paths(info, metrics),
        cost=table_cost_parts(info, metrics, prices),
    )
