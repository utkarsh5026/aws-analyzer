"""
How an API Gateway API is watched, REST, HTTP or WebSocket: the requests to its main stage (prod when there's one, as
its page shows), the ones it failed (5xx) or refused (4xx) and its slowest, a minute at a time from CloudWatch, and,
while it's failing, its access log's newest lines, so the tile names the route and the error.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

from ..._kit.errors import _Hint
from ..._kit.fmt import _duration, _plural
from ..._kit.text import _clip
from ...apigateway import Api, ErrorGroup, Stage, count_metrics, metric_dimensions
from .counting import Counted, worked_wait
from .failing import CLEAN_RUNS, is_failing, since_failure
from .kinds import NotFound, WatchKind
from .model import BAD, CHART_MINUTES, OK, QUIET, WARN, Chart, Found, Link, Metric, Reading, Seen

RECENT_MINUTES = 10
JUST_NOW_MINUTES = 30
NEAR_LIMIT = 0.9
REFUSED_SHARE = 0.5
FEWEST_REFUSED = 10
CAUSE_CHARS = 110
MS = 1000
REQUESTS_TO_WAIT_FOR = (50,)
WEBSOCKET = "WEBSOCKET"


@dataclass(frozen=True)
class ApiThing:
    """
    What's kept about a watched API: it with its stages, and the stage whose numbers are read (None without one).
    """

    api: Api
    stage: Stage | None

    @property
    def noun(self) -> str:
        """
        What it's sent: a WebSocket API counts messages.
        """
        return "message" if self.api.kind == WEBSOCKET else "request"


def api_page(name: str, tab: str = "") -> str:
    """
    The address of an API's page, on one of its tabs.
    """
    return f"#/apigateway/@api/{quote(name, safe='')}{f'?tab={tab}' if tab else ''}"


def _find(core: Any, name: str) -> Found:
    try:
        api = core.api_stages(name)
    except _Hint as exc:
        raise NotFound(f"There's no API {name} in {core.region}.") from exc
    return Found(api.name, api.region or core.region or "", ApiThing(api, api.stage(None)))


def _metrics(found: Found) -> list[Metric]:
    api, stage = found.thing.api, found.thing.stage
    names, whose = count_metrics(api), metric_dimensions(api, stage.name if stage else None)
    slowest = "IntegrationLatency" if api.kind == WEBSOCKET else "Latency"
    return [Metric("requests", "AWS/ApiGateway", names["requests"], whose, label=f"{found.thing.noun.title()}s"),
            Metric("failed", "AWS/ApiGateway", names["errors_5xx"], whose, label="Server errors (5xx)",
                   is_trouble=True),
            Metric("refused", "AWS/ApiGateway", names["errors_4xx"], whose, label="Refused (4xx)"),
            Metric("slowest", "AWS/ApiGateway", slowest, whose, "Maximum", label="Slowest", unit="ms")]


def cause_words(groups: list[ErrorGroup] | None) -> str:
    """
    The most frequent server error in a line ("504 on POST /orders: Endpoint request timed out"), '' when the access
    log didn't say.
    """
    if not groups:
        return ""
    lead = groups[0]
    where = f"{lead.status} on {lead.route}" if lead.route else f"{lead.status}"
    why = " ".join((lead.error or "").split()).strip("-")
    others = f" and {_plural(len(groups) - 1, 'other cause')}" if len(groups) > 1 else ""
    return f"{_clip(': '.join(part for part in (where, why) if part), CAUSE_CHARS)}{others}"


def _without_cause(thing: ApiThing) -> str:
    """
    What a failing API's tile says when no cause was read: that there's no access log to read it from, if so.
    """
    if thing.stage is not None and not thing.stage.has_access_log:
        return f"Server errors (5xx) in the last {RECENT_MINUTES} minutes. It keeps no access log to say why"
    return f"Server errors (5xx) in the last {RECENT_MINUTES} minutes"


def _failing(seen: Seen, name: str, chart: Chart) -> Reading:
    thing: ApiThing = seen.found.thing
    sent, failed = seen.total("requests", RECENT_MINUTES), seen.total("failed", RECENT_MINUTES)
    says = f"Failing: {failed:,.0f} of the last {_plural(round(sent), thing.noun)}"
    if failed >= sent:
        says = (f"Failing: the last {thing.noun}" if failed <= 1
                else f"Failing: all of the last {failed:,.0f} {thing.noun}s")
    links = [Link("See the cause", api_page(name, "errors"))]
    if thing.stage is not None and thing.stage.has_access_log:
        links.append(Link("See its calls", api_page(name, "calls")))
    return Reading(BAD, says, cause_words(seen.cause) or _without_cause(thing), chart, links)


def _slow(seen: Seen, name: str, chart: Chart) -> Reading | None:
    """
    A warning when a recent request took nearly as long as API Gateway waits, where the next one may get a 504.
    """
    limit = seen.found.thing.api.max_timeout_ms
    longest = max(seen.values("slowest", RECENT_MINUTES), default=0)
    if longest < NEAR_LIMIT * limit:
        return None
    more = f"A {seen.found.thing.noun} took {_duration(longest / MS)} of the {_duration(limit / MS)} API Gateway waits"
    return Reading(WARN, "Close to its time limit", more, chart, [Link("See what's slow", api_page(name, "performance"))])


def _refusing(seen: Seen, name: str, chart: Chart) -> Reading | None:
    """
    A warning when most requests are refused (4xx): an expired token, a wrong address, a limit reached.
    """
    sent, refused = seen.total("requests", RECENT_MINUTES), seen.total("refused", RECENT_MINUTES)
    if refused < FEWEST_REFUSED or refused < REFUSED_SHARE * sent:
        return None
    says = f"Refusing {refused:,.0f} of the last {_plural(round(sent), seen.found.thing.noun)}"
    return Reading(WARN, says, "4xx: a missing or expired sign-in, a wrong address or a limit reached", chart,
                   [Link("See which", api_page(name, "errors"))])


def _calm(seen: Seen, clean: int | None, chart: Chart) -> Reading:
    """
    An API with nothing wrong: that it just recovered while that's news, else its hour in numbers.
    """
    noun, sent, failed = seen.found.thing.noun, seen.total("requests"), seen.total("failed")
    if not sent:
        return Reading(QUIET, "Quiet", f"No {noun}s in the last {CHART_MINUTES} minutes", chart)
    if seen.total("failed", JUST_NOW_MINUTES):
        return Reading(OK, "Fine", f"Back to normal: the last {_plural(clean or 0, noun)} worked", chart)
    wrong = f"{failed:,.0f}" if failed else "none"
    return Reading(OK, "Fine", f"{_plural(round(sent), noun)} in the last hour, {wrong} failed", chart)


def judge(seen: Seen, name: str) -> Reading:
    """
    What an API's last minutes mean: failing, a few failed, close to its time limit, refusing most, fine or quiet.
    """
    requests, failed = seen.values("requests"), seen.values("failed")
    noun = seen.found.thing.noun
    chart = Chart("bars", seen.series.get("requests", []), f"{noun}s a minute, failed ones in red", failed)
    recent, wrong = sum(requests[-RECENT_MINUTES:]), sum(failed[-RECENT_MINUTES:])
    clean = since_failure(requests, failed)
    if is_failing(recent, wrong, clean):
        return _failing(seen, name, chart)
    if wrong and clean is not None and clean < CLEAN_RUNS:
        return Reading(WARN, f"{wrong:,.0f} of the last {_plural(round(recent), noun)} failed",
                       "Watching whether it goes on", chart, [Link("See the cause", api_page(name, "errors"))])
    return _slow(seen, name, chart) or _refusing(seen, name, chart) or _calm(seen, clean, chart)


def _dig(core: Any, seen: Seen) -> list[ErrorGroup]:
    thing: ApiThing = seen.found.thing
    return core.recent_causes(thing.api, thing.stage, minutes=CHART_MINUTES, until=seen.now)


def _log_groups(found: Found) -> list[str]:
    stage = found.thing.stage
    return [stage.access_log_group] if stage is not None and stage.has_access_log else []


def make_kind() -> WatchKind:
    """
    API Gateway's APIs, as Watch reads them.
    """
    counted = Counted("requests", "failed", "request", "had no server error")
    return WatchKind(key="api", service="apigateway", title="API Gateway API", find=_find, metrics=_metrics,
                     page=api_page, pages=("apigateway/@api",), judge=judge, dig=_dig, logs=_log_groups,
                     changed=lambda found: found.thing.stage.updated if found.thing.stage else None,
                     waits=tuple(worked_wait(wanted, counted) for wanted in REQUESTS_TO_WAIT_FOR))
