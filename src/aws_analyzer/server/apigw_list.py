"""
API Gateway's API list for the web page (GET /api/apigateway/apis), read in two steps as Step Functions' state
machine list is (sfn_list.py), so the list shows at once and fills in:

    list     every REST, HTTP and WebSocket API in the region, each with its stages, routes and authorizers
             (GetRestApis, GetApis, then each API's stages, routes and authorizers; APIGatewayAnalyzer.apis())
    numbers  CloudWatch's AWS/ApiGateway calls, 4xx, 5xx and times over the last DAYS whole UTC days (numbers())

Each step answers the whole list as far as it's read, each API's facts worked out again by the pure analysis in
apigateway/analysis/listing.py (listed_findings, api_status, auth_words, trend_days, cost_note, problem_rank) and
cost.py (monthly_cost), so the page only draws, sorts and filters. What's read is kept for LIST_KEPT seconds, so the
second step reads only what's new and another tab reads nothing; asking the numbers first lists the APIs first. The
list is the analyzer's region's, the one an API's page reads (api_pages.py).
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.blockjson import _prose_parts
from .._kit.errors import _error_code, _why
from .._kit.fmt import _plural, _utcnow
from .._kit.render import _split_lead
from ..apigateway.analysis import (
    api_status, auth_words, cost_note, is_untraced, leading_warning, listed_findings, monthly_cost, problem_rank,
    trend_days,
)
from ..apigateway.models import Api, ApiNumbers
from .list_windows import ListWindow, WindowReads, list_window
from .page_parts import PageFinding, page_findings

STEPS = ("list", "numbers")
DAYS = 7
LONGEST_DAYS = 30
LIST_KEPT = 300.0
_MOST_NAMED = 3


@dataclass
class ListedApi:
    """
    One API's line in the list: who it is and how it's set up, then what's read so far. `status` / `tone` / `why` are
    its pill and the few words under it, `headline` the lead of the warning it says first; the numbers are the last
    `days` days' (None until read), `trend` (calls, server errors) a UTC day, oldest first, `p95_ms` against
    `limit_ms` how close its slowest calls come to API Gateway's time limit, and `rank` its place in a "problems
    first" order (higher first). `kind` is REST, HTTP or WEBSOCKET, `kind_label` how it's said.
    """

    id: str
    name: str
    kind: str
    kind_label: str
    description: str
    created: datetime | None
    stages: list[str]
    routes: int
    open_routes: int
    auth: str
    functions: list[str]
    has_access_log: bool
    status: str
    tone: str
    why: str
    headline: str
    warnings: int
    findings: list[PageFinding]
    requests: int | None
    errors_4xx: int | None
    errors_5xx: int | None
    rate_4xx: float | None
    rate_5xx: float | None
    p95_ms: float | None
    latency_ms: float | None
    limit_ms: int
    monthly_cost: float | None
    cost_note: str
    trend: list[tuple[int, int]]
    rank: list[float]
    read_error: str = ""


@dataclass
class ListNote:
    """
    A note above the list (APIs that couldn't be read whole, CloudWatch's numbers that couldn't be read), its level and
    its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class ApiList:
    """
    The APIs in `region` as far as `steps` have read them, the notes above them, how many CloudWatch metrics the
    numbers took and what that cost (USD, at the analyzer's prices), and when it was read.
    """

    region: str
    steps: list[str]
    days: int
    until: date | None
    apis: list[ListedApi]
    notes: list[ListNote]
    metrics_read: int
    read_cost: float
    read_at: datetime
    from_memory: bool = False


def _note(level: str, message: str) -> ListNote:
    return ListNote(level, message, _prose_parts(message))


def _headline(warning: str) -> str:
    lead, _, _ = _split_lead(warning)
    return lead or warning


def _read_error(api: Api) -> str:
    if not api.errors:
        return ""
    part, code = next(iter(api.errors.items()))
    return f"its {part} couldn't be read ({code})"


@dataclass
class _Bill:
    """
    What the list knows about the region's bill: its prices and the estimated total a month, for each line's note.
    """

    prices: dict[str, float]
    total: float


def listed_api(api: Api, numbers: ApiNumbers | None, bill: _Bill) -> ListedApi:
    """
    What the list says about one API from its routes and stages and its numbers (None before they're read).
    """
    found = listed_findings(api, numbers)
    read_error = _read_error(api)
    status = api_status(api, numbers, read_error=read_error)
    warnings = sum(1 for level, _ in found if level == "warn")
    is_read = numbers is not None
    has_calls = is_read and bool(numbers.requests)
    return ListedApi(
        id=api.id, name=api.name, kind=api.kind, kind_label=api.kind_label, description=api.description,
        created=api.created, stages=[stage.name for stage in api.stages], routes=len(api.routes),
        open_routes=len(api.open_routes), auth=auth_words(api), functions=api.functions,
        has_access_log=not is_untraced(api), status=status.label, tone=status.tone, why=status.why,
        headline=_headline(leading_warning(found)), warnings=warnings, findings=page_findings(found),
        requests=numbers.requests if is_read else None, errors_4xx=numbers.errors_4xx if is_read else None,
        errors_5xx=numbers.errors_5xx if is_read else None,
        rate_4xx=numbers.rate_4xx if has_calls else None, rate_5xx=numbers.rate_5xx if has_calls else None,
        p95_ms=numbers.p95_ms if has_calls else None, latency_ms=numbers.latency_ms if has_calls else None,
        limit_ms=api.max_timeout_ms, monthly_cost=monthly_cost(api, numbers, bill.prices),
        cost_note=cost_note(api, numbers, bill.prices, total=bill.total), trend=trend_days(numbers),
        rank=list(problem_rank(status, warnings, numbers)), read_error=read_error,
    )


def _named(names: list[str]) -> str:
    shown = ", ".join(names[:_MOST_NAMED])
    rest = len(names) - _MOST_NAMED
    return f"{shown} and {rest} more" if rest > 0 else shown


def list_notes(region: str, errors: dict[str, str]) -> list[ListNote]:
    """
    The notes above the list: APIs that couldn't be read whole (named, with what's missing), and CloudWatch's numbers
    that couldn't be read.
    """
    notes = []
    unread = sorted(name for name in errors if name != "metrics")
    if unread:
        code = errors[unread[0]]
        notes.append(_note("warn", f"Couldn't read {_plural(len(unread), 'API')} in {region} whole "
                                   f"({_named(unread)}: {_why(code, 'apigateway:GET')}), so the list says less "
                                   "about them."))
    if "metrics" in errors:
        notes.append(_note("warn", f"Couldn't read CloudWatch's numbers in {region} "
                                   f"({_why(errors['metrics'], 'cloudwatch:GetMetricData')}), so calls, errors and "
                                   "costs are unknown."))
    return notes


@dataclass
class _Kept:
    """
    The region's list as far as it's read: the APIs with their routes and stages, their numbers once read, what
    couldn't be read, the steps done and when the first was.
    """

    apis: list[Api]
    errors: dict[str, str]
    steps: list[str]
    seconds_at: float
    numbers: dict[str, ApiNumbers] = field(default_factory=dict)
    metrics_read: int = 0


class ApiLister:
    """
    The API list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._reads: WindowReads[_Kept] = WindowReads(LIST_KEPT)
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False, days: int = DAYS,
             until: date | None = None) -> ApiList:
        """
        The region's APIs read up to `step` ('list' or 'numbers'), the list made first when it wasn't; refresh=True
        reads them again. The numbers cover the last `days`, or those up to the day `until`. Raises ValueError for a
        step there isn't, or too many days.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        window = list_window(days, until, most=LONGEST_DAYS)
        wanted = list(STEPS[: STEPS.index(step) + 1])
        with self._lock:
            kept = None if refresh else self._reads.fresh(window)
            is_stale = kept is None
            if kept is None:
                apis, errors = core.apis()
                kept = self._reads.keep(window, _Kept(apis, dict(errors), ["list"], time.monotonic()))
            missing = [name for name in wanted if name not in kept.steps]
            for name in missing:
                self._add(core, kept, name, window)
            from_memory = not is_stale and not missing
        return self._answer(core, kept, window, from_memory=from_memory)

    @staticmethod
    def _add(core: Any, kept: _Kept, step: str, window: ListWindow) -> None:
        if step == "numbers" and kept.apis:
            try:
                kept.numbers, kept.metrics_read = core.numbers(kept.apis, days=window.days, until=window.until)
            except ClientError as exc:
                kept.errors["metrics"] = _error_code(exc)
            except BotoCoreError as exc:
                kept.errors["metrics"] = type(exc).__name__
        kept.steps.append(step)

    @staticmethod
    def _answer(core: Any, kept: _Kept, window: ListWindow, *, from_memory: bool) -> ApiList:
        has_numbers = "numbers" in kept.steps and "metrics" not in kept.errors
        numbers = kept.numbers if has_numbers else {}
        costs = [monthly_cost(api, numbers.get(api.id), core.prices) for api in kept.apis]
        bill = _Bill(core.prices, sum(cost for cost in costs if cost))
        apis = [listed_api(api, numbers.get(api.id) if has_numbers else None, bill) for api in kept.apis]
        return ApiList(
            region=core.region, steps=list(kept.steps), days=window.days, until=window.until, apis=apis,
            notes=list_notes(core.region, kept.errors), metrics_read=kept.metrics_read,
            read_cost=kept.metrics_read * core.prices["metric_read"], read_at=_utcnow(), from_memory=from_memory,
        )

