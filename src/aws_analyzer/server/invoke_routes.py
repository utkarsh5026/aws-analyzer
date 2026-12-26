"""
The routes of a Lambda function's Invoke tab (lambda_invoke.py): GET /api/lambda_functions/functions/<name>/invoke/setup
(what the tab starts from), .../invoke/access (whether you may run it, from a dry run) and POST .../invoke (the call, as a job the page follows like any other: its events are
'sent', 'lines', 'invoked', 'note' and 'done'). lambda_invoke, and the lambda_functions analyzer with it, is imported
the first time one is asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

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


def _lambda_invoke() -> ModuleType:
    from . import lambda_invoke

    return lambda_invoke


class _LazyInvokes:
    """
    The runner's LambdaInvokes, made the first time the Invoke tab asks for anything.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._invokes: Any = None

    def get(self) -> Any:
        if self._invokes is None:
            self._invokes = _lambda_invoke().LambdaInvokes(self.runner)
        return self._invokes


class InvokeRequest(BaseModel):
    """
    POST .../invoke's body: the event as typed ('' sends {}), what to run ('' for $LATEST, an alias or a version), the
    region, and whether only to check the permission.
    """

    event: str = ""
    qualifier: str = ""
    region: str = ""
    dry_run: bool = False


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
    GET .../invoke/setup[?region=], GET .../invoke/access[?qualifier=&region=] and POST .../invoke (see the module's docstring). The call answers at once with its
    job; 400 for an event that can't be sent, 409 while a call to the same function is under way.
    """
    base = f"/api/{SERVICE}/functions/{{name}}/invoke"
    invokes = _LazyInvokes(runner)

    @app.get(f"{base}/setup", dependencies=[Depends(check_token)])
    def setup(name: str, region: str = "") -> dict[str, Any]:
        return _setup_answer(lambda: invokes.get().setup(name, region or None), name)

    @app.get(f"{base}/access", dependencies=[Depends(check_token)])
    def access(name: str, qualifier: str = "", region: str = "") -> dict[str, Any]:
        core = runner.core(SERVICE)
        return _setup_answer(
            lambda: core.invoke_access(name, qualifier=qualifier or None, region=region or None), name)

    @app.post(base, dependencies=[Depends(check_token)])
    def call(name: str, asked: InvokeRequest) -> dict[str, Any]:
        module = _lambda_invoke()
        request = module.InvokeAsked(name, event=asked.event, qualifier=asked.qualifier,
                                     region=asked.region or None, dry_run=asked.dry_run)
        try:
            job = invokes.get().start(request)
        except module.InvokeBusy as exc:
            raise HTTPException(status_code=_CONFLICT, detail=str(exc)) from exc
        except module.CantInvoke as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"job": job.summary()}
