"""
Reading what a caller saw, pure: a pasted response, a browser's console line, a curl command or a request ID, as a
SaidError: which of the errors API Gateway gives it is, the status, the method and address called, the origin a browser
named and the request ID. Tokens and keys in the paste are taken out first (`without_secrets`), and never kept.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace
from urllib.parse import urlsplit

from ..helpers import DEFAULT_STAGE
from ..models import Api, Call
from ..setup_models import ApiSetup
from .setup import routes_at

MISSING_ROUTE, FORBIDDEN, DENIED, SIGNATURE = "missing-route", "forbidden", "denied", "signature"
UNAUTHORIZED, THROTTLED, TIMEOUT, BAD_ANSWER = "unauthorized", "throttled", "timeout", "bad-answer"
SERVER_ERROR, UNAVAILABLE, NOT_FOUND, BAD_REQUEST = "server-error", "unavailable", "not-found", "bad-request"
CORS, NOTHING = "cors", ""
ERRORS_KNOWN = (MISSING_ROUTE, FORBIDDEN, DENIED, SIGNATURE, UNAUTHORIZED, THROTTLED, TIMEOUT, BAD_ANSWER, SERVER_ERROR,
         UNAVAILABLE, NOT_FOUND, BAD_REQUEST, CORS)

_WORDS = (
    (CORS, re.compile(r"cors policy|access-control-allow|cross-origin request blocked|preflight", re.I)),
    (MISSING_ROUTE, re.compile(r"missing ?authentication ?token", re.I)),
    (SIGNATURE, re.compile(r"incompletesignature|invalidsignature|signature ?doesnotmatch|signature expired|"
                           r"not a valid key=value pair|signature we calculated", re.I)),
    (DENIED, re.compile(r"access ?denied|explicit deny|not authorized to (access|perform)", re.I)),
    (THROTTLED, re.compile(r"too ?many ?requests|limit exceeded|throttl", re.I)),
    (TIMEOUT, re.compile(r"endpoint request timed out|gateway time-?out", re.I)),
    (BAD_ANSWER, re.compile(r"bad gateway|malformed lambda proxy", re.I)),
)
_STATUS_KINDS = {400: BAD_REQUEST, 401: UNAUTHORIZED, 403: FORBIDDEN, 404: NOT_FOUND, 413: BAD_REQUEST, 415: BAD_REQUEST,
                 429: THROTTLED, 500: SERVER_ERROR, 502: BAD_ANSWER, 503: UNAVAILABLE, 504: TIMEOUT}
_LATE_WORDS = (
    (FORBIDDEN, re.compile(r"\bforbidden\b", re.I)),
    (UNAUTHORIZED, re.compile(r"\bunauthorized\b|token has expired", re.I)),
    (SERVER_ERROR, re.compile(r"internal server error", re.I)),
    (UNAVAILABLE, re.compile(r"service unavailable", re.I)),
    (BAD_REQUEST, re.compile(r"invalid request body|missing required request", re.I)),
    (NOT_FOUND, re.compile(r"\"message\"\s*:\s*\"not found\"", re.I)),
)
KIND_STATUS = {MISSING_ROUTE: 403, FORBIDDEN: 403, DENIED: 403, SIGNATURE: 403, UNAUTHORIZED: 401, THROTTLED: 429,
               TIMEOUT: 504, BAD_ANSWER: 502, SERVER_ERROR: 500, UNAVAILABLE: 503, NOT_FOUND: 404, BAD_REQUEST: 400}

_SECRET_RE = re.compile(r"((?:authorization|x-api-key|x-amz-security-token|cookie)[\"']?\s*[:=]\s*[\"']?)[^\n\"']+", re.I)
_JWT_RE = re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]*")
_STATUS_RES = (re.compile(r"HTTP/[\d.]+\s+(\d{3})"), re.compile(r"status(?:[ _]?code)?[\"']?\s*(?:of|[:=])?\s*(\d{3})", re.I),
               re.compile(r"(?<![\w.:/-])([45]\d{2})(?![\w.:/-])"))
_METHODS = "GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD"
_METHOD_RES = (re.compile(rf"(?:-X|--request)[ =]?[\"']?({_METHODS})\b"), re.compile(rf"(?:^|[\s\"'])({_METHODS})\s+[\"']?(?:https?://|/)"),
               re.compile(rf"\bmethod[\"']?\s*[:=]\s*[\"']?({_METHODS})\b", re.I))
_SENDS_BODY_RE = re.compile(r"\bcurl\b.*\s(?:-d|--data\S*|--json)\s", re.S)
_URL_RE = re.compile(r"https?://[^\s'\"<>\\]+")
_ORIGIN_RE = re.compile(r"from origin\s+['\"]?(https?://[^\s'\"]+)|^\s*origin\s*:\s*(\S+)", re.I | re.M)
_PATH_RE = re.compile(rf"(?:^|[\s\"'])(?:{_METHODS})\s+[\"']?(/[^\s'\"]*)")
_ID_HEADER_RE = re.compile(r"(?:x-amzn-requestid|apigw-requestid|request ?id)[\"']?\s*[:=]\s*[\"']?([\w=-]{8,})", re.I)
_UUID_RE = re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.I)
_LONE_ID_RE = re.compile(r"[\w-]{10,}={0,2}")
_API_HOST_RE = re.compile(r"^([a-z0-9]{8,})(?:-vpce-[\w-]+)?\.execute-api\.")


@dataclass(frozen=True)
class SaidError:
    """
    What a caller saw: which error it is (ERRORS_KNOWN, '' when nothing in it reads like one), its status, the method, host and
    path called (each '' when not in the paste), the origin a browser named, and the request ID.
    """

    kind: str = NOTHING
    status: int | None = None
    method: str = ""
    host: str = ""
    path: str = ""
    origin: str = ""
    request_id: str = ""
    is_preflight: bool = False

    @property
    def api_id(self) -> str:
        """
        The ID of the API in the address, '' for a custom domain or no address.
        """
        found = _API_HOST_RE.match(self.host)
        return found.group(1) if found else ""

    @property
    def is_custom_domain(self) -> bool:
        return bool(self.host) and not self.api_id


@dataclass(frozen=True)
class CalledPlace:
    """
    Where an address leads: the stage it names ('' when it names none), the path a route is matched against, and whether
    the stage's name was written into a custom domain's path, where it doesn't belong.
    """

    stage: str
    path: str
    repeats_stage: bool = False


def without_secrets(text: str) -> str:
    """
    A paste without the values of its Authorization, API key and cookie headers, or any JSON web token.
    """
    return _JWT_RE.sub("(token)", _SECRET_RE.sub(r"\1(hidden)", text or ""))


def _first(patterns: tuple[re.Pattern[str], ...], text: str) -> str:
    return next((found.group(1) for found in (pattern.search(text) for pattern in patterns) if found), "")


def error_kind(text: str, status: int | None) -> str:
    """
    Which error some words and a status are: the words first, since one status (403) stands for many errors.
    """
    for kind, words in _WORDS:
        if words.search(text):
            return kind
    if status in _STATUS_KINDS:
        return _STATUS_KINDS[status]
    return next((kind for kind, words in _LATE_WORDS if words.search(text)), NOTHING)


def _request_id(text: str) -> str:
    header = _ID_HEADER_RE.search(text)
    if header:
        return header.group(1)
    found = _UUID_RE.search(text)
    if found:
        return found.group(0)
    lone = text.strip()
    is_id = _LONE_ID_RE.fullmatch(lone) and any(char.isdigit() or char == "=" for char in lone)
    return lone if is_id else ""


def _method(text: str) -> str:
    named = _first(_METHOD_RES, text).upper()
    return named or ("POST" if _SENDS_BODY_RE.search(f"{text} ") else "")


def _called_url(text: str, origin: str) -> str:
    urls = [url.rstrip(".,;)") for url in _URL_RE.findall(text)]
    return next((url for url in urls if url.rstrip("/") != origin.rstrip("/")), "")


def read_error(pasted: str) -> SaidError:
    """
    What a caller saw, from whatever they pasted (see SaidError).
    """
    text = without_secrets(pasted)
    found = _ORIGIN_RE.search(text)
    origin = (found.group(1) or found.group(2)) if found else ""
    parts = urlsplit(_called_url(text, origin))
    lone_path = _PATH_RE.search(text)
    path = parts.path or (lone_path.group(1).split("?")[0] if lone_path else "")
    without_urls = _URL_RE.sub(" ", _UUID_RE.sub(" ", text))
    status = next((int(each.group(1)) for each in (pattern.search(without_urls) for pattern in _STATUS_RES) if each), None)
    return SaidError(error_kind(text, status), status, _method(text), (parts.hostname or "").lower(), path, origin,
                     _request_id(text), "preflight" in text.lower())


def from_call(said: SaidError, call: Call) -> SaidError:
    """
    The same error with what its line in the access log says, which is surer than the paste.
    """
    kind = error_kind(f"{call.error} {call.integration_error} {call.error_type}", call.status)
    return replace(said, kind=kind if call.failed else said.kind, status=call.status, method=call.method or said.method,
                   request_id=call.request_id or said.request_id)


def _after(path: str, prefix: str) -> str | None:
    """
    What follows `prefix` in a path ('/orders' after 'prod' in '/prod/orders'), None when it doesn't start with it.
    """
    head = f"/{prefix.strip('/')}"
    if path == head:
        return "/"
    return path[len(head):] if path.startswith(f"{head}/") else None


def _through_domain(setup: ApiSetup, said: SaidError) -> CalledPlace | None:
    for mapping in sorted(setup.domains, key=lambda each: -len(each.base_path)):
        if mapping.domain.lower() != said.host:
            continue
        rest = _after(said.path, mapping.base_path) if mapping.base_path else said.path
        if rest is not None:
            again = _after(rest, mapping.stage)
            return CalledPlace(mapping.stage, rest, again is not None and not routes_at(setup.api.routes, rest))
    return None


def called_place(setup: ApiSetup, said: SaidError) -> CalledPlace:
    """
    Which stage and path an address leads to: the API's own address starts with the stage's name, a custom domain with
    its mapping's path, and a path on its own may have either.
    """
    if said.is_custom_domain:
        return _through_domain(setup, said) or CalledPlace("", said.path)
    names = [stage.name for stage in setup.api.stages if stage.name != DEFAULT_STAGE]
    for name in names:
        rest = _after(said.path, name)
        if rest is not None and (said.api_id or not routes_at(setup.api.routes, said.path)):
            return CalledPlace(name, rest)
    has_default = any(stage.name == DEFAULT_STAGE for stage in setup.api.stages)
    if said.api_id and not has_default and said.path.strip("/"):
        first, _, rest = said.path.lstrip("/").partition("/")
        return CalledPlace(first, f"/{rest}")
    return CalledPlace(DEFAULT_STAGE if said.api_id and has_default else "", said.path)


def is_other_api(api: Api, said: SaidError) -> bool:
    """
    Whether the address in the paste is another API's.
    """
    return bool(said.api_id) and said.api_id != api.id
