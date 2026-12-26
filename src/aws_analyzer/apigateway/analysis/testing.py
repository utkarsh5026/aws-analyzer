"""
Testing a route by calling it, pure: which routes may be sent at all (`may_send`: GET, HEAD and OPTIONS, since the others can
change data), the address and headers a call goes out with (`make_request`), what a token says about itself
(`read_token`), and what an answer means (`sent_verdict`, `sent_way`, `safe_test_check`). calling.py sends it.
"""

from __future__ import annotations

import base64
import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from urllib.parse import parse_qsl, quote, urlencode

from ..._kit.fmt import _duration, _plural
from ..helpers import DEFAULT_STAGE
from ..models import Api, Call, Route
from ..setup_models import ApiSetup
from . import said as kinds
from .checkup import Check, CheckupVerdict
from .gates import (
    ADDRESS, ANSWER, BACKEND, BAD, FIREWALL, GateStep, LIMITS, OK, SIGN_IN, UNKNOWN, WARN, stopped_at, way,
)
from .said import error_kind

SAFE_METHODS = ("GET", "HEAD", "OPTIONS")
PLACEHOLDER = "aws-analyzer-check"
SLOWER = 2.0
PATH_PARAMETER_RE = re.compile(r"\{([^}+]+)(\+?)\}")
_HEADER_NAME_RE = re.compile(r"[A-Za-z0-9!#$%&'*+.^_`|~-]+")
_BREAKS_A_HEADER = re.compile(r"[\x00-\x1f\x7f]")


class CantTest(ValueError):
    """
    A call that won't be sent: its method can change data, or something it needs is missing. The message says which.
    """


@dataclass
class TestAsk:
    """
    A test as it's asked for: the values of the path's {parameters}, the query as typed, the token and the API key (never
    shown, logged or kept), and the origin of a web page to call as.
    """

    __test__ = False

    params: dict[str, str] = field(default_factory=dict)
    query: str = ""
    token: str = field(default="", repr=False)
    api_key: str = field(default="", repr=False)
    origin: str = ""


@dataclass
class TestRequest:
    """
    A call ready to go: its method, its whole address, its headers, and whether it's to be signed with AWS credentials.
    """

    __test__ = False

    method: str
    url: str = field(repr=False)
    headers: dict[str, str] = field(default_factory=dict, repr=False)
    is_signed: bool = False


@dataclass
class TestAnswer:
    """
    What came back: the status (None when nothing did, with why in `error`), the headers, the start of the body as text,
    its whole size, and how long it took.
    """

    __test__ = False

    status: int | None
    took_ms: float
    headers: dict[str, str] = field(default_factory=dict)
    body: str = ""
    size: int = 0
    error: str = ""

    @property
    def request_id(self) -> str:
        """
        The ID API Gateway gave the call, which its access log records.
        """
        return self.headers.get("x-amzn-requestid") or self.headers.get("apigw-requestid") or ""


@dataclass
class TokenFacts:
    """
    What a JSON web token says about itself: who made it, who it's for, whose it is, its scopes, and when it ends.
    """

    issuer: str = ""
    audience: str = ""
    subject: str = ""
    scopes: str = ""
    expires: datetime | None = None

    def has_expired(self, now: datetime) -> bool:
        return self.expires is not None and self.expires <= now


@dataclass
class IdentityField:
    """
    Where a route's authorizer reads the caller's token: in a header or in the query, and under which name.
    """

    place: str
    name: str


def send_method(route: Route) -> str:
    """
    The method a test of this route uses: its own, GET for one that takes any.
    """
    return "GET" if route.method in ("ANY", "") else route.method


def may_send(route: Route) -> bool:
    """
    Whether a test may really call this route: only one whose method shouldn't change anything.
    """
    return send_method(route) in SAFE_METHODS


def parameters(route: Route) -> list[str]:
    """
    The names of the values a route's path needs, in order: ['id'] for /orders/{id}.
    """
    return [found.group(1) for found in PATH_PARAMETER_RE.finditer(route.path)]


def identity_field(route: Route) -> IdentityField:
    """
    Where a route reads its caller's token, the Authorization header unless its authorizer says otherwise.
    """
    source = route.authorizer.identity_source if route.authorizer is not None else ""
    for each in (part.strip() for part in source.split(",")):
        place, _, name = each.rpartition(".")
        if name and "querystring" in place.lower():
            return IdentityField("query", name)
        if name and "header" in place.lower():
            return IdentityField("header", name)
    return IdentityField("header", "Authorization")


def wants_token(route: Route) -> bool:
    return route.auth_type not in ("NONE", "AWS_IAM")


def _filled_path(route: Route, params: dict[str, str]) -> str:
    if route.path == DEFAULT_STAGE:
        return "/"
    missing = [name for name in parameters(route) if not params.get(name, "").strip()]
    if missing:
        raise CantTest(f"Fill in {' and '.join(missing)} first: it's part of the address.")

    def value(found: re.Match[str]) -> str:
        return quote(params[found.group(1)].strip(), safe="/" if found.group(2) else "")

    path = PATH_PARAMETER_RE.sub(value, route.path)
    if any(part in (".", "..") for part in path.split("/")):
        raise CantTest("A value can't be . or .. in an address.")
    return path


def _clean(value: str, what: str) -> str:
    text = value.strip()
    if _BREAKS_A_HEADER.search(text):
        raise CantTest(f"{what} has a line break in it: paste it again as one line.")
    return text


def _headers(route: Route, ask: TestAsk) -> dict[str, str]:
    headers = {"accept": "*/*", "accept-encoding": "identity", "user-agent": "aws-analyzer"}
    spot = identity_field(route)
    if ask.token and wants_token(route) and spot.place == "header" and _HEADER_NAME_RE.fullmatch(spot.name):
        headers[spot.name.lower()] = _clean(ask.token, "The token")
    if ask.api_key and route.api_key_required:
        headers["x-api-key"] = _clean(ask.api_key, "The API key")
    if ask.origin:
        headers["origin"] = _clean(ask.origin, "The page's address")
    return headers


def make_request(api: Api, route: Route, stage: str, ask: TestAsk) -> TestRequest:
    """
    The call a test makes: always to this API's own address on `stage`, with the path's values and the query encoded, and
    the token where its authorizer reads it. CantTest when it can't, or mustn't, be sent.
    """
    method = send_method(route)
    if api.kind == "WEBSOCKET":
        raise CantTest("A WebSocket route takes messages, not calls. Copy the wscat command to try it.")
    if not may_send(route):
        raise CantTest(f"{method} can change data, so it's never sent from here. Copy the curl command to send it yourself.")
    if api.default_endpoint_disabled:
        raise CantTest("This API's own address is turned off: it answers only on its custom domain. Copy the curl command and "
                       "put your domain in it.")
    query = parse_qsl(ask.query.strip().lstrip("?"), keep_blank_values=True)
    spot = identity_field(route)
    if ask.token and wants_token(route) and spot.place == "query":
        query.append((spot.name, _clean(ask.token, "The token")))
    url = f"{api.url(stage)}{_filled_path(route, ask.params)}"
    return TestRequest(method, f"{url}?{urlencode(query)}" if query else url, _headers(route, ask),
                       route.auth_type == "AWS_IAM")


def read_token(token: str) -> TokenFacts | None:
    """
    What a JSON web token says about itself, read and not checked; None for one that isn't a JWT.
    """
    parts = token.strip().rsplit(" ", 1)[-1].split(".")
    if len(parts) != 3:
        return None
    try:
        claims = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
        ends = claims.get("exp")
        expires = datetime.fromtimestamp(float(ends), tz=timezone.utc) if ends is not None else None
    except (ValueError, TypeError, AttributeError, OverflowError, OSError):
        return None
    audience = claims.get("aud") or claims.get("client_id") or ""
    scopes = claims.get("scope") or claims.get("scp") or ""
    return TokenFacts(str(claims.get("iss") or ""), ", ".join(audience) if isinstance(audience, list) else str(audience),
                      str(claims.get("sub") or ""), " ".join(scopes) if isinstance(scopes, list) else str(scopes), expires)


def as_call(route: Route, answer: TestAnswer, now: datetime) -> Call:
    """
    An answer as the access log would write it, so it's read by the same rules.
    """
    message = ""
    try:
        found = json.loads(answer.body)
        message = str(found.get("message") or found.get("Message") or "") if isinstance(found, dict) else ""
    except ValueError:
        pass
    return Call(now, answer.request_id, send_method(route), route.path, route.key, answer.status, answer.took_ms,
                error=message, error_type=answer.headers.get("x-amzn-errortype", ""))


_OWN_MESSAGES = ("unauthorized", "forbidden", "missing authentication token", "too many requests", "limit exceeded",
                 "endpoint request timed out", "internal server error", "service unavailable", "not found",
                 "the incoming token has expired", "invalid request body", "bad gateway")


def is_api_gateways_own(call: Call) -> bool:
    """
    Whether an error is one of API Gateway's own, by its words, rather than the backend's.
    """
    return bool(call.error_type) or call.error.lower() in _OWN_MESSAGES or "not authorized" in call.error.lower()


def _stop(call: Call) -> str:
    if call.failed and (call.status or 0) < 500 and not is_api_gateways_own(call):
        return ANSWER
    return stopped_at(call)


def _speed_words(took_ms: float, usual_ms: float | None) -> str:
    if usual_ms is None:
        return ""
    if took_ms >= SLOWER * usual_ms and took_ms - usual_ms > 100:
        return f"Its calls usually take {usual_ms:,.0f} ms, so this one was slow: the first call after a quiet time often is."
    return f"Its calls usually take {usual_ms:,.0f} ms."


def _refused_verdict(route: Route, call: Call, ask: TestAsk, now: datetime) -> CheckupVerdict:
    has_sent = bool(ask.token or ask.api_key)
    if not has_sent and (wants_token(route) or route.api_key_required):
        what = "token" if wants_token(route) else "key"
        return CheckupVerdict(f"{call.status}, as it should be: no {what}, no entry", "It turned the call away before the "
                              "backend ran. An answer here would have meant the route is open to anyone.", "ok")
    token = read_token(ask.token) if ask.token else None
    if token is not None and token.has_expired(now):
        ago = _duration((now - token.expires).total_seconds())
        return CheckupVerdict(f"{call.status}: this token expired {ago} ago", "Sign in again for a new one. Nothing is wrong "
                              "with the API.", "bad")
    if route.auth_type == "AWS_IAM":
        return CheckupVerdict(f"{call.status}: the role aws-analyzer runs as may not call it", "It needs execute-api:Invoke on "
                              "this route. The route itself is guarding its door well.", "warn")
    return CheckupVerdict(f"{call.status}: it didn't accept that sign-in", "The token isn't expired, so check that it's from "
                          "the user pool or issuer this route trusts, and that it carries the scopes it asks for.", "bad")


def sent_verdict(route: Route, answer: TestAnswer, ask: TestAsk, *, usual_ms: float | None, now: datetime) -> CheckupVerdict:
    """
    What an answer means, in a sentence.
    """
    if answer.status is None:
        return CheckupVerdict("No answer came back", answer.error, "bad")
    call = as_call(route, answer, now)
    took = f"{answer.took_ms:,.0f} ms"
    speed = _speed_words(answer.took_ms, usual_ms)
    if not call.failed:
        moved = f" It points somewhere else: {answer.headers.get('location', '')}." if answer.status // 100 == 3 else ""
        itself = " API Gateway answers this one by itself, so it says the API is up, not its backends."
        is_mock = route.integration is not None and route.integration.type == "MOCK"
        return CheckupVerdict(f"{answer.status} in {took}: it works", f"{speed}{itself if is_mock else ''}{moved}".strip(), "ok")
    stop = _stop(call)
    if stop == SIGN_IN:
        return _refused_verdict(route, call, ask, now)
    if stop == ANSWER:
        return CheckupVerdict(f"{answer.status}: the API works, and the backend said no", "The call got through every gate. "
                              "Read what came back: with a 404, the id asked for probably isn't there.", "warn")
    headlines = {ADDRESS: "nothing lives at this address on the stage", LIMITS: "a limit turned it away",
                 BACKEND: "it got in, and the backend failed", FIREWALL: "the firewall blocked it"}
    return CheckupVerdict(f"{answer.status} in {took}: {headlines[stop]}", "Ask me why, and I'll check every reason.", "bad")


def sent_way(setup: ApiSetup, route: Route, answer: TestAnswer, now: datetime) -> list[GateStep]:
    """
    How far a call that was sent got.
    """
    stage = setup.stage
    words = {ADDRESS: f"found {route.key}", FIREWALL: "passed" if stage is not None and stage.waf else "none attached",
             SIGN_IN: "let in" if route.auth != "none" else "none needed", LIMITS: "within them",
             BACKEND: route.integration.target if route.integration is not None else "answered"}
    if answer.status is None:
        return way(words, ADDRESS, UNKNOWN, "no answer")
    call = as_call(route, answer, now)
    if not call.failed:
        return way(words, ANSWER, OK, str(answer.status))
    stop = _stop(call)
    if stop == ANSWER:
        return way(words, ANSWER, WARN, str(answer.status))
    said = {ADDRESS: "no route here", FIREWALL: "blocked", SIGN_IN: "not let in", LIMITS: "over a limit", BACKEND: "failed"}
    return way(words, stop, BAD if stop in (ADDRESS, BACKEND) else WARN, said[stop], end=str(answer.status))


def why_kind(route: Route, answer: TestAnswer, now: datetime) -> str:
    """
    Which error to explain on the Why tab for a call that failed; '' for one that didn't.
    """
    call = as_call(route, answer, now)
    if not call.failed or _stop(call) == ANSWER:
        return kinds.NOTHING
    return error_kind(f"{call.error} {call.error_type}", call.status)


def has_cors(answer: TestAnswer, origin: str) -> bool | None:
    """
    Whether a web page at `origin` could read this answer; None when no origin was asked about.
    """
    if not origin or answer.status is None:
        return None
    return answer.headers.get("access-control-allow-origin", "") in ("*", origin.strip())


def safe_tests(routes: list[Route]) -> list[Route]:
    """
    The routes a check-up may call: GET ones, and among those only the ones that need no value nobody gave (one with a
    sign-in refuses the call before it looks at the value).
    """
    return [route for route in routes if send_method(route) == "GET" and route.path != DEFAULT_STAGE
            and (not parameters(route) or route.auth != "none")]


def safe_ask(route: Route) -> TestAsk:
    """
    What a check-up's call to a route sends: no token, and a value that names itself in the path.
    """
    return TestAsk(params=dict.fromkeys(parameters(route), PLACEHOLDER))


def safe_test_check(route: Route, answer: TestAnswer, now: datetime) -> Check:
    """
    How a check-up's call went: a guarded route should refuse it, an open one should answer.
    """
    column = "answers"
    if answer.status is None:
        return Check(column, BAD, "no answer", answer.error)
    call = as_call(route, answer, now)
    words = f"{answer.status} · {answer.took_ms:,.0f} ms"
    stop = _stop(call)
    is_guarded = route.auth != "none"
    if stop == ADDRESS and route.auth_type != "AWS_IAM":
        return Check(column, BAD, words, "Nothing answers at its address on this stage.")
    if stop == BACKEND:
        return Check(column, BAD, words, "It got in, and the backend failed. Test it on its own to see why.")
    if is_guarded and answer.status in (401, 403):
        return Check(column, OK, words, "Refused without a sign-in, as it should be.")
    if is_guarded and not call.failed:
        return Check(column, BAD, words, "It answered a caller with no sign-in, though it's meant to ask for one.")
    if call.failed:
        return Check(column, WARN, words, "It answered, with an error of its own.")
    return Check(column, OK, words, "It answered.")


def times_sentence(times: list[float], statuses: list[int | None]) -> str:
    """
    What several calls in a row show: how long they took, a slow first one, and how many failed.
    """
    if len(times) < 2:
        return ""
    ordered = sorted(times)
    middle = ordered[len(ordered) // 2]
    failed = sum(status is None or status >= 500 for status in statuses)
    bad = f"{_plural(failed, 'call')} of {len(times)} failed. " if failed else "None failed. "
    if times[0] >= SLOWER * middle:
        return f"{bad}The first took {times[0]:,.0f} ms, the others about {middle:,.0f}: a cold start, most likely."
    return f"{bad}They took about {middle:,.0f} ms each, {ordered[-1]:,.0f} at most."
