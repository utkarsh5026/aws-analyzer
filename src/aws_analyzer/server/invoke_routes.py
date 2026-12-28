"""
The routes of a Lambda function's Invoke tab, under /api/lambda_functions/functions/<name>/invoke:

- GET .../setup: what the tab starts from (lambda_invoke.py), and GET .../access: whether you may run it, from a dry run.
- POST: a call, queued and answered at once with its number (invoke_calls.py).
- GET .../calls?board=&after=: the function's calls that changed since the page last looked; DELETE .../calls forgets
  the ones that are over, and DELETE .../calls/<number> takes back one still waiting.

Both modules, and the lambda_functions analyzer with them, are imported the first time one is asked for, so
`aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

import threading
from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from .._kit.errors import _aws_refusal, _error_code
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "lambda_functions"
_NOT_FOUND = "ResourceNotFoundException"
_AWS_REFUSED = 502
_CONFLICT = 409


def _invoke_calls() -> ModuleType:
    from . import invoke_calls

    return invoke_calls


class _LazyCalls:
    """
    The runner's LambdaCalls, made the first time the Invoke tab asks for any.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._calls: Any = None
        self._lock = threading.Lock()

    def get(self) -> Any:
        with self._lock:
            if self._calls is None:
                self._calls = _invoke_calls().LambdaCalls(self.runner)
            return self._calls


class InvokeRequest(BaseModel):
    """
    POST .../invoke's body: the event as typed ('' sends {}), what to run ('' for $LATEST, an alias or a version), the
    region, whether only to check the permission, and what the page calls the event (`label`).
    """

    event: str = ""
    qualifier: str = ""
    region: str = ""
    dry_run: bool = False
    label: str = ""


def _setup_answer(read: Callable[[], Any], name: str) -> dict[str, Any]:
    """
    The tab's setup as the API answers it: 404 for a function that isn't there, 502 for any other refusal from AWS.
    """
    try:
        return page_json(read())
    except ClientError as exc:
        code = _error_code(exc)
        if code == _NOT_FOUND:
            raise HTTPException(status_code=404, detail=f"There's no function {name} in that region.") from exc
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=f"AWS couldn't be reached ({type(exc).__name__}).") from exc


def add_invoke_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The routes the module's docstring lists. A call is refused with 400 for an event that can't be sent and 409 when
    too many wait; taking back one that was sent is a 409 too.
    """
    base = f"/api/{SERVICE}/functions/{{name}}/invoke"
    calls = _LazyCalls(runner)

    @app.get(f"{base}/setup", dependencies=[Depends(check_token)])
    def setup(name: str, region: str = "") -> dict[str, Any]:
        from .lambda_invoke import invoke_setup

        return _setup_answer(lambda: invoke_setup(runner.core(SERVICE), name, region or None), name)

    @app.get(f"{base}/access", dependencies=[Depends(check_token)])
    def access(name: str, qualifier: str = "", region: str = "") -> dict[str, Any]:
        core = runner.core(SERVICE)
        return _setup_answer(
            lambda: core.invoke_access(name, qualifier=qualifier or None, region=region or None), name)

    @app.post(base, dependencies=[Depends(check_token)])
    def call(name: str, asked: InvokeRequest) -> dict[str, Any]:
        module = _invoke_calls()
        request = module.InvokeAsked(name, event=asked.event, qualifier=asked.qualifier,
                                     region=asked.region or None, dry_run=asked.dry_run)
        try:
            made = calls.get().start(request, asked.label)
        except module.InvokeBusy as exc:
            raise HTTPException(status_code=_CONFLICT, detail=str(exc)) from exc
        except module.CantInvoke as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"number": made.number, "job": made.job.summary()}

    @app.get(f"{base}/calls", dependencies=[Depends(check_token)])
    def look(name: str, board: str = "", after: int = 0, region: str = "") -> dict[str, Any]:
        return calls.get().of(name, region or None).look(board, after)

    @app.delete(f"{base}/calls", dependencies=[Depends(check_token)])
    def clear(name: str, region: str = "") -> dict[str, Any]:
        made = calls.get().of(name, region or None)
        made.clear()
        return made.look()

    @app.delete(f"{base}/calls/{{number}}", dependencies=[Depends(check_token)])
    def cancel(name: str, number: int, region: str = "") -> dict[str, Any]:
        if not calls.get().cancel(number, name, region or None):
            raise HTTPException(status_code=_CONFLICT, detail="That call was sent already: it can't be taken back.")
        return calls.get().of(name, region or None).look()
