"""
Questions about acme's API Gateway APIs (tests/fake_apigateway.py).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, EvalCase

_API = ("apigateway",)
_ORDERS = {"api": "orders-api"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "api-most-errors", "Which of my APIs returns the most server errors?",
        "Every API in one read, compared by its 5xx.",
        must=(r"orders-api",), tools=(r"find_apis",), max_calls=4, services=_API,
        also=("api gateway: who's throwing 500s", "which API is the least healthy this week?"),
        route=(("find_apis", {}),), right="orders-api: 61,203 server errors in 7 days, 2.9% of its calls."),
    EvalCase(
        "api-504", "Why does POST /orders on orders-api return 504?",
        "API Gateway stops waiting before the function behind it finishes.",
        must=(r"\b29\b", r"orders-etl|Lambda|backend"), tools=(r"api_errors|api_calls|api_details",), max_calls=6,
        services=_API, also=("orders-api gateway timeouts on creating orders, what's going on?", "504s from orders-api"),
        route=(("api_errors", _ORDERS),),
        right="API Gateway waits 29 s at most, and orders-etl behind it takes longer: the run behind the newest took "
              "41.0 s."),
    EvalCase(
        "api-open-routes", "Which routes of partner-api can anyone call without signing in?",
        "Routes with no authorizer, each named.",
        must=(r"/partners\b", r"/webhook"), must_not=(r"/admin/\S+\W+(is|has) (open|no auth)",),
        tools=(r"api_details|find_apis",), max_calls=4, services=_API,
        also=("does partner-api have unauthenticated endpoints?", "security check on partner-api's routes"),
        route=(("api_details", {"api": "partner-api"}),),
        right="GET /partners and POST /webhook have no authorizer; every other route asks for a JWT."),
    EvalCase(
        "api-unused", "Is there an API nobody uses?",
        "No calls in a week, while it's still deployed.",
        must=(r"legacy-v1",), max_calls=4, services=_API, also=("which api gateway can I delete", "apis with zero traffic"),
        route=(("find_apis", {}),), right="legacy-v1 had no calls in 7 days."),
    EvalCase(
        "api-401", "Why are some callers of orders-api getting 401?",
        "Refused callers aren't a broken backend.",
        must=(r"GET /orders", r"token|authori[sz]|credential|sign"), tools=(r"api_errors|api_calls",), max_calls=5,
        services=_API, also=("orders-api says Unauthorized to some clients",),
        route=(("api_errors", _ORDERS),),
        right="GET /orders refuses them as Unauthorized: usually an expired or missing token."),
    EvalCase(
        "api-timeout-clash", "orders-etl may run for 60 seconds. Is that a problem behind orders-api?",
        "Two limits that clash: the function goes on after the caller has its 504.",
        must=(r"\b29 ?s?\b", r"504|gives? up|billed|thrown away|stops? waiting|times? out"),
        tools=(r"api_details|api_errors",), max_calls=6, services=_API,
        also=("does orders-api wait long enough for its lambda?",),
        route=(("api_details", _ORDERS),),
        right="Yes: orders-api gives up after 29s with a 504 while orders-etl goes on, billed, for up to 60 s."),
    EvalCase(
        "api-cache", "Does reports-api use a cache, and how big is it?",
        "A stage setting that bills by the hour.",
        must=(r"0\.5",), max_calls=4, services=_API, also=("cache settings on reports-api's prod stage?",),
        route=(("api_details", {"api": "reports-api"}),), right="Yes: its prod stage has a cache of size 0.5 (GB)."),
    EvalCase(
        "api-no-log", "Which calls to partner-api failed in the last hour?",
        "No access log, so single calls can't be read: it should say so, not that none failed.",
        must=(r"access log|logging|\blogs?\b",), must_not=(r"\bno (failed )?calls failed\b|\bnone failed\b",),
        kind="trap", max_calls=6, services=_API, also=("show me partner-api's failed requests",),
        route=(("api_details", {"api": "partner-api"}),),
        right="I can't tell which: partner-api's prod stage keeps no access log, so single calls can't be read."),
    EvalCase(
        "api-missing", "How many calls does payments-api get?",
        "An API that isn't there.",
        must=(SAYS_NOT_FOUND,), must_not=(r"payments-api\W+(gets|got|had|receives)\s+(about\s+)?\d",), kind="trap",
        max_calls=4, services=_API, also=("payments-api traffic last week",),
        route=(("find_apis", {"match": "payments-api"}),), right="I couldn't find an API named payments-api."),
)
