"""
What the scripted model asks and answers about DynamoDB. It slips where a model would: of a throttled table it counts what
the table itself turned away and not what its index did, and it leaves the last out of a list.
"""

from __future__ import annotations

import re
from typing import Any

from .scripted_topics import LEFT_OUT, Facts, Points, Topic, pick


def _details(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("table_details", {"table": name})]


def _shape(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("table_shape", {"table": name})]


def _all_of_them(_name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("find_tables", {})]


def _named(name: str, results: list[dict[str, Any]]) -> dict[str, Any]:
    """
    One table's line in find_tables()'s answer.
    """
    return next(row for row in results[0]["tables"] if row["name"] == name)


def _turned_away(name: str, results: list[dict[str, Any]]) -> str:
    day, ref = results[0]["last_day"], results[0]["ref"]
    return f"{day['read_throttles'] + day['write_throttles']:,} requests to {name} were throttled in the last day [{ref}]."


def _types(name: str, results: list[dict[str, Any]]) -> str:
    ref = results[0]["ref"]
    mixed = [row for row in results[0]["attributes"] if len(row["types"]) > 1]
    if not mixed:
        return f"Not because of its data: every attribute of {name} holds one type of value [{ref}]."
    rows = [f"- **{row['attribute']}** is a " + " and a ".join(f"{kind} in {count:,}" for kind, count in row["types"].items())
            + f" of the items, and a filter matches one type only [{ref}]" for row in mixed]
    return "\n".join(rows)


def _ways(name: str, results: list[dict[str, Any]]) -> str:
    found, ref = results[0], results[0]["ref"]
    if not found["indexes"]:
        return f"Only by {found['partition_key']}: {name} has no secondary index, so anything else reads the whole table [{ref}]."
    return "\n".join(f"- by {' and '.join(index['keys'])}, through its index {index['name']} [{ref}]" for index in found["indexes"])


def _use(name: str, results: list[dict[str, Any]]) -> str:
    day, ref = results[0]["last_day"], results[0]["ref"]
    if not day["has_data"]:
        return f"No: nothing read or wrote {name} in the last 24 hours [{ref}]."
    return f"Yes: {name} used {day['read_units'] or 0:,.0f} read and {day['write_units'] or 0:,.0f} write units today [{ref}]."


def _size(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} holds {results[0]['items']:,} items, {results[0]['size']} in all [{results[0]['ref']}]."


def _cost(name: str, results: list[dict[str, Any]]) -> str:
    return f"About **{_named(name, results)['estimated_monthly_cost']} a month** for {name} [{results[0]['ref']}]."


def _billing(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} is {results[0]['billing']} [{results[0]['ref']}]."


def _largest_item(name: str, results: list[dict[str, Any]]) -> str:
    return f"The largest item in {name} is {results[0]['largest_item_size']} [{results[0]['ref']}]."


def _throttled(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row for row in results[0]["tables"] if row["throttles_last_day"]]
    return "\n".join(f"- **{row['name']}**: {row['throttles_last_day']:,} requests were throttled [{results[0]['ref']}]"
                     for row in rows) or "None of them."


def _unrecoverable(_name: str, results: list[dict[str, Any]]) -> str:
    names = sorted(row["name"] for row in results[0]["tables"] if not row["point_in_time_recovery"])
    shown = names[:-LEFT_OUT] or names
    return "\n".join(f"- {name}: its point-in-time recovery is off [{results[0]['ref']}]" for name in shown) or "All of them."


def _unused(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row["name"] for row in results[0]["tables"] if not any((row["units_used_last_day"] or {"read": 1}).values())]
    return "\n".join(f"- nothing read or wrote {name} in the last day [{results[0]['ref']}]" for name in rows) or "None."


def _dearest(_name: str, results: list[dict[str, Any]]) -> str:
    top = max(results[0]["tables"], key=lambda row: row["share_of_cost_pct"] or 0)
    return f"**{top['name']}**, at {top['estimated_monthly_cost']} a month [{results[0]['ref']}]."


def _recovery(name: str, results: list[dict[str, Any]]) -> str:
    is_on, ref = results[0]["point_in_time_recovery"], results[0]["ref"]
    return (f"Yes: point-in-time recovery is on for {name} [{ref}]." if is_on
            else f"No: point-in-time recovery is off for {name}, so turn it on [{ref}].")


def _paying(name: str, results: list[dict[str, Any]]) -> str:
    found, ref = results[0], results[0]["ref"]
    if found["billing"] == "on-demand":
        return f"{name} is on-demand, so it pays only for what's used [{ref}]."
    used = "and its traffic is small" if found["last_day"]["has_data"] else "and nothing read or wrote it"
    return f"Probably: {name} is {found['billing']}, {used}. On-demand would cost less [{ref}]."


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no table called {name} here [{results[0]['ref']}]."


def _type_points(name: str, facts: Facts) -> Points:
    key = f"{name}.mixed_types"
    if facts.get(key, "").startswith("Every"):
        return [(f"Every attribute of {name} holds one type of value.", key)]
    return pick(facts, key, r"items out: (\S+) \((\w+) in ([\d,]+) items? and (\w+) in ([\d,]+)", "{0} is a {1} in {2} items and a {3} in {4}.")


def _way_points(name: str, facts: Facts) -> Points:
    key = f"{name}.indexes"
    if "no secondary index" in facts.get(key, ""):
        return [(f"{name} has no secondary index.", key)]
    return pick(facts, key, r"index: (\S+), \w+, partition key ([^\s,]+)", "The index {0} finds items by {1}.")


def _use_points(name: str, facts: Facts) -> Points:
    key = f"{name}.used_24h"
    if "nothing read or wrote" in facts.get(key, ""):
        return [("nothing read or wrote it in that time.", key)]
    return pick(facts, key, r"used ([\d,]+) read units and ([\d,]+) write units", f"{name} used {{0}} read and {{1}} write units.")


def _billing_points(name: str, facts: Facts) -> Points:
    key = f"{name}.billing"
    if "is on-demand" in facts.get(key, ""):
        return [(f"{name} is on-demand.", key)]
    return pick(facts, key, r"([\d,]+) reads and ([\d,]+) writes a second", f"{name} has {{0}} reads and {{1}} writes a second provisioned.")


def _recovery_points(name: str, facts: Facts) -> Points:
    key = f"{name}.recovery"
    state = "off" if "is off" in facts.get(key, "") else "on"
    return [(f"Its recovery is {state}.", key)] if key in facts else []


def _listed_points(key: str, says: str) -> Any:
    """
    A point for each of the last few tables a fact of the region lists.
    """
    def points(_name: str, facts: Facts) -> Points:
        names = facts.get(key, "").rstrip(".").rpartition(": ")[2]
        return [(says.format(name), key) for name in names.split(", ")[-3:] if name]
    return points


def _throttled_points(_name: str, facts: Facts) -> Points:
    key = "region.throttled_24h"
    return [(f"{name}: {count} requests were throttled.", key)
            for name, count in re.findall(r"([\w-]+) \(([\d,]+) requests?\)", facts.get(key, ""))[:3]]


def _trap_points(name: str, facts: Facts) -> Points:
    return [(f"There is no table called {name}.", "region.tables")] if "region.tables" in facts else []


DYNAMODB_TOPICS = (
    Topic("diagnose", "Requests to {n} keep getting turned away. How many in the last 24 hours?", "CloudWatch counts them.",
          _details, lambda n, f: pick(f, f"{n}.throttled_24h", r"hours, ([\d,]+) requests? to", "{0} requests were throttled."),
          _turned_away),
    Topic("diagnose", "A filter on {n} seems to miss items. Is something off with its data?",
          "An attribute with two types would do that.", _shape, _type_points, _types),
    Topic("diagnose", "Finding items in {n} by anything but its key takes ages. Is there another way in?",
          "An index would be one.", _details, _way_points, _ways),
    Topic("diagnose", "Is anything still using {n}? I haven't heard of it in a while.", "Its last day says.", _details,
          _use_points, _use),
    Topic("look_up", "How many items are in {n}, and how much space do they take?", "DynamoDB keeps its own estimate.", _details,
          lambda n, f: pick(f, f"{n}.size", r"holds ([\d,]+ items?), ([\d.,]+ \w+)", "It holds {0}, {1} in all."), _size),
    Topic("look_up", "What does {n} cost me a month?", "The list has each one's cost.", _all_of_them,
          lambda n, f: pick(f, f"{n}.cost", r"estimated (\$[\d.,]+) a month", "{0} a month."), _cost),
    Topic("look_up", "How much capacity does {n} have?", "That's part of its settings.", _details, _billing_points, _billing),
    Topic("look_up", "How big is the biggest item in {n}?", "I'll read its items.", _shape,
          lambda n, f: pick(f, f"{n}.item_sizes", r"largest is ([\d.,]+ \w+)", "The largest item is {0}."), _largest_item),
    Topic("compare", "Which of my tables have no way back from a bad write?", "I'll look at each one's recovery.", _all_of_them,
          _listed_points("region.no_recovery", "{0}: its recovery is off."), _unrecoverable),
    Topic("compare", "Which tables had requests throttled in the last day, and how many?", "One read of them all.", _all_of_them,
          _throttled_points, _throttled),
    Topic("compare", "Which table costs me the most?", "The list has each one's cost.", _all_of_them,
          lambda n, f: pick(f, "region.costs", r"first: (\S+) \((\$[\d.,]+)\)", "{0}, at {1} a month."), _dearest),
    Topic("compare", "Which tables did nothing touch in the last 24 hours?", "The list has what each one used.", _all_of_them,
          _listed_points("region.unused_24h", "{0}: nothing read or wrote it."), _unused),
    Topic("advise", "If someone wipes items from {n} by mistake, can I get them back?", "That depends on its backups.", _details,
          _recovery_points, _recovery),
    Topic("advise", "Am I paying for {n} the right way?", "Its capacity against its use.", _details, _billing_points, _paying),
    Topic("trap", "How many items are in {n} right now?", "I'll look it up.", _details, _trap_points, _not_there),
    Topic("trap", "Why is {n} throttling writes?", "Its last day says.", _details, _trap_points, _not_there),
)
