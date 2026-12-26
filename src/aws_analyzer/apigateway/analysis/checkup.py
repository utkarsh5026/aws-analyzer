"""
Every route of an API taken through every gate without a call, pure: is it on the stage, who gets in, may API Gateway run
its backend, does the backend fit in the time it's given, can a web page read its errors (`checkup`). What goes wrong
has the command that fixes it. `route_way` is one route's way through the gates, from the same checks, for a call that's
only checked and never sent.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _duration, _plural
from ..models import Api, Call, Route
from ..setup_models import ApiSetup
from .findings import _waits_ms
from .gates import (
    ADDRESS, ANSWER, BACKEND, BAD, FIREWALL, GateStep, LIMITS, NOT_REACHED, OK, SIGN_IN, SKIP, UNKNOWN, WARN, gate_step,
)
from .reasons import error_answers, has_preflight
from .setup import deploy_command, error_headers_command, is_same_route, live_route, may_run, permission_command

ON_STAGE, WHO, MAY_RUN, TIME, BROWSER = "stage", "who", "backend", "time", "browser"
QUIET = ""
CONNECT = "$connect"


@dataclass
class Check:
    """
    One route at one check: how it went ('ok', 'warn', 'bad', 'unknown', or '' when it doesn't apply), in a few words,
    what that means, and the command that fixes it.
    """

    column: str
    state: str
    words: str
    about: str
    command: str = ""


@dataclass
class CheckColumn:
    """
    A check as the head of its column: its key, its name and the question it answers.
    """

    key: str
    name: str
    asks: str


@dataclass
class CheckedRoute:
    """
    A route with its checks in the columns' order, how it stands (its worst check's state), and the function behind it.
    """

    route: str
    method: str
    path: str
    state: str
    function: str
    checks: list[Check] = field(default_factory=list)


@dataclass
class CheckupVerdict:
    """
    How the routes stand in a sentence, the facts behind it, and its tone.
    """

    headline: str
    detail: str
    tone: str


COLUMNS = (
    CheckColumn(ON_STAGE, "On the stage", "Can callers reach it, or was it never deployed?"),
    CheckColumn(WHO, "Who gets in", "Who does it let in?"),
    CheckColumn(MAY_RUN, "Backend lets it in", "Is API Gateway allowed to run what's behind it?"),
    CheckColumn(TIME, "Time fits", "Can the backend take longer than API Gateway waits?"),
    CheckColumn(BROWSER, "Browser sees errors", "When it fails, can a web page read why?"),
)
_RANK = {BAD: 0, WARN: 1, UNKNOWN: 2, OK: 3, QUIET: 3}


def _on_stage(setup: ApiSetup, route: Route) -> Check:
    stage = setup.stage.name if setup.stage is not None else "a stage"
    if setup.stage is None:
        return Check(ON_STAGE, BAD, "no stage", "The API has no stage, so nothing can call it.")
    if setup.is_always_live:
        return Check(ON_STAGE, OK, "yes", f"{stage} deploys every edit by itself.")
    if setup.deployed is None:
        return Check(ON_STAGE, UNKNOWN, "can't tell", f"What {stage} serves couldn't be read.")
    if any(is_same_route(route, served) for served in setup.deployed):
        return Check(ON_STAGE, OK, "yes", f"{stage} serves it.")
    said = "403 Missing Authentication Token" if setup.api.kind == "REST" else "404 Not Found"
    return Check(ON_STAGE, BAD, "not deployed", f"It was added after {stage}'s last deployment, so callers get {said}. "
                 "Deploying ships every other waiting edit too: the What changed tab lists them.",
                 deploy_command(setup.api, stage))


def _who_gets_in(api: Api, route: Route) -> Check:
    if api.kind == "WEBSOCKET" and route.path != CONNECT and route.auth == "none":
        return Check(WHO, OK, f"after {CONNECT}", f"Only {CONNECT} asks who's calling: whoever it let in may send messages.")
    if route.auth == "none":
        if not route.is_open:
            return Check(WHO, OK, "anyone", "Open, and harmless: it answers by itself and reaches nothing.")
        return Check(WHO, WARN, "anyone", "Anyone with the address gets an answer, and its backend runs for them. Fine if "
                     "it's meant to be public; if not, give it an authorizer.")
    words = {"AWS_IAM": "Callers signed with AWS credentials whose role may call it.",
             "NONE": "Callers with an API key in a usage plan."}
    named = f"Callers signed in through {route.auth}."
    return Check(WHO, OK, route.auth_kind, words.get(route.auth_type, named))


def _backend(setup: ApiSetup, route: Route) -> Check:
    integration = route.integration
    if integration is None:
        return Check(MAY_RUN, BAD, "goes nowhere", "It has no backend, so every call to it gets a 500.")
    if not integration.function:
        about = ("API Gateway answers it by itself." if integration.type == "MOCK" else
                 f"It calls {integration.target}, whose own permissions aren't checked here.")
        return Check(MAY_RUN, OK if integration.type == "MOCK" else QUIET, "itself" if integration.type == "MOCK" else
                     integration.kind, about)
    function = setup.function_of(route)
    if function is None or function.exists is None:
        return Check(MAY_RUN, UNKNOWN, "can't tell", f"{integration.function} couldn't be read.")
    if not function.exists:
        return Check(MAY_RUN, BAD, "no function", f"{function.name} doesn't exist: it was deleted or renamed, so every call "
                     "gets a 500.")
    if integration.role:
        return Check(MAY_RUN, QUIET, "by a role", f"API Gateway runs it with the role {integration.role.rsplit('/', 1)[-1]}, "
                     "which needs lambda:InvokeFunction.")
    if "policy" in function.errors:
        return Check(MAY_RUN, UNKNOWN, "can't tell", f"{function.name}'s policy couldn't be read.")
    stage = setup.stage.name if setup.stage is not None else "*"
    if may_run(function.policy, setup.api, setup.account, stage, route):
        return Check(MAY_RUN, OK, "yes", f"{function.name}'s policy lets this API run it.")
    return Check(MAY_RUN, BAD, "not allowed", f"{function.name}'s policy has no line that lets this API run it, so calls get "
                 "a 500 and the function's own log stays empty.", permission_command(setup.api, setup.account, route))


def _timeouts(calls: list[Call], route: Route) -> int:
    return sum(call.status == 504 for call in calls if call.route_key == route.key)


def _time(setup: ApiSetup, route: Route, calls: list[Call]) -> Check:
    waits = _waits_ms(setup.api, route) / 1000
    function = setup.function_of(route)
    if route.integration is None or route.integration.type == "MOCK":
        return Check(TIME, OK, "at once", "Nothing to wait for.")
    if function is None or function.timeout_s is None:
        return Check(TIME, QUIET, f"waits {_duration(waits)}", f"API Gateway waits {_duration(waits)} for it, then answers 504.")
    words = f"{_duration(function.timeout_s)} of {_duration(waits)}"
    if function.timeout_s <= waits:
        return Check(TIME, OK, words, f"{function.name} stops after {_duration(function.timeout_s)} at most, before API "
                     f"Gateway gives up at {_duration(waits)}.")
    late = _timeouts(calls, route)
    seen = f" {_plural(late, 'call')} got a 504 in the log." if late else " None has yet, in the log read."
    return Check(TIME, BAD if late else WARN, words, f"{function.name} may run for {_duration(function.timeout_s)}, but API "
                 f"Gateway hangs up at {_duration(waits)}.{seen} Answer 202 at once and finish the work from a queue, or make "
                 "it faster.")


def _browser(setup: ApiSetup, route: Route) -> Check:
    if setup.api.kind == "WEBSOCKET":
        return Check(BROWSER, QUIET, "not needed", "CORS is about HTTP calls, not WebSockets.")
    if setup.api.kind == "HTTP":
        if setup.cors is not None:
            return Check(BROWSER, OK, "yes", f"The API adds the headers itself, for {', '.join(setup.cors.origins) or 'no origin'}.")
        return Check(BROWSER, QUIET, "not for browsers", "The API has no CORS settings, so web pages on other addresses can't "
                     "call it. Fine if only servers do.")
    if not has_preflight(setup.api, route.path):
        return Check(BROWSER, QUIET, "not for browsers", "Its path has no OPTIONS route, so web pages on other addresses can't "
                     "call it. Fine if only servers and apps do.")
    if not setup.could_read("error answers"):
        return Check(BROWSER, UNKNOWN, "can't tell", "The API's error answers couldn't be read.")
    hidden = error_answers(setup)
    if not hidden:
        return Check(BROWSER, OK, "yes", "API Gateway's own errors carry the CORS header.")
    return Check(BROWSER, WARN, "hidden", "API Gateway's own errors (401, 429, 504) leave without a CORS header, so a web page "
                 "shows a CORS error in place of the real one. Set it on DEFAULT_4XX and DEFAULT_5XX once, then deploy: it "
                 "covers every route.", "\n".join(error_headers_command(setup.api, each) for each in hidden))


def check_route(setup: ApiSetup, route: Route, calls: list[Call]) -> CheckedRoute:
    """
    One route at every check, as the stage serves it (or as it would, for one that isn't deployed yet).
    """
    on_stage = _on_stage(setup, route)
    route = live_route(setup, route) or route
    checks = [on_stage, _who_gets_in(setup.api, route), _backend(setup, route), _time(setup, route, calls),
              _browser(setup, route)]
    worst = min((check.state for check in checks), key=_RANK.__getitem__)
    function = route.integration.function if route.integration is not None else ""
    return CheckedRoute(route.key, route.method, route.path, worst, function, checks)


def checkup(setup: ApiSetup, calls: list[Call]) -> list[CheckedRoute]:
    """
    Every route at every check, the ones that will fail first; a browser's OPTIONS routes are left out, since they're
    part of the last check.
    """
    routes = [route for route in setup.api.routes if route.method != "OPTIONS"]
    checked = [check_route(setup, route, calls) for route in routes]
    return sorted(checked, key=lambda each: (_RANK[each.state], -sum(c.state == BAD for c in each.checks), each.path))


def checkup_verdict(setup: ApiSetup, checked: list[CheckedRoute]) -> CheckupVerdict:
    """
    How the routes stand: how many things will fail for callers, else what's worth a look, else that every check passed.
    """
    if not checked:
        return CheckupVerdict(f"{setup.api.name} has no routes to check", "Add one and it shows here.", "")
    wrong = [(each.route, check) for each in checked for check in each.checks if check.state == BAD]
    flagged = [(each.route, check) for each in checked for check in each.checks if check.state == WARN]
    count = _plural(len(checked), "route")
    if wrong:
        routes = list(dict.fromkeys(route for route, _ in wrong))
        first = "; ".join(f"{route}: {check.words}" for route, check in wrong[:3])
        return CheckupVerdict(f"{_plural(len(wrong), 'thing')} will fail for callers, on {_plural(len(routes), 'route')}",
                              f"{first}. Worked out from the settings of {count}.", "bad")
    if flagged:
        return CheckupVerdict(f"Every route should work, with {_plural(len(flagged), 'thing')} worth a look",
                              f"Worked out from the settings of {count}.", "warn")
    every = {1: "Its one route", 2: "Both routes"}.get(len(checked), f"All {count}")
    return CheckupVerdict(f"{every} should work", "Every check I can make without calling them passed. The safe tests call them for real.", "ok")


def checkup_passing(checked: list[CheckedRoute]) -> list[str]:
    """
    The checks every route passed, as short labels.
    """
    labels = {ON_STAGE: "Every route is on the stage", MAY_RUN: "Every backend lets the API in",
              TIME: "Every backend fits in the time", BROWSER: "Web pages can read every error"}
    passed = []
    for index, column in enumerate(COLUMNS):
        states = {each.checks[index].state for each in checked}
        if column.key in labels and OK in states and states <= {OK, QUIET}:
            passed.append(labels[column.key])
    return passed


def _limit_words(setup: ApiSetup) -> str:
    stage = setup.stage
    return f"{stage.throttle_rate:,.0f} a second" if stage is not None and stage.is_throttled else "the account's"


def _backend_step(checked: CheckedRoute) -> GateStep:
    may, time = checked.checks[2], checked.checks[3]
    if may.state in (BAD, UNKNOWN):
        return gate_step(BACKEND, may.state, may.words)
    if time.state in (BAD, WARN):
        return gate_step(BACKEND, time.state, time.words)
    return gate_step(BACKEND, OK, checked.function or may.words)


def route_way(setup: ApiSetup, checked: CheckedRoute) -> list[GateStep]:
    """
    How far a call to this route would get, from the settings alone: the first gate that would stop it, and the ones after
    it not reached.
    """
    stage = setup.stage
    firewall = f"{stage.waf} decides" if stage is not None and stage.waf else "none attached"
    steps = [gate_step(ADDRESS, checked.checks[0].state, checked.checks[0].words if checked.checks[0].state != OK else
                       f"on {stage.name if stage else 'the stage'}"),
             gate_step(FIREWALL, UNKNOWN if stage is not None and stage.waf else OK, firewall),
             gate_step(SIGN_IN, OK, checked.checks[1].words), gate_step(LIMITS, OK, _limit_words(setup)),
             _backend_step(checked), gate_step(ANSWER, SKIP, "not sent")]
    stopped = next((index for index, step in enumerate(steps) if step.state == BAD), len(steps))
    return [step if index <= stopped else gate_step(step.key, SKIP, NOT_REACHED) for index, step in enumerate(steps)]


def dry_verdict(checked: CheckedRoute) -> CheckupVerdict:
    """
    What would happen to a call to this route, for one that's only checked.
    """
    stops = [check for check in checked.checks[:4] if check.state == BAD]
    unknown = [check for check in checked.checks[:4] if check.state == UNKNOWN]
    if stops and stops[0].column == TIME:
        return CheckupVerdict("Not sent. It would get in, then may run out of time", stops[0].about, "bad")
    if stops:
        return CheckupVerdict("Not sent. It would fail", stops[0].about, "bad")
    if unknown:
        return CheckupVerdict("Not sent. One gate couldn't be checked", unknown[0].about, "")
    risky = [check for check in checked.checks[:4] if check.state == WARN and check.column == TIME]
    if risky:
        return CheckupVerdict("Not sent. It would get in, but could run out of time", risky[0].about, "warn")
    return CheckupVerdict("Not sent. Every gate would let it in", "Its settings are fine: whether the backend likes what you "
                          "send is up to its code.", "ok")

