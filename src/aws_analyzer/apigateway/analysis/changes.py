"""
What changed around an API, pure: the edits waiting to be deployed and how two stages differ (`route_changes`), and what
happened around the day its errors began: its deployments and the changes to the functions behind it (`change_events`),
held against its server errors a day (`errors_began`, `changes_verdict`). A change close to the day errors began is a
lead, not proof, and the words say so.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..._kit.days import day_end
from ..._kit.fmt import _duration, _fmt_dt, _plural
from ..models import Api, ApiNumbers, Route
from ..setup_models import ApiSetup
from .findings import SERVER_ERROR_RATE, _waits_ms
from .setup import is_same_route

ADDED, REMOVED, CHANGED = "added", "removed", "changed"
DEPLOYED, FUNCTION, ROUTE_WAITING = "deployed", "function", "waiting"
JUMP = 2.0
LOOKS_BACK = timedelta(days=2)


@dataclass
class FieldChange:
    """
    One setting of a route that differs: what it is, and its value on each side.
    """

    name: str
    before: str
    after: str


@dataclass
class RouteChange:
    """
    A route that differs between two versions of an API: added, removed or changed, the settings that differ, and what
    that means for callers.
    """

    kind: str
    route: str
    means: str
    fields: list[FieldChange] = field(default_factory=list)


@dataclass
class ChangeEvent:
    """
    Something that happened around the API: when, what kind ('deployed', 'function'), in a few words, the stages a
    deployment is live on, the function changed, and whether it's the one errors followed.
    """

    when: datetime
    kind: str
    title: str
    detail: str
    function: str = ""
    is_suspect: bool = False


@dataclass
class ErrorDay:
    """
    A UTC day's calls and server errors.
    """

    day: datetime
    calls: int
    errors: int

    @property
    def rate(self) -> float:
        return self.errors / self.calls if self.calls else 0.0


@dataclass
class ChangesVerdict:
    """
    What the changes say about the errors, in a sentence, the facts behind it, and its tone.
    """

    headline: str
    detail: str
    tone: str


def _behaviour(api: Api, route: Route) -> dict[str, str]:
    """
    What makes a route behave as it does, as text to hold against another version's.
    """
    target = route.integration.target if route.integration is not None else "nothing"
    return {"Sign-in": route.auth, "Backend": target, "Time limit": _duration(_waits_ms(api, route) / 1000),
            "Checks the request": "yes" if route.validator else "no", "Scopes": ", ".join(sorted(route.scopes)) or "none"}


_MEANS = {
    "Sign-in": "Callers will need {after} instead of {before}: warn them first.",
    "Backend": "Calls will go to {after} instead of {before}.",
    "Time limit": "API Gateway will wait {after} for its backend instead of {before}.",
    "Checks the request": "Requests that don't fit the route's rules will get a 400 before the backend sees them.",
    "Scopes": "Tokens will need {after} instead of {before}.",
}


def _changed(api: Api, before: Route, after: Route) -> RouteChange | None:
    old, new = _behaviour(api, before), _behaviour(api, after)
    fields = [FieldChange(name, old[name], new[name]) for name in old if old[name] != new[name]]
    if not fields:
        return None
    means = []
    for each in fields:
        if each.name == "Checks the request" and each.after == "no":
            means.append("Requests are no longer checked before the backend sees them.")
        else:
            means.append(_MEANS[each.name].format(before=each.before, after=each.after))
    return RouteChange(CHANGED, after.key, " ".join(means), fields)


def route_changes(api: Api, before: list[Route], after: list[Route]) -> list[RouteChange]:
    """
    How the routes differ from `before` to `after`: added, then removed, then changed, each in the routes' order.
    """
    added = [RouteChange(ADDED, route.key, "Callers get an error for it until it's there.") for route in after
             if not any(is_same_route(route, each) for each in before)]
    removed = [RouteChange(REMOVED, route.key, "Callers who still use it will get an error.") for route in before
               if not any(is_same_route(route, each) for each in after)]
    changed = []
    for route in after:
        same = next((each for each in before if is_same_route(route, each)), None)
        found = _changed(api, same, route) if same is not None else None
        if found is not None:
            changed.append(found)
    return [*added, *removed, *changed]


def waiting_changes(setup: ApiSetup) -> list[RouteChange]:
    """
    The edits made to the API since its stage was deployed; [] when what the stage serves isn't known.
    """
    if setup.deployed is None or setup.is_always_live:
        return []
    return route_changes(setup.api, setup.deployed, setup.api.routes)


def error_days(numbers: ApiNumbers | None, now: datetime) -> list[ErrorDay]:
    """
    CloudWatch's calls and server errors a day, the oldest first, the window's last one last.
    """
    if numbers is None:
        return []
    first = day_end(numbers.until, now) - timedelta(days=len(numbers.daily_requests))
    return [ErrorDay(first + timedelta(days=index), calls, numbers.daily_5xx[index])
            for index, calls in enumerate(numbers.daily_requests)]


def _rate(days: list[ErrorDay]) -> float:
    calls = sum(day.calls for day in days)
    return sum(day.errors for day in days) / calls if calls else 0.0


def errors_began(days: list[ErrorDay]) -> datetime | None:
    """
    The day server errors began: the first from which they stay at 1% of calls or more, and at least twice what they
    were before it; None when they never jumped, or have come down again since.
    """
    for index in range(1, len(days)):
        before, since = days[:index], days[index:]
        busy = [day for day in since if day.calls]
        is_high = bool(busy) and all(day.rate >= SERVER_ERROR_RATE for day in busy)
        has_before = any(day.calls for day in before)
        if is_high and has_before and days[index].rate >= JUMP * _rate(before) and _rate(since) >= JUMP * _rate(before):
            return days[index].day
    return None


def _deployment_events(setup: ApiSetup) -> list[ChangeEvent]:
    events = []
    for deployment in setup.deployments:
        if deployment.created is None:
            continue
        live = ", ".join(deployment.stages)
        detail = deployment.description or ("what it serves now" if live else "which stage it went to isn't kept")
        events.append(ChangeEvent(deployment.created, DEPLOYED, f"{live} deployed" if live else "A deployment", detail))
    return events


def _function_events(setup: ApiSetup) -> list[ChangeEvent]:
    events = []
    for function in setup.functions.values():
        for version, when in function.published:
            events.append(ChangeEvent(when, FUNCTION, f"{function.name} published", f"version {version}", function.name))
        if function.modified is not None:
            events.append(ChangeEvent(function.modified, FUNCTION, f"{function.name} changed", "its code or settings",
                                      function.name))
    return events


def change_events(setup: ApiSetup, since: datetime, began: datetime | None,
                  until: datetime | None = None) -> list[ChangeEvent]:
    """
    The deployments and function changes since `since` (and before `until`), the oldest first. When errors began on a
    day, the last change before that day ended (and at most LOOKS_BACK before it) is marked as the suspect.
    """
    events = [event for event in [*_deployment_events(setup), *_function_events(setup)] if event.when >= since
              and (until is None or event.when < until)]
    events.sort(key=lambda event: event.when)
    if began is not None:
        near = [event for event in events if began - LOOKS_BACK <= event.when < began + timedelta(days=1)]
        if near:
            near[-1].is_suspect = True
    return events


def _waiting_words(waiting: list[RouteChange]) -> str:
    return f"{_plural(len(waiting), 'edit')} {'is' if len(waiting) == 1 else 'are'} waiting to be deployed."


def changes_verdict(days: list[ErrorDay], events: list[ChangeEvent], began: datetime | None,
                    waiting: list[RouteChange]) -> ChangesVerdict:
    """
    What the changes say: the one errors followed (bad), errors that began with nothing changed here (bad), edits waiting
    (warn), else that nothing is out of the ordinary.
    """
    suspect = next((event for event in events if event.is_suspect), None)
    after = f" {_waiting_words(waiting)}" if waiting else ""
    if began is not None:
        rate_before = _rate([day for day in days if day.day < began])
        rate_since = _rate([day for day in days if day.day >= began])
        rose = f"Server errors went from {rate_before:.1%} to {rate_since:.1%} of calls on {began:%d %b}."
        if suspect is not None:
            return ChangesVerdict(f"Errors began right after {_happened(suspect)}",
                                  f"{rose} That's a strong lead, not proof: look at what changed in it.{after}", "bad")
        return ChangesVerdict(f"Errors began on {began:%d %b}, and nothing changed here just before",
                              f"{rose} No deployment and no function change came close to it, so look at what the backend "
                              f"depends on: a database, another service, more traffic.{after}", "bad")
    if waiting:
        return ChangesVerdict(_waiting_words(waiting).rstrip("."), "Callers don't have them yet. Read them before you deploy, "
                              "since they all go out together.", "warn")
    if not days or not any(day.calls for day in days):
        return ChangesVerdict("Nothing waits to be deployed", "And no calls to hold the changes against.", "ok")
    return ChangesVerdict("Nothing waits to be deployed, and errors haven't jumped",
                          f"Server errors are {_rate(days):.1%} of calls over {_plural(len(days), 'day')}, with no day they "
                          "began on.", "ok")


def _happened(event: ChangeEvent) -> str:
    when = _fmt_dt(event.when, zone=True)
    if event.kind == DEPLOYED:
        return f"a deployment ({when})"
    return f"{event.function} changed ({when})"
