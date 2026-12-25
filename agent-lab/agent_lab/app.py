"""
The lab's server: the page (site/, built from web/) and what it asks for.

- GET /api/lab: the model, what a test can be and the tests so far. POST /api/model: gives the agent a model.
- POST /api/tests: starts a test. GET /api/tests/<id>?after=<n>: its summary and its events past the first n, answered
  as soon as there is one (a long poll, so it's live through any proxy, a SageMaker notebook's included).
- DELETE /api/tests/<id>: stops it.

The page opens with ?token= once, then a cookie; the API takes the token in a header, which another site can't add.
"""

from __future__ import annotations

import hmac
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypeVar

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .lab import CantTest, Lab, LabBusy
from .trials import TrialPlan

SITE = Path(__file__).parent / "site"
POLL_SECONDS = 10.0
TOKEN_PLACE = "__TOKEN__"
SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                               "font-src 'self' data:; img-src 'self' data:; connect-src 'self'; base-uri 'none'; "
                               "form-action 'none'; frame-ancestors 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}
Result = TypeVar("Result")


class TestAsked(BaseModel):
    """
    POST /api/tests' body: a TrialPlan, and the saved models that answer and that write and mark ('' for the default).
    """

    service: str = "lambda"
    questions: int = 8
    side_by_side: int = 3
    usd: float | None = None
    model: str = ""
    marker: str = ""


class ModelAsked(BaseModel):
    """
    POST /api/model's body, as AgentAnalyzer.use_model() takes it; an empty box is left out.
    """

    provider: str
    model: str = ""
    endpoint: str = ""
    api_key: str = ""
    api_version: str = ""


def _or_refused(work: Callable[[], Result]) -> Result:
    """
    What the work returns, or the refusal as the page reads it: 400 with why, 409 while a test runs.
    """
    try:
        return work()
    except LabBusy as exc:
        raise HTTPException(409, str(exc)) from exc
    except (CantTest, ValueError) as exc:
        raise HTTPException(400, str(exc)) from exc


def _add_api(app: FastAPI, lab: Lab, check_token: Callable[..., None]) -> None:
    """
    The /api routes (see the module's docstring).
    """
    guarded = [Depends(check_token)]

    def found(test_id: str) -> Any:
        test = lab.get(test_id)
        if test is None:
            raise HTTPException(404, "The lab doesn't have that test: it keeps the newest ones until it stops.")
        return test

    @app.get("/api/lab", dependencies=guarded)
    def options() -> dict[str, Any]:
        return lab.options()

    @app.post("/api/model", dependencies=guarded)
    def use_model(asked: ModelAsked) -> dict[str, Any]:
        settings = {name: getattr(asked, name) or None for name in ("endpoint", "api_key", "api_version")}
        _or_refused(lambda: lab.use_model(asked.provider, asked.model.strip(), **settings))
        return lab.options()

    @app.post("/api/tests", dependencies=guarded)
    def start(asked: TestAsked) -> dict[str, Any]:
        def begin() -> dict[str, Any]:
            plan = TrialPlan(asked.service, asked.questions, asked.side_by_side, asked.usd)
            return lab.start(plan, model=asked.model, marker=asked.marker).summary()

        return _or_refused(begin)

    @app.get("/api/tests/{test_id}", dependencies=guarded)
    def follow(test_id: str, after: int = 0) -> dict[str, Any]:
        test = found(test_id)
        events = test.events_after(max(0, after), POLL_SECONDS)
        return {"test": test.summary(), "events": events}

    @app.delete("/api/tests/{test_id}", dependencies=guarded)
    def stop(test_id: str) -> dict[str, Any]:
        test = found(test_id)
        test.stop.set()
        return test.summary()


def create_app(lab: Lab, token: str, *, cookie: str = "agent-lab") -> FastAPI:
    """
    The lab's site for one Lab, opened with this token.
    """
    app = FastAPI(title="Agent Lab", docs_url=None, redoc_url=None, openapi_url=None)

    def is_token(given: str | None) -> bool:
        return given is not None and hmac.compare_digest(given.encode(), token.encode())

    def check_token(x_agent_lab_token: str | None = Header(None)) -> None:
        if not is_token(x_agent_lab_token):
            raise HTTPException(401, "Open the lab with the link the terminal printed.")

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next: Callable[..., Any]) -> Response:
        response = await call_next(request)
        response.headers.update(SECURITY_HEADERS)
        if not request.url.path.startswith("/assets/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/", response_class=HTMLResponse)
    def page(request: Request) -> HTMLResponse:
        given = request.query_params.get("token")
        if not (is_token(given) or is_token(request.cookies.get(cookie))):
            return HTMLResponse("<p>Open the lab with the link the terminal printed: it holds a token.</p>", 401)
        html = (SITE / "index.html").read_text(encoding="utf-8")
        answer = HTMLResponse(html.replace(json.dumps(TOKEN_PLACE), json.dumps(token)))
        answer.set_cookie(cookie, token, httponly=True, samesite="strict")
        return answer

    _add_api(app, lab, check_token)
    app.mount("/assets", StaticFiles(directory=SITE / "assets", check_dir=False), name="assets")
    return app
