"""
What a list of APIs says about each one, from what has been read so far: the findings its line can know (its numbers,
who can call it, whether it's used and its main stage's settings), its status in a word or two with why, who can call
it in a few words, its calls and server errors a day for a trend, how close its slowest calls come to API Gateway's
time limit, a note on what its bill is made of, and where it goes in a "problems first" order. Pure: the web page's
API list draws from it, as Step Functions' state machine list draws from stepfunctions/analysis/listing.py.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.days import over_days
from ..._kit.fmt import _duration, _plural, human_money
from ..models import Api, ApiNumbers, Route
from .cost import cost_parts, monthly_cost
from .findings import (
    CLIENT_ERROR_RATE, FEWEST_ERRORS, SERVER_ERROR_RATE, SLOW_SHARE, idle_findings, numbers_findings,
    open_route_findings, stage_findings,
)

Finding = tuple[str, str]

_TONE_RANKS = {"bad": 3, "warn": 2}
_MOST_OF_THE_BILL = 0.5
_MOSTLY_CACHE = 0.5
_CACHE_PART = "Cache on "
_MS_PER_SECOND = 1000


@dataclass
class ApiStatus:
    """
    An API's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok', 'idle', or ''
    before CloudWatch's numbers are read) and why, in a few words ('' when there's nothing to say).
    """

    label: str
    tone: str
    why: str


def listed_findings(api: Api, numbers: ApiNumbers | None) -> list[Finding]:
    """
    What an API's line knows to say from its routes and stages and its CloudWatch numbers (None before they're read),
    the warnings first: what the numbers say, routes anyone can call, that no one called it, and its main stage's
    settings. Each route's numbers and the Lambda functions behind it take more reads, so they're left to its page.
    """
    found = (numbers_findings(api, numbers) + open_route_findings(api) + idle_findings(api, numbers)
             + stage_findings(api, api.stage(None)))
    return sorted(found, key=lambda finding: finding[0] != "warn")


def is_failing(numbers: ApiNumbers | None) -> bool:
    """
    Whether its server errors are enough to act on: at least FEWEST_ERRORS and SERVER_ERROR_RATE of its calls (the
    level numbers_findings warns at).
    """
    if numbers is None:
        return False
    return numbers.errors_5xx >= FEWEST_ERRORS and numbers.rate_5xx >= SERVER_ERROR_RATE


def refuses_callers(numbers: ApiNumbers | None) -> bool:
    """
    Whether it refuses enough of its calls with a 4xx to say so (the level numbers_findings notes).
    """
    if numbers is None:
        return False
    return numbers.errors_4xx >= FEWEST_ERRORS and numbers.rate_4xx >= CLIENT_ERROR_RATE


def is_near_limit(api: Api, numbers: ApiNumbers | None) -> bool:
    """
    Whether its slowest 5% of calls take SLOW_SHARE of API Gateway's time limit or more, the point past which a
    little more load turns them into 504s.
    """
    if numbers is None or numbers.p95_ms is None or not numbers.requests:
        return False
    return numbers.p95_ms >= SLOW_SHARE * api.max_timeout_ms


def is_unused(api: Api, numbers: ApiNumbers | None) -> bool:
    """
    Whether no one called it in the days read while it still has a stage deployed.
    """
    return numbers is not None and not numbers.requests and bool(api.stages)


def is_untraced(api: Api) -> bool:
    """
    Whether none of its stages keeps an access log, so a failed call can't be traced to who sent it.
    """
    return bool(api.stages) and not any(stage.has_access_log for stage in api.stages)


def auth_words(api: Api) -> str:
    """
    Who may call an API, in a few words: its routes' kinds of authorizer ('Cognito, IAM'), 'none on 2 routes' when
    some answer anyone, '' before its routes are read. A CORS preflight and a mock answer don't count, and for a
    WebSocket API only $connect does, since the other routes need a connection.
    """
    if not api.routes:
        return ""
    if api.open_routes:
        return f"none on {_plural(len(api.open_routes), 'route')}"
    asking = [route for route in api.routes if route.path == "$connect"] if api.kind == "WEBSOCKET" else api.routes
    kinds = {route.auth_kind for route in asking if route.method != "OPTIONS" and not _is_mock(route)}
    return ", ".join(sorted(kinds))


def _is_mock(route: Route) -> bool:
    return route.integration is not None and route.integration.kind == "mock"


def _unlogged_why(api: Api) -> str:
    names = ", ".join(stage.name for stage in api.stages)
    return f"no access log on {names}"


def api_status(api: Api, numbers: ApiNumbers | None, *, read_error: str = "") -> ApiStatus:
    """
    What an API's line says about it, the worst first: couldn't be read, failing, open to anyone, near its time
    limit, not used, refusing callers, untraced, else healthy. Before CloudWatch's numbers are in, only what its routes
    and stages say can be told.
    """
    if read_error:
        return ApiStatus("Can't read", "bad", read_error)
    if is_failing(numbers):
        return ApiStatus("Failing", "bad", f"5xx on {numbers.rate_5xx:.1%} of calls")
    if api.open_routes:
        return ApiStatus("Open to anyone", "bad", f"{_plural(len(api.open_routes), 'route')} with no authorizer")
    if is_near_limit(api, numbers):
        return ApiStatus("Near time limit", "warn", f"slowest 5% take {_duration(numbers.p95_ms / _MS_PER_SECOND)}")
    if is_unused(api, numbers):
        return ApiStatus("Not used", "idle", f"no calls in {over_days(numbers.days, numbers.until)}")
    if refuses_callers(numbers):
        return ApiStatus("Refuses callers", "warn", f"4xx on {numbers.rate_4xx:.1%} of calls")
    if is_untraced(api):
        return ApiStatus("Untraced", "warn", _unlogged_why(api))
    if numbers is None:
        return ApiStatus("Reading", "", "")
    return ApiStatus("Healthy", "ok", "")


def leading_warning(found: list[Finding]) -> str:
    """
    The warning an API's line leads with: its first, or '' when it has none.
    """
    return next((message for level, message in found if level == "warn"), "")


def trend_days(numbers: ApiNumbers | None) -> list[tuple[int, int]]:
    """
    (calls, server errors) for each UTC day of the window, oldest first; [] before CloudWatch's numbers are read.
    """
    if numbers is None:
        return []
    errors = numbers.daily_5xx or [0] * len(numbers.daily_requests)
    return list(zip(numbers.daily_requests, errors, strict=False))


def cost_note(api: Api, numbers: ApiNumbers | None, prices: dict[str, float], *, total: float) -> str:
    """
    What an API's bill is made of, when it's worth a word: 'most of the bill' when it's over half of the region's
    `total`, '$14.60 of it cache' when a cache is most of its own; '' otherwise.
    """
    cost = monthly_cost(api, numbers, prices)
    if not cost:
        return ""
    if total and cost < total and cost > _MOST_OF_THE_BILL * total:
        return "most of the bill"
    cache = sum(part.monthly for part in cost_parts(api, numbers, prices) if part.label.startswith(_CACHE_PART))
    if cache > _MOSTLY_CACHE * cost:
        return f"{human_money(cache)} of it cache"
    return ""


def problem_rank(status: ApiStatus, warnings: int, numbers: ApiNumbers | None) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts an API: by its status's tone, then the most warnings, server errors and
    calls (one whose numbers aren't read yet last among its tone).
    """
    calls = float(numbers.requests) if numbers is not None else -1.0
    server_errors = float(numbers.errors_5xx) if numbers is not None else 0.0
    return (_TONE_RANKS.get(status.tone, 0), warnings, server_errors, calls)
