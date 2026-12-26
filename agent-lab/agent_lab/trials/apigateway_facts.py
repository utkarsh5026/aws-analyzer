"""
API Gateway's facts for a trial: every REST, HTTP and WebSocket API in the region with its numbers from CloudWatch, then
a closer look at the few that make the best questions (failing, open to anyone, busiest, and one nobody calls): its
routes, who may call each and what answers, its stage's settings, which calls fail and the Lambda run behind them. Read
straight from APIGatewayAnalyzer, not through the agent's tools, so a tool that summarizes something wrongly shows up as
a wrong answer. Of a call only its route, status, error and times are kept, never who sent it.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Iterable
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from aws_analyzer._kit.fmt import _plural, human_money
from aws_analyzer._kit.text import _clip
from aws_analyzer.agent.results import hide_secrets, share_pct
from aws_analyzer.agent.toolkits.apigateway_tools import _apigw_module
from aws_analyzer.agent.toolkits.lambda_tools import code_locations

from .facts import ABOUT_ALL, NAMES_LISTED, Fact, FactSheet, Subject, Tell, listed, minute, say_nothing
from .reading import Found, region_fact, took

if TYPE_CHECKING:
    from aws_analyzer.apigateway import (Api, ApiNumbers, APIGatewayAnalyzer, ApiReport, CallPage, ErrorGroup,
                                         ErrorReport, Overview, Route, RouteNumbers, Stage)

APIS = Subject("API", "APIs", "the whole region", "region.apis",
               "Asks why its calls fail, on which route, or what is behind a status code its callers get, the way someone "
               "who has just noticed it would.")
LOOKED_AT = 8
DAYS = 7
HOURS = 24
LINES_READ = 5_000
_CAUSES = 4
_WARNINGS = 4
_ROUTES_SHOWN = 30
_ERROR_SHOWN = 200
_COUNTED = f"By CloudWatch, over the last {DAYS} UTC days, today included"
_LAMBDA_REQUEST_ID = "$context.integration.requestId"
_A_SECOND_MS = 1000

Counted = list[tuple["Api", "ApiNumbers"]]


def _fact(api: Api, key: str, says: str, *, moves: bool = False) -> Fact:
    return Fact(f"{'_'.join(api.name.split())}.{key}", api.name, says, moves)


def _share(part: int, whole: int) -> str:
    """
    '2.9%'; '0.0%' of nothing.
    """
    return f"{share_pct(part, whole) or 0.0}%"


def _said(error: str) -> str:
    """
    An error's words on one line, cut short, with anything that looks like a secret hidden.
    """
    return hide_secrets(_clip(" ".join(error.split()), _ERROR_SHOWN))


def _time(ms: float) -> str:
    """
    How long a call took, both ways an answer may put it: '24.4 seconds (24,400 ms)', '96 ms'.
    """
    exact = f"{ms:,.1f}".removesuffix(".0") + " ms"
    return exact if ms < _A_SECOND_MS else f"{took(ms / _A_SECOND_MS)} ({exact})"


# ================================================================ the region


def _calls_words(numbers: ApiNumbers) -> str:
    """
    An API's calls and how many went wrong, on whose side.
    """
    return (f"{numbers.requests:,} calls, {numbers.errors_5xx:,} of them with a server error "
            f"(5xx, {_share(numbers.errors_5xx, numbers.requests)}) and {numbers.errors_4xx:,} refused as the "
            f"caller's mistake (4xx, {_share(numbers.errors_4xx, numbers.requests)})")


def _counted_once(overview: Overview) -> Counted:
    """
    Each API with its numbers, the REST APIs that share a name once: CloudWatch counts those together, by their name.
    """
    module = _apigw_module()
    counted = {tuple(sorted(module.metric_dimensions(api, None).items())): (api, overview.numbers[api.id])
               for api in overview.apis if api.id in overview.numbers}
    return list(counted.values())


def _ranked(counted: Counted, amount: Callable[[ApiNumbers], float | None]) -> Counted:
    """
    The APIs that have any of it, the most first.
    """
    return sorted((pair for pair in counted if amount(pair[1])), key=lambda pair: -(amount(pair[1]) or 0))


def _count_facts(overview: Overview, prices: dict[str, float]) -> list[Fact]:
    """
    What CloudWatch counted for the region's APIs, each ranking worked out from all of them.
    """
    counted = _counted_once(overview)
    if not counted:
        return []
    calls = sum(numbers.requests for _, numbers in counted)
    failed = sum(numbers.errors_5xx for _, numbers in counted)
    failing = _ranked(counted, lambda numbers: numbers.errors_5xx)
    return [
        Fact("region.totals_7d", ABOUT_ALL, f"{_COUNTED}, {calls:,} calls came in and {failed:,} got a server error (5xx), "
                                            "over all the APIs (a WebSocket API's messages counted as its calls).", moves=True),
        region_fact("server_errors_7d", [
            f"{api.name}: {numbers.errors_5xx:,} of {numbers.requests:,} calls got a server error "
            f"({_share(numbers.errors_5xx, numbers.requests)})" for api, numbers in failing],
            f"{_COUNTED}, server errors (5xx), most first", f"{_COUNTED}, no call got a server error.", moves=True),
        *_share_facts(counted),
        region_fact("busiest_7d", [f"{api.name} ({numbers.requests:,} calls)" for api, numbers
                                   in _ranked(counted, lambda numbers: numbers.requests)],
                    f"{_COUNTED}, called most often first", f"{_COUNTED}, no API was called.", moves=True),
        region_fact("not_called_7d", [api.name for api, numbers in counted if not numbers.requests],
                    f"{_COUNTED}, not called at all", f"{_COUNTED}, every API was called at least once.", moves=True),
        *_cost_facts(counted, prices)]


def _share_facts(counted: Counted) -> list[Fact]:
    """
    The APIs compared by a share or a time, when at least two have one.
    """
    comparisons: tuple[tuple[str, str, Callable[[ApiNumbers], float | None], Callable[[ApiNumbers], str]], ...] = (
        ("failing_share_7d", "the share of calls that got a server error (5xx), largest first",
         lambda numbers: numbers.rate_5xx, lambda numbers: _share(numbers.errors_5xx, numbers.requests)),
        ("refused_share_7d", "the share of calls refused as the caller's mistake (4xx), largest first",
         lambda numbers: numbers.rate_4xx, lambda numbers: _share(numbers.errors_4xx, numbers.requests)),
        ("slowest_7d", "the time 5% of calls take or go over (the 95th percentile), longest first",
         lambda numbers: numbers.p95_ms, lambda numbers: _time(numbers.p95_ms or 0)))
    facts = []
    for key, what, amount, words in comparisons:
        rows = [f"{api.name} ({words(numbers)})" for api, numbers in _ranked(counted, amount)]
        if len(rows) > 1:
            facts.append(Fact(f"region.{key}", ABOUT_ALL, f"{_COUNTED}, {what}: {listed(rows)}.", moves=True))
    return facts


def _cost_facts(counted: Counted, prices: dict[str, float]) -> list[Fact]:
    """
    What the APIs cost, compared. Nothing when an API's stages couldn't be read: a cache on one is part of its bill.
    """
    if any("stages" in api.errors for api, _ in counted):
        return []
    costs = [(api.name, _apigw_module().monthly_cost(api, numbers, prices) or 0) for api, numbers in counted]
    rows = [f"{name} ({human_money(cost)})" for name, cost in sorted(costs, key=lambda pair: -pair[1]) if cost]
    if not rows:
        return []
    return [Fact("region.costs", ABOUT_ALL, "What each API costs a month at this pace, estimated, dearest first: "
                                            f"{listed(rows)}.", moves=True)]


def _setup_comparisons(apis: list[Api]) -> list[Fact]:
    """
    What the region's APIs have in common, compared. Nothing when one couldn't be read: a list that leaves one out would
    mark a right answer wrong.
    """
    if any(api.errors for api in apis):
        return []
    open_apis = [f"{api.name} ({', '.join(route.key for route in api.open_routes[:_CAUSES])})" for api in apis if api.open_routes]
    dark = [api.name for api in apis if api.stages and not any(stage.has_access_log for stage in api.stages)]
    unlimited = [api.name for api in apis if api.stages and not _main_stage(api).is_throttled]
    callers: dict[str, list[str]] = {}
    for api in apis:
        for function in api.functions:
            callers.setdefault(function, []).append(api.name)
    shared = [f"{function} (by {' and '.join(names)})" for function, names in sorted(callers.items()) if len(names) > 1]
    return [
        region_fact("open", open_apis, "APIs with a route anyone can call, no authorizer or API key needed",
                    "No API has a route anyone can call without an authorizer or an API key."),
        region_fact("no_access_log", dark, "APIs that keep no access log on any stage, so a failed call can't be traced",
                    "Every API keeps an access log on at least one stage."),
        region_fact("no_limit", unlimited, "APIs whose main stage has no request limit of its own",
                    "Every API's main stage has a request limit of its own."),
        region_fact("shared_functions", shared, "Lambda functions more than one API calls",
                    "No Lambda function is called by more than one API.")]


def _region_facts(overview: Overview, prices: dict[str, float]) -> list[Fact]:
    names = Counter(api.name for api in overview.apis)
    kinds: dict[str, list[str]] = {}
    for api in overview.apis:
        kinds.setdefault(api.kind_label, []).append(api.name)
    said = [name if count == 1 else f"{name} ({count} of that name)" for name, count in sorted(names.items())]
    by_kind = "; ".join(f"{kind}: {', '.join(sorted(each))}" for kind, each in sorted(kinds.items()))
    return [Fact("region.apis", ABOUT_ALL, f"{overview.region} has {_plural(len(overview.apis), 'API')}: "
                                            f"{', '.join(said[:NAMES_LISTED])}."),
            Fact("region.kinds", ABOUT_ALL, f"The APIs by kind. {by_kind}."),
            *_count_facts(overview, prices), *_setup_comparisons(overview.apis)]


def _worth_a_look(overview: Overview, most: int) -> list[Api]:
    """
    The APIs that make the best questions: up to half failing (the largest share of server errors first), one anyone can
    call, one nobody does, then the busiest. An API whose name another one has is left out: a question couldn't say which.
    """
    names = Counter(api.name for api in overview.apis)
    known = [api for api in overview.apis if names[api.name] == 1 and not api.errors]
    numbers = {api.id: overview.numbers[api.id] for api in known if api.id in overview.numbers}

    failing = sorted((api for api in known if api.id in numbers and numbers[api.id].errors_5xx),
                     key=lambda api: -numbers[api.id].rate_5xx)
    is_open = [api for api in known if api.open_routes]
    idle = [api for api in known if api.id in numbers and not numbers[api.id].requests]
    busiest = sorted(known, key=lambda api: -(numbers[api.id].requests if api.id in numbers else 0))
    picked = {api.id: api for api in [*failing[:most - most // 2], *is_open[:1], *idle[:1], *busiest]}
    return list(picked.values())[:most]


# ================================================================ how one is set up


def _main_stage(api: Api) -> Stage:
    """
    The stage questions about an API mean when they name none. Only for an API that has one.
    """
    return api.stage(None) or api.stages[0]


def _backend_words(route: Route) -> str:
    """
    What answers a route: 'the Lambda function orders-etl', 'https://hooks.acme.io/in', 'a canned answer'.
    """
    backend = route.integration
    if backend is None:
        return "nothing yet"
    if backend.function:
        return f"the Lambda function {backend.function}"
    return "a canned answer (a mock)" if backend.type == "MOCK" else backend.target


def _routes_fact(api: Api) -> Fact:
    rows = [f"{route.key} (goes to {_backend_words(route)}; authorization: {route.auth})" for route in api.routes]
    more = f" and {len(rows) - _ROUTES_SHOWN} more" if len(rows) > _ROUTES_SHOWN else ""
    return _fact(api, "routes", f"{api.name} has {_plural(len(rows), 'route')}: {', '.join(rows[:_ROUTES_SHOWN])}{more}.")


def _open_fact(api: Api) -> Fact:
    """
    Which routes anyone can call, and which have no authorizer either but give nothing away.
    """
    is_open = [route.key for route in api.open_routes]
    harmless = [route.key for route in api.routes if route.auth == "none" and route.key not in is_open]
    why_harmless = ("they need a connection, which $connect decides on" if api.kind == "WEBSOCKET"
                    else "they reach nothing behind the API")
    besides = f" These have no authorizer either, but {why_harmless}: {listed(harmless)}." if harmless else ""
    if not is_open:
        return _fact(api, "open", f"No route of {api.name} that reaches a backend can be called by just anyone.{besides}")
    return _fact(api, "open", f"Routes of {api.name} that anyone with the URL can call, with no authorizer and no API key: "
                              f"{listed(is_open)}.{besides}")


def _waits_fact(api: Api) -> Fact:
    """
    How long API Gateway waits for what's behind an API, and the routes it waits another time for.
    """
    waits = {route.key: route.integration.timeout_ms for route in api.routes
             if route.integration is not None and route.integration.timeout_ms}
    usual = Counter(waits.values()).most_common(1)[0][0] if waits else api.max_timeout_ms
    others = [f"{key}, {_time(ms)}" for key, ms in waits.items() if ms != usual]
    besides = f" It waits another time for some routes: {listed(others)}." if others else ""
    return _fact(api, "waits", f"API Gateway waits at most {_time(usual)} for what's behind {api.name} to answer, then gives up "
                               f"with a 504.{besides}")


def _stage_facts(api: Api) -> list[Fact]:
    """
    The main stage's settings: its limits, its logs and its cache.
    """
    stage, name = _main_stage(api), api.name
    limit = (f"lets through {stage.throttle_rate:,.0f} requests a second, with bursts of up to {stage.throttle_burst or 0:,}"
             if stage.is_throttled else "has no request limit of its own, so it shares the account's with the region's other APIs")
    log = f"an access log, in {stage.access_log_group}" if stage.has_access_log else "no access log"
    facts = [_fact(api, "limit", f"{name}'s stage {stage.name} {limit}."),
             _fact(api, "logs", f"{name}'s stage {stage.name} keeps {log}. Its execution logging is "
                                f"{'off' if stage.logging == 'OFF' else f'on, at level {stage.logging}'}."),
             _fact(api, "cache", f"{name}'s stage {stage.name} has "
                                 f"{f'a cache of {stage.cache_size} GB' if stage.cache_enabled else 'no cache'}.")]
    lacking = _apigw_module().missing_fields(_apigw_module().read_format(stage.access_log_format)) if stage.has_access_log else []
    if _LAMBDA_REQUEST_ID in lacking:
        facts.append(_fact(api, "log_lacks", f"The access log of {name}'s stage {stage.name} leaves out {', '.join(lacking)}, "
                                             "so a failed call can't be followed to the Lambda run behind it."))
    return facts


def _setup_facts(api: Api) -> list[Fact]:
    """
    What an API is made of.
    """
    stages = f": {', '.join(stage.name for stage in api.stages)}" if api.stages else ""
    main = f". The main one, which a question that names none means, is {_main_stage(api).name}" if len(api.stages) > 1 else ""
    return [_fact(api, "kind", f"{api.name} is {'an' if api.kind == 'HTTP' else 'a'} {api.kind_label} API with "
                               f"{_plural(len(api.stages), 'stage')}{stages}{main}."),
            _routes_fact(api), _open_fact(api),
            _waits_fact(api), *(_stage_facts(api) if api.stages else [])]


# ================================================================ its numbers


def _both(whole: ApiNumbers, report: ApiReport, words: Callable[[ApiNumbers], str]) -> str:
    """
    What `words` says of all the API's stages together, and of the main one alone where that's something else.
    """
    said = words(whole)
    if report.stage is None or report.numbers is None or words(report.numbers) == said:
        return said
    return f"{said}, all its stages together; its stage {report.stage.name} alone: {words(report.numbers)}"


def _times_words(numbers: ApiNumbers) -> str:
    if numbers.latency_ms is None or numbers.p95_ms is None:
        return "no times kept"
    behind = f", {_time(numbers.integration_ms)} of it waiting for what's behind it" if numbers.integration_ms is not None else ""
    return f"{_time(numbers.latency_ms)} on average{behind}, and 5% of calls took {_time(numbers.p95_ms)} or longer"


def _number_facts(api: Api, whole: ApiNumbers, report: ApiReport, prices: dict[str, float]) -> list[Fact]:
    """
    CloudWatch's counts for one API, its times and its cost.
    """
    if not whole.requests:
        return [_fact(api, "calls_7d", f"{_COUNTED}, {api.name} wasn't called.", moves=True)]
    what = f"{api.name} (its messages counted as calls)" if api.kind == "WEBSOCKET" else api.name
    facts = [_fact(api, "calls_7d", f"{_COUNTED}, {what}: {_both(whole, report, _calls_words)}.", moves=True)]
    if whole.latency_ms is not None and whole.p95_ms is not None:
        facts.append(_fact(api, "times_7d", f"{_COUNTED}, a call to {api.name} took {_both(whole, report, _times_words)}.",
                           moves=True))
    if whole.connections:
        facts.append(_fact(api, "connections_7d", f"{_COUNTED}, {whole.connections:,} connections to {api.name} were opened.",
                           moves=True))
    cost = _apigw_module().monthly_cost(api, whole, prices)
    if cost:
        facts.append(_fact(api, "cost", f"{api.name} costs an estimated {human_money(cost)} a month.", moves=True))
    return facts


def _route_number_facts(report: ApiReport) -> list[Fact]:
    """
    The main stage's routes compared, when it keeps numbers for each.
    """
    counted = [(key, numbers) for key, numbers in report.route_numbers.items() if numbers.calls]
    if len(counted) < 2 or report.stage is None:
        return []
    comparisons: tuple[tuple[str, str, Callable[[RouteNumbers], float | None], Callable[[RouteNumbers], str]], ...] = (
        ("routes_busiest_7d", "called most often first", lambda numbers: numbers.calls,
         lambda numbers: f"{numbers.calls:,} calls"),
        ("routes_failing_7d", "with the most server errors (5xx) first", lambda numbers: numbers.errors_5xx,
         lambda numbers: f"{numbers.errors_5xx:,}, {_share(numbers.errors_5xx, numbers.calls)} of its calls"),
        ("routes_slowest_7d", "slowest first, by the time 5% of its calls take or go over", lambda numbers: numbers.p95_ms,
         lambda numbers: _time(numbers.p95_ms or 0)))
    facts = []
    for key, order, amount, words in comparisons:
        ranked = sorted((pair for pair in counted if amount(pair[1])), key=lambda pair: -(amount(pair[1]) or 0))
        if ranked:
            rows = listed([f"{route} ({words(numbers)})" for route, numbers in ranked])
            facts.append(_fact(report.api, key, f"{_COUNTED}, the routes of {report.api.name}'s stage {report.stage.name}, "
                                                f"{order}: {rows}.", moves=True))
    return facts


def _report_facts(core: APIGatewayAnalyzer, api: Api, whole: ApiNumbers | None) -> Found:
    """
    One API's numbers and its routes', what the analyzer warns about, and the functions that outlast its patience.
    """
    module = _apigw_module()
    report = core.report(api.id, days=DAYS)
    facts = _number_facts(api, whole, report, core.prices) if whole is not None else []
    warnings = [text for level, text in module.api_findings(report, core.prices) if level == "warn"][:_WARNINGS]
    warnings += [text for _, text in module.backend_timeout_findings(api, report.function_timeouts)]
    facts += _route_number_facts(report)
    facts += [_fact(api, f"warning_{number}", f"A warning about {api.name}: {hide_secrets(text)}", moves=True)
              for number, text in enumerate(warnings, 1)]
    unread = {"metrics": f"{api.name}'s stage in CloudWatch", "functions": f"the timeouts of functions {api.name} calls"}
    return Found(facts, problems=[f"{unread.get(section, section)}: {code}" for section, code in report.errors.items()])


# ================================================================ which calls fail


def _held_words(page: CallPage) -> str:
    """
    How much of the last day the access log's lines cover.
    """
    if not page.truncated or not page.calls:
        return f"The access log of {page.api.name} for the last {HOURS} hours records {_plural(len(page.calls), 'call')}"
    return (f"The newest {len(page.calls):,} calls in the access log of {page.api.name}, all that was read of the last {HOURS} "
            f"hours, go back to {minute(page.calls[-1].time)}")


def _failed_fact(report: ErrorReport, page: CallPage) -> Fact:
    """
    How many calls failed by the log and by CloudWatch, which seldom agree, in one sentence so either is right.
    """
    statuses = Counter(call.status for call in page.calls if call.status is not None)
    by_status = f" ({', '.join(f'{count:,} with {status}' for status, count in statuses.most_common())})" if statuses else ""
    counted = (f". CloudWatch counts {report.numbers.errors_4xx:,} calls with a 4xx and {report.numbers.errors_5xx:,} with a "
               "5xx in that time, by whole hours" if report.numbers is not None else "")
    return _fact(report.api, "failed_24h", f"{_held_words(page)}, {len(page.failed):,} of them failed{by_status}{counted}.",
                 moves=True)


def _cause_fact(report: ErrorReport, group: ErrorGroup, number: int, failed: int) -> Fact:
    """
    Calls that failed the same way: the route, what's behind it, the status and error, how many, and the newest.
    """
    route = report.api.route(group.route)
    behind = f", which goes to {_backend_words(route)}," if route is not None else ""
    said = f", \"{_said(group.error)}\"" if group.error else ""
    return _fact(report.api, f"cause_{number}", (
        f"Cause {number} of the failed calls to {report.api.name} in the last {HOURS} hours, by its access log: {group.route}"
        f"{behind} answered {_plural(group.count, 'call')} ({_share(group.count, failed)} of the failed ones) with status "
        f"{group.status}{said}; the newest at {minute(group.newest.time)}."), moves=True)


def _run_facts(core: APIGatewayAnalyzer, api: Api, group: ErrorGroup, number: int) -> list[Fact]:
    """
    The Lambda run behind a group's newest call: how long it went on, and what it raised.
    """
    run = core.lambda_run(api, group.newest)
    if not run.found or run.duration_ms is None:
        return []
    broken = [line.text for line in run.lines if line.is_error]
    frames = code_locations("\n".join(broken))
    where = f", raised at {frames[-1]['file']} line {frames[-1]['line']}" if frames else ""
    error = (f"its log says: \"{_said(broken[0].splitlines()[0])}\"{where}" if broken
             else "its log holds no error")
    return [_fact(api, f"cause_{number}_run", (
        f"Behind the newest call to {api.name} that {group.route} answered with {group.status} is a run of the Lambda function "
        f"{run.function} that went on for {_time(run.duration_ms)}, and {error}."))]


def _failure_facts(core: APIGatewayAnalyzer, api: Api) -> Found:
    """
    Which calls to an API's main stage failed in the last day, grouped, each group's newest followed into Lambda.
    """
    report = core.errors(api.id, since=f"{HOURS}h", limit=LINES_READ)
    page = report.page
    if page is None:
        return Found()
    found = Found([_failed_fact(report, page)])
    if page.unread:
        found.problems.append(f"{api.name}'s access log: {_plural(page.unread, 'line')} not in the format its stage says")
    for number, group in enumerate(report.groups[:_CAUSES], 1):
        found.facts.append(_cause_fact(report, group, number, len(page.failed)))
        found.parts.add(group.route)
        if group.newest.lambda_request:
            found.facts += _run_facts(core, api, group, number)
    return found


# ================================================================ the sheet


def _is_told_apart(name: str) -> bool:
    """
    Whether a function's name can't be mistaken for a word: 'orders-etl' and 'loadOrders', not 'reports'.
    """
    return re.search(r"[\W\d_]|[a-z][A-Z]", name) is not None


def _api_facts(core: APIGatewayAnalyzer, api: Api, whole: ApiNumbers | None) -> Found:
    """
    Everything looked up about one API. Without an access log, why a call failed can't be known.
    """
    found = Found(_setup_facts(api), {*(route.key for route in api.routes), *filter(_is_told_apart, api.functions)})
    reads: list[tuple[str, Callable[[], Found]]] = [("numbers", lambda: _report_facts(core, api, whole))]
    if api.stages and _main_stage(api).has_access_log:
        reads.append(("access log", lambda: _failure_facts(core, api)))
    elif api.stages:
        found.facts.append(_fact(api, "no_record", (
            f"{api.name}'s stage {_main_stage(api).name} keeps no access log, so which calls failed and why can't be read: only "
            "CloudWatch's counts are known.")))
    return found.add(api.name, reads)


def _unread_words(errors: dict[str, str]) -> Iterable[str]:
    for section, code in errors.items():
        yield (f"CloudWatch's numbers: {code}" if section == "metrics"
               else f"{section}'s routes or stages: {code}, so nothing compares every API's settings")


def read_apigateway_facts(core: APIGatewayAnalyzer, *, looked_at: int = LOOKED_AT, tell: Tell = say_nothing) -> FactSheet:
    """
    API Gateway's facts in the analyzer's region now. `looked_at` is how many APIs to look at closely, and `tell` hears
    what's being read. A part that can't be read is named in the sheet's problems; the list of APIs itself failing raises.
    """
    tell(f"Reading the APIs in {core.region}")
    overview = core.overview(days=DAYS)
    sheet = FactSheet(APIS, core.region, datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      names=sorted({api.name for api in overview.apis}))
    if not overview.apis:
        return sheet
    sheet.facts, sheet.problems = _region_facts(overview, core.prices), list(_unread_words(overview.errors))
    closer = _worth_a_look(overview, looked_at)
    sheet.looked_at = [api.name for api in closer]

    def look(api: Api) -> Found:
        tell(f"Reading {api.name}'s routes, and which of its calls fail")
        return _api_facts(core, api, overview.numbers.get(api.id))

    for found in core._map(look, closer):
        sheet.facts += found.facts
        sheet.parts = sorted({*sheet.parts, *filter(None, found.parts)})
        sheet.problems += found.problems
    return sheet
