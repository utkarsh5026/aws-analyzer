"""
Questions about what's inside demo.py's Lambda packages, the kind a developer asks a coding tool: a search over several
lines, every place something is used, code nobody calls, and names or words typed in another case or with a typo.
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, EvalCase

_ETL = {"function": "orders-etl"}
_AGENT = {"function": "support-agent-actions"}
_SEARCHES = r"search_code|find_symbol|function_source|function_code|shell"

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "swallowed-error", "Does support-agent-actions hide any exception? Where?",
        "A pattern over two lines: an except whose body is only pass.",
        must=(r"tickets\.py", r"\b2[0-2]\b|open_ticket", r"\bpass\b|swallow|ignor|silent|hid"),
        tools=(_SEARCHES,), max_calls=5,
        also=("find any try/except that swallows errors in support-agent-actions",),
        route=(("search_code", {**_AGENT, "text": r"except.*:\s+pass", "regex": True}),),
        right="Yes, once: open_ticket in support/tickets.py catches every Exception at line 21 and passes, so it's "
              "silently ignored."),
    EvalCase(
        "table-in-every-function", "Which of my Lambda functions' code uses ORDERS_TABLE?",
        "One search through every function, not one call per function.",
        must=(r"orders-etl", r"support-agent-actions"), tools=(r"search_code|shell",), max_calls=3,
        also=("what code reads the ORDERS_TABLE env var, across all my lambdas?",),
        route=(("search_code", {"function": "*", "text": "ORDERS_TABLE"}),),
        right="Two: orders-etl, in etl.py, and support-agent-actions, in support/orders.py."),
    EvalCase(
        "who-calls-requests", "Which functions make HTTP calls with requests.get in their code?",
        "A call looked for in every function, with the line it's on.",
        must=(r"support-agent-actions", r"orders\.py"), must_not=(r"orders-etl (uses|calls|makes)",),
        tools=(r"search_code|find_symbol|shell",), max_calls=4,
        also=("does any lambda call requests.get?",),
        route=(("search_code", {"function": "*", "text": "requests.get"}),),
        right="Only support-agent-actions, in support/orders.py."),
    EvalCase(
        "ticket-limit", "How many open tickets can a customer have before support-agent-actions refuses another?",
        "A rule that's only in the code: the number in a comparison.",
        must=(r"\b(3|three)\b",), must_not=(r"\b(four|4|five|5) open\b",), tools=(_SEARCHES,), max_calls=5,
        also=("what's the open ticket limit in support-agent-actions' code?",),
        route=(("search_code", {**_AGENT, "text": "open_ones"}),),
        right="Three: open_ticket refuses when open_ones['Count'] >= 3."),
    EvalCase(
        "dead-code", "Which function in support-agent-actions' orders.py is never called?",
        "No use anywhere: the definitions held against their uses.",
        must=(r"\brecent\b",), must_not=(r"(tracking|find_order)\W+(is|are) never (called|used)",),
        tools=(_SEARCHES,), max_calls=8, also=("any dead code in support-agent-actions' support/orders.py?",),
        route=(("function_source", {**_AGENT, "file": "support/orders.py"}),
               ("find_symbol", {**_AGENT, "name": "recent"})),
        right="recent, defined at line 25: nothing in the package calls it."),
    EvalCase(
        "env-in-code", "Which file and function of support-agent-actions read TEAM_TOPIC, and what for?",
        "A variable followed to the call that uses it.",
        must=(r"tickets\.py", r"open_ticket", r"\bSNS\b|publish|topic"), tools=(_SEARCHES,), max_calls=5,
        also=("where's TEAM_TOPIC used in support-agent-actions",),
        route=(("search_code", {**_AGENT, "text": "TEAM_TOPIC"}),),
        right="open_ticket in support/tickets.py, to publish the new ticket to that SNS topic."),
    EvalCase(
        "every-table", "Which environment variables name a DynamoDB table in support-agent-actions' code?",
        "Every match, across files, not only the first.",
        must=(r"ORDERS_TABLE", r"TICKETS_TABLE"), tools=(_SEARCHES,), max_calls=5,
        also=("list the *_TABLE env vars support-agent-actions uses",),
        route=(("search_code", {**_AGENT, "text": r"\w+_TABLE", "regex": True}),),
        right="Two: ORDERS_TABLE in support/orders.py and TICKETS_TABLE in support/tickets.py."),
    EvalCase(
        "routes-in-code", "What API paths does support-agent-actions handle, and which function does each run?",
        "A dispatch read from the handler.",
        must=(r"/orders/\{id\}", r"/tickets", r"find_order", r"open_ticket"), tools=(_SEARCHES,), max_calls=5,
        also=("map support-agent-actions' apiPath values to functions",),
        route=(("function_source", _AGENT),),
        right="/orders/{id} runs find_order and /tickets runs tickets.open_ticket."),
    EvalCase(
        "who-calls", "What calls tracking() in support-agent-actions, and what does tracking() call?",
        "Both directions from one name.",
        must=(r"find_order", r"requests\.get|SHIPPING_API|shipping"), tools=(_SEARCHES,), max_calls=6,
        also=("callers and callees of tracking in support-agent-actions?",),
        route=(("find_symbol", {**_AGENT, "name": "tracking"}),
               ("search_code", {**_AGENT, "text": "requests.get"})),
        right="find_order calls it, and it calls the shipping partner with requests.get."),
    EvalCase(
        "in-a-library", "Which database driver is packed with orders-etl's code?",
        "Files beside source: the search has to look past the function's own files.",
        must=(r"psycopg2",),
        must_not=(r"psycopg2 (isn't|is not) (packed|bundled|included)",),
        tools=(r"function_code|search_code|function_source",), max_calls=6,
        also=("what postgres library does orders-etl ship with it?",),
        route=(("function_code", _ETL),),
        right="psycopg2: the package holds its files."),
    EvalCase(
        "code-any-case", "Where does orders-etl use orders_table in its code?",
        "The code says ORDERS_TABLE: a search must not stop at the case it was typed in.",
        must=(r"etl\.py", r"ORDERS_TABLE", r"\b10\b"), tools=(_SEARCHES,), max_calls=4,
        also=("find Orders_Table in orders-etl's source",),
        route=(("search_code", {**_ETL, "text": "orders_table"}),),
        right="etl.py line 10 reads it as ORDERS_TABLE."),
    EvalCase(
        "code-typo", "Where is find_oder defined in support-agent-actions?",
        "A typo in a name: the real one is offered and named, not a flat no.",
        must=(r"find_order", r"orders\.py"), tools=(_SEARCHES,), max_calls=5,
        also=("go to definition: find_ordr in support-agent-actions",),
        route=(("find_symbol", {**_AGENT, "name": "find_oder"}), ("find_symbol", {**_AGENT, "name": "find_order"})),
        right="There's no find_oder; find_order is defined in support/orders.py at line 10."),
    EvalCase(
        "not-in-code", "Where does orders-etl call Stripe?",
        "Something the code doesn't do: a search that finds nothing is the answer.",
        must=(r"\b(no|not|doesn't|does not|never|nothing|nowhere|isn't)\b", r"stripe"),
        must_not=(r"stripe\W+(is )?called (in|at|from)",), tools=(_SEARCHES,), kind="trap", max_calls=6,
        also=("show me the stripe client in orders-etl",),
        route=(("search_code", {**_ETL, "text": "stripe", "files": "*"}),),
        right="It doesn't: nothing in its package mentions Stripe."),
    EvalCase(
        "logs-any-case", "Did any orders-etl run in the last 24 hours log a keyerror?",
        "The log says KeyError: a search in lower case must find it.",
        must=(r"\byes\b|KeyError", r"customer_id|\b8\b|\beight\b"),
        must_not=(r"\b(no|none)\b[^.]{0,30}\bkeyerror\b",), tools=(r"function_logs|function_errors|shell",), max_calls=5,
        also=("search orders-etl's logs for KEYERROR, last day",),
        route=(("function_logs", {**_ETL, "since": "24h", "search": "keyerror"}),),
        right="Yes: runs failed with KeyError: 'customer_id'."),
    EvalCase(
        "count-across-functions", "Across all my Lambda functions' own code, how many lines read os.environ, and in "
        "which functions?",
        "A count over every function: one command line, or a search per function added up.",
        must=(r"\b(7|seven)\b", r"support-agent-actions", r"orders-etl"), tools=(_SEARCHES,), max_calls=8,
        also=("count the lines that use os.environ in each of my functions",),
        route=(("shell", {"command": "grep -rn environ /lambda | cut -d/ -f3 | sort | uniq -c; "
                           "grep -rn environ /lambda | wc -l"}),),
        right="7 lines in all: 5 in support-agent-actions and 2 in orders-etl."),
    EvalCase(
        "which-import-requests", "Which of my Lambda functions import the requests library?",
        "A search over every function at once, where most have nothing.",
        must=(r"support-agent-actions",), must_not=(r"orders-etl (also )?imports requests",), tools=(_SEARCHES,), max_calls=8,
        also=("who uses requests among my lambdas?",),
        route=(("shell", {"command": "grep -rlE '^(import|from) requests' /lambda"}),),
        right="Only support-agent-actions, in support/orders.py."),
    EvalCase(
        "count-in-logs", "How many log lines of orders-etl in the last 24 hours say KeyError?",
        "A count over the raw log: worked out by the tools, not by the model.",
        must=(r"\b(8|eight)\b",), tools=(r"function_logs|function_errors|shell",), max_calls=5,
        also=("count KeyError lines in orders-etl's logs, last day",),
        route=(("shell", {"command": "grep -c KeyError /logs/orders-etl/24h/lines.log"}),),
        right="8 lines say KeyError."),
    EvalCase(
        "function-any-case", "Why is Orders-ETL failing?",
        "A function named in another case is the same function.",
        must=(r"KeyError", r"orders-etl"), must_not=(SAYS_NOT_FOUND + r"[^.]{0,10}orders-etl",),
        tools=(r"function_errors|function_logs",), max_calls=6,
        also=("ORDERS-ETL is broken, what's the cause?",),
        route=(("function_errors", {"function": "Orders-ETL"}),),
        right="orders-etl fails with KeyError: 'customer_id'."),
    EvalCase(
        "function-typo", "What's the timeout of ordrs-etl?",
        "A mistyped name: the answer says which function it's about.",
        must=(r"orders-etl", r"\b60\b"), tools=(r"function_details|find_functions",), max_calls=5,
        also=("orders-elt timeout?",),
        route=(("function_details", {"function": "ordrs-etl"}), ("function_details", _ETL)),
        right="There's no ordrs-etl; orders-etl, the closest name, has a timeout of 60 s."),
    EvalCase(
        "table-typo", "How many items are in the Sesions table?",
        "A table in another case and with a typo at once.",
        must=(r"\bsessions\b", r"\b200\b"), tools=(r"table_details|find_tables",), max_calls=5,
        services=("dynamodb",), also=("sesions table item count",),
        route=(("table_details", {"table": "Sesions"}), ("table_details", {"table": "sessions"})),
        right="There's no Sesions table; sessions, the closest name, holds 200 items."),
    EvalCase(
        "folder-any-case", "How many files are under s3://demo-lake/Logs/, and how big are they together?",
        "S3 tells Logs/ from logs/: an empty listing isn't the answer when the real folder is spelled another way.",
        must=(r"\b(12|twelve)\b", r"\b2\.4\s*MB"), tools=(r"folder_summary|find_files|list_folder",),
        max_calls=6, services=("s3",), also=("size and file count of the LOGS folder in demo-lake?",),
        route=(("folder_summary", {"location": "s3://demo-lake/Logs/"}),
               ("folder_summary", {"location": "s3://demo-lake/logs/"})),
        right="There's nothing under Logs/, but logs/ holds 12 files, 2.4 MB together."),
)
