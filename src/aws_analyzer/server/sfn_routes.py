"""
The routes of Step Functions' pages: GET /api/stepfunctions/machines[?step=list|numbers][&refresh=true], the region's
state machine list read in two steps (sfn_list.py), GET /api/stepfunctions/machines/<machine>[?days=7][&refresh=true],
a state machine's page, and GET .../marks?by=failures|timings|execution[&execution=<name or ARN>][&days=7]
[&refresh=true], what colours its graph (sfn_pages.py), GET /api/stepfunctions/executions/<machine>?days= and GET
/api/stepfunctions/execution?machine=&ref=[&started=], its Executions tab's list and one execution inspected
(sfn_executions.py), and GET /api/stepfunctions/failures/<machine>?days=, its Failures tab (sfn_failures.py). sfn_list,
sfn_pages and sfn_executions, and the stepfunctions analyzer with them, are imported the first time they're asked for,
so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code, _Hint
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "stepfunctions"
MARKS_SUFFIX = "/marks"
_NOT_FOUND = 404
_AWS_REFUSED = 502
_MISSING = {"StateMachineDoesNotExist": "overview() lists the region's state machines.",
            "ExecutionDoesNotExist": "executions() lists the state machine's executions."}


def _sfn_pages() -> ModuleType:
    from . import sfn_pages

    return sfn_pages


def _sfn_executions() -> ModuleType:
    from . import sfn_executions

    return sfn_executions


def _sfn_list() -> ModuleType:
    from . import sfn_list

    return sfn_list


class _LazyPages:
    """
    The runner's MachinePages, made the first time a page is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _sfn_pages().MachinePages(self.runner)
        return self._pages


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for a state machine or execution that isn't there (with the close names), 400
    for input that can't be read, 502 for another refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        code = _error_code(exc)
        message = exc.response.get("Error", {}).get("Message", "")
        if code in _MISSING:
            raise HTTPException(status_code=_NOT_FOUND, detail=f"{message} {_MISSING[code]}".strip()) from exc
        words = f"AWS refused it ({code}): {message}".rstrip(": ")
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def _add_execution_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    A state machine's executions listed and inspected (see sfn_executions.py), and why they fail (see
    sfn_failures.py), all from one ExecutionReads made the first time one is asked for.
    """
    reads: list[Any] = []

    def kept_reads() -> Any:
        if not reads:
            reads.append(_sfn_executions().ExecutionReads(runner))
        return reads[0]

    @app.get(f"/api/{SERVICE}/executions/{{machine:path}}", dependencies=[Depends(check_token)])
    def execution_list(machine: str, days: int = 7, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().executions(machine, days=days, refresh=refresh))

    @app.get(f"/api/{SERVICE}/failures/{{machine:path}}", dependencies=[Depends(check_token)])
    def failure_cases(machine: str, days: int = 7, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().failures(machine, days=days, refresh=refresh))

    @app.get(f"/api/{SERVICE}/execution", dependencies=[Depends(check_token)])
    def one_execution(machine: str, ref: str, started: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().execution(machine, ref, started=started, refresh=refresh))


def add_sfn_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's state machines as a list read in two steps (see sfn_list.py), one state machine as one page of data,
    what colours its graph (see sfn_pages.py), and its executions (_add_execution_routes). The state machine is the
    rest of the path, so an ARN, with its colons, arrives whole; a path ending in /marks asks for the colouring.
    """
    pages = _LazyPages(runner)
    lister: list[Any] = []

    def kept_lister() -> Any:
        if not lister:
            lister.append(_sfn_list().MachineLister())
        return lister[0]

    @app.get(f"/api/{SERVICE}/machines", dependencies=[Depends(check_token)])
    def machine_list(step: str = "list", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_lister().read(runner.core(SERVICE), step=step, refresh=refresh))

    @app.get(f"/api/{SERVICE}/machines/{{machine:path}}", dependencies=[Depends(check_token)])
    def machine_page(machine: str, days: int = 7, refresh: bool = False, by: str = "",
                     execution: str = "") -> dict[str, Any]:
        if machine.endswith(MARKS_SUFFIX):
            name = machine.removesuffix(MARKS_SUFFIX)
            return _answer(lambda: pages.get().marks(name, by=by, execution=execution, days=days, refresh=refresh))
        return _answer(lambda: pages.get().page(machine, days=days, refresh=refresh))

    _add_execution_routes(app, runner, check_token)
