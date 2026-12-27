"""
The routes of an API's Why, Test, Check-up and What changed tabs (api_checks.py), under /api/apigateway/api-checks/:

    GET  why/<api>[?stage=][&kind=][&route=]         where calls stop, and why they get one kind of error
    POST why/<api>                                   why one call failed, from what its caller pasted
    GET  test/<api>[?stage=]                         every route, with how far a call would get
    GET  access/<api>?route=[&stage=]                whether a signed call to a route would be let in
    POST test/<api>                                  one test call: GET, HEAD or OPTIONS, 400 for any other
    GET  trace/<api>?request=[&stage=]               what a test left in the logs
    GET  checkup/<api>[?stage=]                      every route at every check
    POST checkup/<api>                               the check-up's safe tests: the routes that only read, called once
    GET  changes/<api>[?stage=][&other=][&days=7][&until=]    what changed

What's pasted and the token of a test come in a POST's body, so they're in no address and no log.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from fastapi import Depends, FastAPI
from pydantic import BaseModel, Field

from .._kit.days import read_until

PASTE_MOST = 20_000
TOKEN_MOST = 12_000


def _api_checks() -> ModuleType:
    from . import api_checks

    return api_checks


class Pasted(BaseModel):
    """
    POST why/<api>'s body: what the caller saw, the stage, and the route when it's known.
    """

    text: str = Field(max_length=PASTE_MOST)
    stage: str = ""
    route: str = ""


class TestCall(BaseModel):
    """
    POST test/<api>'s body: the route, the values its path needs, the query as typed, the token and key (used for this
    call and kept nowhere), the web page's origin to call as, and how many times to send it.
    """

    __test__ = False

    route: str
    stage: str = ""
    params: dict[str, str] = Field(default_factory=dict)
    query: str = Field(default="", max_length=4_000)
    token: str = Field(default="", max_length=TOKEN_MOST, repr=False)
    api_key: str = Field(default="", max_length=1_000, repr=False)
    origin: str = Field(default="", max_length=500)
    times: int = 1


class CheckedStage(BaseModel):
    """
    POST checkup/<api>'s body: the stage to test.
    """

    stage: str = ""


def add_check_routes(app: FastAPI, checks: Callable[[], Any], answer: Callable[..., dict[str, Any]],
                     check_token: Callable[..., None]) -> None:
    """
    The tabs' routes (see the module's docstring). `checks` gives the runner's ApiChecks, made on first use, and
    `answer` turns a read into the API's answer, its errors into words.
    """
    base, guarded = "/api/apigateway/api-checks", [Depends(check_token)]

    @app.get(f"{base}/why/{{api:path}}", dependencies=guarded)
    def why(api: str, stage: str = "", kind: str = "", route: str = "", refresh: bool = False) -> dict[str, Any]:
        return answer(lambda: checks().why_kind(api, kind=kind, stage=stage, route=route, refresh=refresh))

    @app.post(f"{base}/why/{{api:path}}", dependencies=guarded)
    def why_text(api: str, said: Pasted) -> dict[str, Any]:
        return answer(lambda: checks().why_text(api, text=said.text, stage=said.stage, route=said.route))

    @app.get(f"{base}/test/{{api:path}}", dependencies=guarded)
    def test(api: str, stage: str = "", refresh: bool = False) -> dict[str, Any]:
        return answer(lambda: checks().test(api, stage=stage, refresh=refresh))

    @app.get(f"{base}/access/{{api:path}}", dependencies=guarded)
    def access(api: str, route: str, stage: str = "") -> dict[str, Any]:
        return answer(lambda: checks().access(api, stage=stage, route=route))

    @app.post(f"{base}/test/{{api:path}}", dependencies=guarded)
    def send(api: str, call: TestCall) -> dict[str, Any]:
        ask = _api_checks().TestAsk(call.params, call.query, call.token, call.api_key, call.origin)
        return answer(lambda: checks().send(api, stage=call.stage, route=call.route, ask=ask, times=call.times))

    @app.get(f"{base}/trace/{{api:path}}", dependencies=guarded)
    def trace(api: str, request: str, stage: str = "") -> dict[str, Any]:
        return answer(lambda: checks().trace(api, stage=stage, request_id=request))

    @app.get(f"{base}/checkup/{{api:path}}", dependencies=guarded)
    def checkup(api: str, stage: str = "", refresh: bool = False) -> dict[str, Any]:
        return answer(lambda: checks().checkup(api, stage=stage, refresh=refresh))

    @app.post(f"{base}/checkup/{{api:path}}", dependencies=guarded)
    def safe_tests(api: str, asked: CheckedStage) -> dict[str, Any]:
        module = _api_checks()
        return answer(lambda: module.SafeTests(checks().safe_tests(api, stage=asked.stage)))

    @app.get(f"{base}/changes/{{api:path}}", dependencies=guarded)
    def changes(  # noqa: PLR0913
        api: str, stage: str = "", other: str = "", days: int = 7, until: str = "", refresh: bool = False,
    ) -> dict[str, Any]:
        return answer(lambda: checks().changes(api, stage=stage, other=other, days=days, until=read_until(until),
                                               refresh=refresh))
