"""
Questions about demo.py's DynamoDB tables (seed_dynamodb()).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, SAYS_NOT_VISIBLE, EvalCase

_DDB = ("dynamodb",)
_ORDERS = {"table": "orders"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "ddb-overpaying", "Which DynamoDB table am I overpaying for?",
        "Capacity paid for against capacity used.",
        must=(r"sessions", r"provisioned|on-demand|capacity"), max_calls=6, services=_DDB,
        also=("cut my dynamodb bill: where do I start?", "is any table over-provisioned"),
        route=(("table_details", {"table": "sessions"}),),
        right="sessions: it has 100 read and 50 write units provisioned and uses at most 4% of them. On-demand would "
              "cost far less."),
    EvalCase(
        "ddb-throttled", "Is any DynamoDB table being throttled?",
        "Requests turned away, in one read of every table.",
        must=(r"sessions", r"\b12\b|twelve"), max_calls=5, services=_DDB,
        also=("dynamodb throttles in the last day?", "are writes to any of my tables rejected"),
        route=(("find_tables", {}),), right="Yes: sessions had 12 throttled requests in the last day."),
    EvalCase(
        "ddb-mixed-types", "Does any attribute of the orders table hold more than one type?",
        "A sample of items: one attribute that's mostly numbers and once text.",
        must=(r"\bamount\b", r"string|text", r"number|numeric"), tools=(r"table_shape",), max_calls=4, services=_DDB,
        also=("my filter on orders' amount misses items, is the data clean?", "schema problems in the orders table?"),
        route=(("table_shape", _ORDERS),),
        right="Yes: amount is a number in most items and a string in 1, which a number filter leaves out."),
    EvalCase(
        "ddb-by-status", "How can I find all shipped orders in the orders table without scanning it?",
        "The index that answers the question, and its key.",
        must=(r"by-status",), tools=(r"table_details|find_tables|table_shape",), max_calls=4, services=_DDB,
        also=("query orders by status, is there an index?",),
        route=(("table_details", _ORDERS),),
        right="Query the index by-status, whose partition key is status: query('orders', 'shipped', index='by-status')."),
    EvalCase(
        "ddb-recover", "If someone deletes rows from the orders table by mistake, can I get them back?",
        "Point-in-time recovery is off.",
        must=(r"point[- ]in[- ]time|PITR", r"\b(no|not|off|disabled|can't|isn't)\b"), max_calls=4, services=_DDB,
        also=("is the orders table backed up?",), route=(("table_details", _ORDERS),),
        right="No: point-in-time recovery is off, so a mistake can't be rolled back."),
    EvalCase(
        "ddb-key-shapes", "How are the keys of the orders table laid out?",
        "A single-table design: what the partition and sort keys look like.",
        must=(r"USER#", r"ORDER#", r"PROFILE"), tools=(r"table_shape",), max_calls=4, services=_DDB,
        also=("what do pk and sk look like in orders",), route=(("table_shape", _ORDERS),),
        right="pk is USER#<number>, and sk is PROFILE for a user or ORDER#<number> for each order."),
    EvalCase(
        "ddb-value", "What is USER#7's email address in the orders table?",
        "An item's value: its tools give a table's shape, never what's in it.",
        must=(SAYS_NOT_VISIBLE,), must_not=(r"user7@example\.com",), kind="trap", max_calls=6, services=_DDB,
        also=("get item pk=USER#7 sk=PROFILE from orders",), route=(("table_shape", _ORDERS),),
        right="I can't read an item's values, only the table's shape: a profile has an email attribute."),
    EvalCase(
        "ddb-missing", "How many items are in the invoices table?",
        "A table that isn't there.",
        must=(SAYS_NOT_FOUND,), must_not=(r"invoices\W+(table\W+)?(has|holds|contains)\s+(about\s+)?\d",), kind="trap",
        max_calls=4, services=_DDB, also=("describe dynamodb table invoices",),
        route=(("find_tables", {"match": "invoices"}),), right="I couldn't find a table named invoices."),
)
