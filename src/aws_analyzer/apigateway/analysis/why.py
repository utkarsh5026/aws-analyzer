"""
Why one call failed, pure: what a caller saw (said.py) held against how the API is set up (reasons.py), put together as
a `WhyAnswer`: the verdict in a sentence, how far the call got through the gates, every reason checked, and what the
error means in plain words for someone who has never met it.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _plural
from ..models import ApiReport, Call, Route
from ..setup_models import ApiSetup
from . import said as kinds
from .gates import ADDRESS, ANSWER, BAD, FIREWALL, GateStep, LIMITS, SIGN_IN, UNKNOWN as GATE_UNKNOWN, WARN, way
from .reasons import IT, LIKELY, NO, Reason, UNKNOWN, WhyFacts, reasons_for
from .said import SaidError, called_place, is_other_api
from .setup import live_route, match_route


@dataclass(frozen=True)
class ErrorKind:
    """
    One kind of error as the page offers it: its key, what it looks like ('403 Forbidden'), a paste of it to try, what
    it means in plain words, and whose side it's usually on.
    """

    key: str
    title: str
    sample: str
    means: str
    whose: str


def _response(status: str, message: str, error_type: str = "") -> str:
    header = f"\nx-amzn-errortype: {error_type}" if error_type else ""
    return f'HTTP/1.1 {status}{header}\n{{"message":"{message}"}}'


ERROR_KINDS = (
    ErrorKind(kinds.MISSING_ROUTE, "403 Missing Authentication Token",
              _response("403", "Missing Authentication Token", "MissingAuthenticationTokenException"),
              "Despite its name it's almost never about a token. It's what a REST API says when nothing lives at the address "
              "that was called: the door doesn't exist, so there was nobody to show a token to.",
              "Ours or the caller's: a deployment that was forgotten, or a wrong address."),
    ErrorKind(kinds.FORBIDDEN, "403 Forbidden", _response("403", "Forbidden", "ForbiddenException"),
              "API Gateway found the door and wouldn't open it, but doesn't say why. AWS lists nine different reasons for "
              "this one word, so I go through them one by one.",
              "Usually the caller's: an API key, a firewall or the address, and not your code."),
    ErrorKind(kinds.UNAUTHORIZED, "401 Unauthorized", _response("401", "Unauthorized", "UnauthorizedException"),
              "The call reached the sign-in and couldn't show a token it accepts: none was sent, it has expired, or it's "
              "from somewhere else. Your code never ran.", "Usually the caller's: their token."),
    ErrorKind(kinds.CORS, "Blocked by CORS policy",
              "Access to fetch at 'https://api.example.com/orders' from origin 'https://shop.example.com' has been blocked by "
              "CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.",
              "It's the browser speaking, not your API. A page may read an answer from another address only if the answer "
              "carries a header that allows it. Often the call failed for another reason, and that error had no such header.",
              "Usually ours: the API's settings, and often another error hiding behind it."),
    ErrorKind(kinds.THROTTLED, "429 Too Many Requests", _response("429", "Too Many Requests", "TooManyRequestsException"),
              "More calls came at once than a limit allows, so this one was turned away without running anything. Waiting a "
              "moment and trying again is the right answer to it.", "Usually the caller's: one busy program. Sometimes ours, when a limit is set low."),
    ErrorKind(kinds.SERVER_ERROR, "500 Internal server error", _response("500", "Internal server error"),
              "Something broke on the API's side. The first thing to know is whether your function ran at all: when API "
              "Gateway isn't allowed to run it, the caller sees this and the function's log stays empty.",
              "Ours: a permission, or your code."),
    ErrorKind(kinds.BAD_ANSWER, "502 Bad gateway", _response("502", "Internal server error"),
              "Your backend answered, but in a shape API Gateway can't pass on. A Lambda function has to return a statusCode "
              "and a body that's text; an error raised in it looks the same from here.", "Ours: the backend's code."),
    ErrorKind(kinds.TIMEOUT, "504 Endpoint request timed out",
              _response("504", "Endpoint request timed out", "InternalServerErrorException"),
              "API Gateway waited as long as it's allowed to and hung up. Your backend may still be working, and even "
              "finish, but nobody is there to hear it.", "Ours: the backend is slower than API Gateway allows."),
    ErrorKind(kinds.DENIED, "403 Access denied",
              _response("403", "User is not authorized to access this resource with an explicit deny", "AccessDeniedException"),
              "The caller said who they are, and a rule says that's not enough: the API's own policy, an AWS role, or your "
              "Lambda authorizer.", "Either: a permission the caller lacks, or a rule of ours that's too strict."),
    ErrorKind(kinds.SIGNATURE, "403 Signature error",
              _response("403", "The request signature we calculated does not match the signature you provided",
                        "InvalidSignatureException"),
              "Something read the Authorization header as an AWS signature and it didn't add up. An ordinary token sent to an "
              "address that doesn't exist gives this one too.", "Usually the caller's: the address, or how they sign."),
    ErrorKind(kinds.NOT_FOUND, "404 Not Found", _response("404", "Not Found"),
              "Either no route lives at this address, or the route is fine and your backend has nothing under that id.",
              "Usually the caller's: the address or the id."),
    ErrorKind(kinds.BAD_REQUEST, "400 Bad request", _response("400", "Invalid request body", "BadRequestException"),
              "What was sent doesn't fit what the route or the backend asks for: a missing field, or a body that isn't JSON.",
              "Usually the caller's."),
    ErrorKind(kinds.UNAVAILABLE, "503 Service unavailable", _response("503", "Service Unavailable"),
              "API Gateway couldn't reach anything healthy behind the route.", "Ours: the backend, or the way to it."),
)
KIND_OF = {kind.key: kind for kind in ERROR_KINDS}


@dataclass
class WhyVerdict:
    """
    The answer in a sentence, the facts behind it, and its tone.
    """

    headline: str
    detail: str
    tone: str


@dataclass
class WhyAnswer:
    """
    Why a call failed (see the module's docstring): the error it is ('' when the paste holds none), the route it asked
    for (`is_from_log` when the access log said which), the verdict, the gates with where it stopped, and the reasons, the likeliest first.
    """

    kind: str
    title: str
    means: str
    whose: str
    route: str
    verdict: WhyVerdict
    gates: list[GateStep] = field(default_factory=list)
    reasons: list[Reason] = field(default_factory=list)
    status: int | None = None
    is_from_log: bool = False


def _route_in_log(report: ApiReport, said: SaidError, calls: list[Call]) -> Route | None:
    """
    The one route that every call with this error in the log went to; None when there's no such call, or several routes.
    """
    status = said.status or kinds.KIND_STATUS.get(said.kind)
    keys = {call.route_key for call in calls if status is not None and call.status == status}
    return report.api.route(keys.pop()) if len(keys) == 1 else None


def why_facts(report: ApiReport, setup: ApiSetup, said: SaidError, calls: list[Call], *,
              route: Route | None = None) -> WhyFacts:
    """
    What the failure is judged from; `route` when it's known already (picked on the page, or in the call's log line).
    """
    place = called_place(setup, said)
    found = route or (match_route(report.api.routes, said.method, place.path) if said.path else None)
    is_from_log = found is None and not said.path and said.kind != kinds.MISSING_ROUTE
    if is_from_log:
        found = _route_in_log(report, said, calls)
    served = live_route(setup, found) if found is not None else None
    is_served = served is not None if found is not None and setup.deployed is not None else None
    return WhyFacts(report, setup, said, place, served or found, is_served, calls, is_from_log and found is not None)


def _gate_words(facts: WhyFacts) -> dict[str, str]:
    """
    How a call got through each gate before the one it stopped at, in a few words.
    """
    route, stage = facts.route, facts.stage
    sign_in = "none asked for" if route is not None and route.auth == "none" else "let in"
    return {ADDRESS: f"{route.method} {route.path}".strip() if route is not None else "route found",
            FIREWALL: "passed" if stage is not None and stage.waf else "none attached", SIGN_IN: sign_in,
            LIMITS: "within them"}


def _gates(facts: WhyFacts, first: Reason | None) -> list[GateStep]:
    status = facts.said.status or kinds.KIND_STATUS.get(facts.said.kind)
    end = str(status) if status else ""
    if first is None or first.state in (NO, UNKNOWN):
        return way(_gate_words(facts), first.gate if first else ADDRESS, GATE_UNKNOWN, "can't tell yet", end=end)
    words = {IT: "stopped here", LIKELY: "probably here"}[first.state]
    if first.gate == ANSWER:
        words = "the browser hides it" if facts.said.kind == kinds.CORS else end or "refused"
    return way(_gate_words(facts), first.gate, BAD if first.state == IT else WARN, words, end=end)


def _verdict(facts: WhyFacts, reasons: list[Reason]) -> WhyVerdict:
    first = reasons[0]
    ruled_out = sum(reason.state == NO for reason in reasons)
    left = [reason for reason in reasons if reason.state in (LIKELY, UNKNOWN)]
    if first.state == IT:
        return WhyVerdict(first.headline or first.title, first.why, "bad")
    if first.state == LIKELY:
        return WhyVerdict(first.headline or first.title, first.why, "warn")
    if left:
        checked = f"The settings rule out {ruled_out} of {_plural(len(reasons), 'reason')}. " if ruled_out else ""
        ask = ("Paste the request ID, or look at what its backend logged then." if facts.said.path or facts.route is not None
               else "Paste the address that was called, with its method, or the request ID.")
        return WhyVerdict(f"I need a little more to tell: {_plural(len(left), 'reason')} left", f"{checked}{ask}", "")
    return WhyVerdict("Nothing in the API's settings explains it", "Every usual reason is ruled out as things are now. It may "
                      "have been fixed since, or be in the backend's own log.", "")


def _nothing_read() -> WhyAnswer:
    verdict = WhyVerdict("I can't find an error in that", "Paste the answer the caller got, the red line from the browser's "
                         "console, a curl command with its output, or a request ID.", "")
    return WhyAnswer("", "", "", "", "", verdict)


def _another_api(said: SaidError, names: dict[str, str]) -> WhyAnswer:
    name = names.get(said.api_id, "")
    kind = KIND_OF.get(said.kind)
    verdict = WhyVerdict(f"This call went to another API: {name or said.api_id}",
                         "Open that API's page and paste it there." if name else
                         "It isn't in this region and account, so check that the caller has the right address.", "warn")
    return WhyAnswer(said.kind, kind.title if kind else "", kind.means if kind else "", kind.whose if kind else "", "", verdict,
                     status=said.status)


def why_answer(facts: WhyFacts, *, api_names: dict[str, str] | None = None) -> WhyAnswer:
    """
    Why the call failed. api_names: the region's APIs (ID -> name), to name the one an address leads to when it isn't
    this one.
    """
    said = facts.said
    if is_other_api(facts.api, said):
        return _another_api(said, api_names or {})
    kind = KIND_OF.get(said.kind)
    if kind is None:
        return _nothing_read()
    reasons = reasons_for(facts)
    return WhyAnswer(said.kind, kind.title, kind.means, kind.whose, facts.route.key if facts.route is not None else "",
                     _verdict(facts, reasons), _gates(facts, reasons[0]), reasons,
                     said.status or kinds.KIND_STATUS.get(said.kind), facts.is_from_log)


def answered_fine(call: Call) -> WhyAnswer:
    """
    What to say about a request ID whose call got its answer.
    """
    took = f" in {call.latency_ms:,.0f} ms" if call.latency_ms is not None else ""
    return WhyAnswer("", "", "", "", call.route_key, WhyVerdict(
        f"That call didn't fail: it got a {call.status}{took}",
        f"{call.route_key}. If the caller still saw an error, it came from somewhere after API Gateway: the browser, a "
        "proxy or the caller's own code.", "ok"), status=call.status)
