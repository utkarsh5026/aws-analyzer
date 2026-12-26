"""
A stand-in for the model behind the page's Query writer, on demo.py's orders table: `next_step(messages)` is what a
model would do next, tool calls or words, worked out from what it was asked and what its tools have answered so far.
Its reads are real (moto answers them), so what the page shows is what the tools measured. It knows a handful of
requests: a query by status, one that needs a program, a cheaper one, a pasted query to check, and why.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

TABLE = "orders"
ONLY_ORDERS = ("This demo's query writer is a script, not a model, and it knows one table: **orders**. On your own account "
               "(`aws-analyzer serve`) it's a real model that you pick, and it writes queries for any table.")
WHY = "\n\n".join((
    "DynamoDB keeps items the way a filing cabinet does: the **partition key** says which drawer, the **sort key** the "
    "order inside it. It can open one drawer and read along it, and that's all it can do quickly.",
    "`status` isn't how the table's own drawers are labelled, but it is how the index `by-status` labels its copy. So "
    "the query goes to the index, opens the drawer `failed`, starts at the first date you want and reads on. Nothing "
    "else is read, so nothing else is paid for.",
    "A filter would work the other way round: DynamoDB reads every item first, charges you for all of them, and only "
    "then drops the ones that don't match."))
PROGRAM = '''\
from collections import defaultdict
from decimal import Decimal

import boto3
from boto3.dynamodb.conditions import Key

table = boto3.resource("dynamodb").Table("orders")


def read_all(**request):
    while True:
        page = table.query(**request)
        yield from page["Items"]
        if "LastEvaluatedKey" not in page:
            return
        request["ExclusiveStartKey"] = page["LastEvaluatedKey"]


spent = defaultdict(Decimal)
for status in ("paid", "shipped"):
    wanted = Key("status").eq(status) & Key("created").gte("{since}")
    for order in read_all(IndexName="by-status", KeyConditionExpression=wanted):
        spent[order["pk"]] += order["total"]

for customer, total in sorted(spent.items(), key=lambda pair: pair[1], reverse=True)[:10]:
    print(customer, total)
'''


@dataclass
class Step:
    """
    What the model does next: the tools it calls, or, with none, its answer.
    """

    text: str
    calls: list[tuple[str, dict[str, Any]]] = field(default_factory=list)


def _by_status(status: str, since: str, **more: Any) -> dict[str, Any]:
    return {"table": TABLE, "operation": "query", "index": "by-status",
            "key_condition": "#status = :status AND #created >= :since",
            "names": {"#status": "status", "#created": "created"},
            "values": {":status": status, ":since": since}, "descending": True, **more}


def _failed(since: str, read: int) -> dict[str, Any]:
    return {"title": "Failed orders of the last six months, newest first",
            "summary": "It asks the index by-status for one status and reads it backwards from the newest date, so only "
                       "the orders you want are read.",
            "steps": [{"read": read, "why": "finds the failed orders, newest first"}],
            "cautions": [f"The date {since} is written into the query: work it out in your code so it moves with today."]}


def _checked(since: str, read: int) -> dict[str, Any]:
    return {**_failed(since, read), "problems": [
        {"what": "It gives status to the table, whose keys are pk and sk",
         "why": "A Query can only go straight to a partition key. The table is filed by pk, so DynamoDB has no way to find "
                "a status in it and refuses the request.",
         "fix": "It asks the index by-status, which is a copy of the table filed by status."},
        {"what": "It has no start date and no order",
         "why": "An index keeps growing, so a query for one status alone reads more, and costs more, every month.",
         "fix": "It starts at a date and reads backwards from the newest, so it can stop early."}]}


def _spenders(since: str) -> dict[str, Any]:
    return {"title": "The ten customers who spent the most in six months",
            "summary": "DynamoDB can't group or add up, so two queries read the orders that count and a short program adds "
                       "them up by customer.",
            "steps": [{"read": 2, "why": "reads the paid orders"}, {"read": 3, "why": "reads the shipped ones"}],
            "program": PROGRAM.replace("{since}", since),
            "cautions": ["It reads every order of those six months each time. If you show this often, keep a running total "
                         "on each customer's PROFILE item instead."]}


def _cheaper(since: str) -> dict[str, Any]:
    return {**_failed(since, 2), "title": "The five newest failed orders, only what a list shows",
            "summary": "It stops at five orders, so DynamoDB reads five and no more, and brings back four attributes of each.",
            "steps": [{"read": 2, "why": "finds the five newest failed orders"}],
            "changes": ["Stops at five items instead of reading every failed order",
                        "Brings back pk, sk, created and total, which saves the network but not read units"]}


_PLANS = (
    (re.compile(r"<query>|<error>"), "check"),
    (re.compile(r"\bcheap|fewer|less\b", re.I), "cheaper"),
    (re.compile(r"\b(most|total|spen[dt]|sum|each customer)\b", re.I), "spenders"),
    (re.compile(r"\bwhy\b|go wrong|explain", re.I), "why"),
)


def _plan_of(asked: str) -> str:
    return next((plan for pattern, plan in _PLANS if pattern.search(asked)), "failed")


def _reads(plan: str, since: str) -> list[tuple[str, dict[str, Any]]]:
    if plan == "spenders":
        return [("try_query", _by_status(status, since, descending=False)) for status in ("paid", "shipped")]
    if plan == "cheaper":
        return [("try_query", _by_status("failed", since, limit=5, projection="pk, sk, #created, #total",
                                         names={"#status": "status", "#created": "created", "#total": "total"}))]
    return [("try_query", _by_status("failed", since))]


def _shown(plan: str, since: str, reads: list[int]) -> dict[str, Any]:
    """
    What show_query is given, with its steps renumbered to the reads this conversation's tools numbered.
    """
    made = {"spenders": _spenders, "cheaper": _cheaper}.get(plan)
    draft = made(since) if made else (_checked if plan == "check" else _failed)(since, reads[0])
    steps = [{**step, "read": read} for step, read in zip(draft["steps"], reads)]
    return {**draft, "steps": steps}


_SAID = {
    "failed": "This asks the index `by-status` for the failed orders and nothing else [{ref}]. Put the status you want in "
              "place of `failed`.",
    "check": "Your query can't run as it is: it looks for a status in a table that's filed by customer. The one beside "
             "this asks the index instead, and it works [{ref}].",
    "spenders": "DynamoDB can't add up for you, so the program beside this reads the orders that count and adds them up "
                "by customer [{ref}].",
    "cheaper": "It now stops at the five newest [{ref}], so it costs the same however many orders have failed.",
}


def next_step(messages: list[Any]) -> Step:
    """
    What to do after `messages` (LangChain's), from the last question on.
    """
    start = max(place for place, message in enumerate(messages) if message.type == "human")
    asked = str(messages[start].content)
    results = [json.loads(message.content) for message in messages[start + 1:] if message.type == "tool"]
    if f"The table is {TABLE}." not in asked:
        return Step(ONLY_ORDERS)
    plan = _plan_of(asked)
    since = f"{datetime.now(timezone.utc) - timedelta(days=182):%Y-%m-%d}"
    if plan == "why":
        return Step(WHY)

    has_seen_table = any("try_query" in str(getattr(message, "tool_calls", "")) for message in messages[:start])
    if not results and not has_seen_table:
        return Step("I'll read the table's keys and indexes first, and what its items look like.",
                    [("table_details", {"table": TABLE}), ("table_shape", {"table": TABLE})])
    reads = [result["read"] for result in results if "found" in result]
    if not reads:
        return Step("The index by-status files orders by status and date, so I'll try the read there.",
                    _reads(plan, since))
    if not any("shown" in result for result in results):
        return Step("", [("show_query", _shown(plan, since, reads))])
    ref = next(result["ref"] for result in results if "found" in result)
    return Step(_SAID[plan].replace("{ref}", str(ref)))
