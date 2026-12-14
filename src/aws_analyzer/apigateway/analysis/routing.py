"""
An API's routes for its page's Routes tab, pure: each route with who may call it and where it goes in a sentence and
the command that calls it (`route_cards`), the authorizers with the routes each guards (`guards`), the tab's verdict
(`routes_verdict`), its findings and the checks it passed.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _duration, _plural
from ..helpers import AUTH_LABELS
from ..models import Api, ApiReport, Route, RouteNumbers
from .findings import _waits_ms, backend_timeout_findings, open_route_findings, route_findings
from .overview import RouteLine
from .try_it import curl_lines

KIND_WORDS = {
    "Lambda": "runs the Lambda function {name}",
    "HTTP": "passes the request on to {name}",
    "AWS service": "calls {name} directly",
    "mock": "answers itself with a fixed response",
    "VPC link": "passes the request through a VPC link to {name}",
}


@dataclass
class RouteCard:
    """
    One route as the Routes tab draws it: its line (who may call it, its numbers and tone, from the overview), what
    sort of backend it calls and its name, how long API Gateway waits, the authorizer's name and whether it asks for
    an API key, what it does in a sentence and the command that calls it.
    """

    line: RouteLine
    backend_kind: str
    backend_name: str
    authorizer: str
    api_key: bool
    sentence: str
    command: str


@dataclass
class Guard:
    """
    One way the API lets callers in: an authorizer, IAM, an API key or nothing, with what it reads the caller's
    identity from and the routes it guards.
    """

    label: str
    kind: str
    reads: str
    function: str
    issuer: str
    routes: list[str] = field(default_factory=list)
    is_open: bool = False


@dataclass
class RoutesVerdict:
    """
    The tab's answer in one sentence, the facts behind it and its tone.
    """

    headline: str
    detail: str
    tone: str


def _backend_kind_and_name(route: Route) -> tuple[str, str]:
    integration = route.integration
    if integration is None:
        return "none", "nothing"
    if integration.function:
        return "Lambda", integration.function
    return integration.kind, integration.target


def _who(route: Route) -> str:
    if route.is_open:
        return "Anyone with the URL can call it"
    if route.auth_type == "NONE" and not route.api_key_required:
        return "It needs no sign-in"
    if route.authorizer is not None:
        who = f"Callers signed in through {route.authorizer.label}"
    elif route.auth_type == "AWS_IAM":
        who = "Callers with AWS credentials allowed to invoke it"
    else:
        who = f"Callers passing {AUTH_LABELS.get(route.auth_type, route.auth_type)}"
    return f"{who}{' and an API key' if route.api_key_required else ''} can call it"


def route_sentence(api: Api, route: Route) -> str:
    """
    What a route does, in a sentence: who may call it, what it reaches, and how long API Gateway waits.
    """
    kind, name = _backend_kind_and_name(route)
    reaches = KIND_WORDS.get(kind, "goes to {name}").format(name=name)
    if kind in ("none", "mock"):
        return f"{_who(route)}; API Gateway {reaches if kind == 'mock' else 'has nothing behind it'}."
    return f"{_who(route)}; API Gateway {reaches} and waits {_duration(_waits_ms(api, route) / 1000)} for it."


def route_cards(api: Api, lines: list[RouteLine], stage: str | None) -> list[RouteCard]:
    """
    Each route as the Routes tab draws it (see RouteCard), in the order of `lines` (the failing first).
    """
    cards = []
    for line in lines:
        route = api.route(line.key)
        if route is None:
            continue
        kind, name = _backend_kind_and_name(route)
        authorizer = route.authorizer.name if route.authorizer is not None else ""
        cards.append(RouteCard(line, kind, name, authorizer, route.api_key_required, route_sentence(api, route),
                               curl_lines(api, route, stage)))
    return cards


def _guard_of(route: Route) -> Guard:
    if route.authorizer is not None:
        found = route.authorizer
        kind = AUTH_LABELS.get(found.type, found.type.title())
        return Guard(found.label, kind, found.identity_source, found.function, found.issuer)
    if route.auth_type == "AWS_IAM":
        return Guard("IAM", "IAM", "the request's AWS signature", "", "")
    if route.api_key_required:
        return Guard("API key", "API key", "the x-api-key header", "", "")
    return Guard("No sign-in", "none", "", "", "", is_open=route.is_open)


def guards(api: Api) -> list[Guard]:
    """
    The ways the API lets callers in, each once with the routes it guards, the open ones last.
    """
    found: dict[str, Guard] = {}
    for route in api.routes:
        guard = _guard_of(route)
        kept = found.setdefault(guard.label, guard)
        kept.routes.append(route.key)
        kept.is_open = kept.is_open or route.is_open
    return sorted(found.values(), key=lambda guard: (guard.kind == "none", guard.label))


def routes_findings(report: ApiReport, numbers: dict[str, RouteNumbers]) -> list[tuple[str, str]]:
    """
    What's wrong with the routes: ones anyone can call, ones that fail or run out of time, and Lambda functions whose
    timeout outlasts the wait.
    """
    api = report.api
    findings = route_findings(api, numbers) + open_route_findings(api)
    return findings + backend_timeout_findings(api, report.function_timeouts)


def routes_verdict(api: Api, lines: list[RouteLine]) -> RoutesVerdict:
    """
    The Routes tab's answer: how many routes, and the worst of them: failing (bad), slow or open to anyone (warn).
    """
    if not api.routes:
        return RoutesVerdict(f"{api.name} has no routes", "Nothing can be called on it yet.", "")
    failing = [line for line in lines if line.tone == "bad"]
    flagged = [line for line in lines if line.tone == "warn"]
    count = _plural(len(api.routes), "route")
    if failing:
        names = ", ".join(line.key for line in failing)
        return RoutesVerdict(f"{count}, and {names} {'is' if len(failing) == 1 else 'are'} failing",
                             f"{failing[0].key}: {failing[0].why}.", "bad")
    if flagged:
        reasons = "; ".join(f"{line.key} {line.why}" for line in flagged)
        return RoutesVerdict(f"{count}, {len(flagged):,} worth a look", f"{reasons}.", "warn")
    kinds = sorted({_backend_kind_and_name(route)[0] for route in api.routes})
    return RoutesVerdict(f"{count}, each guarded and answering",
                         f"They reach {_plural(len(kinds), 'kind')} of backend: {', '.join(kinds)}.", "ok")


def routes_passing(api: Api, lines: list[RouteLine]) -> list[str]:
    """
    The checks the routes passed, as short labels.
    """
    passed = []
    if api.routes and not api.open_routes:
        passed.append("No route open to anyone")
    called = [line for line in lines if line.calls]
    if called and not any(line.tone == "bad" for line in called):
        passed.append("No route failing")
    if all(route.integration is not None for route in api.routes):
        passed.append("Every route goes somewhere")
    return passed
