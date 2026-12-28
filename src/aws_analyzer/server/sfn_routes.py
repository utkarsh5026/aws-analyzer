"""
The routes of Step Functions' pages: GET /api/stepfunctions/machines[?step=list|numbers][&refresh=true], the region's
state machine list read in two steps (sfn_list.py), GET /api/stepfunctions/machines/<machine>[?days=7][&refresh=true],
a state machine's page, and GET .../marks?by=failures|timings|execution[&execution=<name or ARN>][&days=7]
[&refresh=true], what colours its graph (sfn_pages.py), GET /api/stepfunctions/executions/<machine>?days= and GET
/api/stepfunctions/execution?machine=&ref=[&started=], its Executions tab's list and one execution inspected
(sfn_executions.py), GET /api/stepfunctions/step-event?machine=&ref=&step=, the event a step sent its Lambda function
(sfn_step_event.py), GET /api/stepfunctions/compare?machine=&ref=[&other=], that execution beside another
(sfn_compare.py), GET /api/stepfunctions/failures/<machine>?days=, its Failures tab (sfn_failures.py), GET
/api/stepfunctions/why/<machine>?days=, what Nim says of why it fails, read only when it's asked, and GET
/api/stepfunctions/definition/<machine>, its definition for the code editor (sfn_definition.py), and GET and POST
/api/stepfunctions/start/<machine>, its Start tab, the one route here that changes something (sfn_start.py). sfn_list,
sfn_pages, sfn_executions and sfn_start, and the stepfunctions analyzer with them, are imported the first time they're asked for,
so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException, Request
from pydantic import BaseModel

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _error_code, _Hint
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "stepfunctions"
MARKS_SUFFIX = "/marks"
_NOT_FOUND = 404
_CONFLICT = 409
_MACHINE_IN_ARN = 6
_AWS_REFUSED = 502
_MISSING = {"StateMachineDoesNotExist": "The State machines list has the region's.",
            "ExecutionDoesNotExist": "The state machine's Executions tab lists the ones there are."}


def _sfn_pages() -> ModuleType:
    from . import sfn_pages

    return sfn_pages


def _sfn_executions() -> ModuleType:
    from . import sfn_executions

    return sfn_executions


def _sfn_definition() -> ModuleType:
    from . import sfn_definition

    return sfn_definition


def _sfn_compare() -> ModuleType:
    from . import sfn_compare

    return sfn_compare


def _sfn_start() -> ModuleType:
    from . import sfn_start

    return sfn_start


def _sfn_list() -> ModuleType:
    from . import sfn_list

    return sfn_list


class StartRequest(BaseModel):
    """
    POST .../start/<machine>'s body: the input as typed ('' sends {}) and the execution's name ('' lets Step Functions
    pick one).
    """

    input: str = ""
    name: str = ""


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
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def _add_start_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None], *,
                      started: Callable[[], None]) -> None:
    """
    What a state machine's Start tab starts from, whether an execution would be allowed all the way
    (StepFunctionsAnalyzer.access_to_start), and the start itself (see sfn_start.py): 400 for one that can't be
    started, 409 for a name that's taken. `started` is called once one has.
    """
    path = f"/api/{SERVICE}/start/{{machine:path}}"

    @app.get(path, dependencies=[Depends(check_token)])
    def start_setup(machine: str, execution: str = "", started: str = "") -> dict[str, Any]:
        return _answer(lambda: _sfn_start().start_setup(runner.core(SERVICE), machine, execution=execution,
                                                        started=started))

    @app.get(f"/api/{SERVICE}/start-access/{{machine:path}}", dependencies=[Depends(check_token)])
    def start_access(machine: str) -> dict[str, Any]:
        return _answer(lambda: runner.core(SERVICE).access_to_start(machine))

    @app.post(path, dependencies=[Depends(check_token)])
    def start(machine: str, asked: StartRequest) -> dict[str, Any]:
        module = _sfn_start()

        def start_it() -> Any:
            return module.start_execution(runner.core(SERVICE), machine, text=asked.input, execution_name=asked.name)

        try:
            answer = _answer(start_it)
        except HTTPException as exc:
            if isinstance(exc.__cause__, module.NameUsed):
                raise HTTPException(status_code=_CONFLICT, detail=exc.detail) from exc
            raise
        started()
        machine_name = answer["arn"].split(":")[_MACHINE_IN_ARN]
        runner.executions.follow(machine_name, answer["arn"], answer["name"])
        return answer


def _add_definition_route(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    A state machine's definition for the code editor (see sfn_definition.py).
    """
    @app.get(f"/api/{SERVICE}/definition/{{machine:path}}", dependencies=[Depends(check_token)])
    def definition(machine: str) -> dict[str, Any]:
        return _answer(lambda: _sfn_definition().read_definition(runner.core(SERVICE), machine))


def _add_execution_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None],
                          pages: _LazyPages) -> None:
    """
    A state machine's executions listed and inspected (see sfn_executions.py), and why they fail (see
    sfn_failures.py), all from one ExecutionReads made the first time one is asked for. A start drops what it and `pages`
    keep.
    """
    reads: list[Any] = []

    def kept_reads() -> Any:
        if not reads:
            reads.append(_sfn_executions().ExecutionReads(runner))
        return reads[0]

    @app.get(f"/api/{SERVICE}/executions/{{machine:path}}", dependencies=[Depends(check_token)])
    def execution_list(machine: str, days: int = 7, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().executions(machine, days=days, until=read_until(until), refresh=refresh))

    @app.get(f"/api/{SERVICE}/failures/{{machine:path}}", dependencies=[Depends(check_token)])
    def failure_cases(machine: str, days: int = 7, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().failures(machine, days=days, until=read_until(until), refresh=refresh))

    @app.get(f"/api/{SERVICE}/why/{{machine:path}}", dependencies=[Depends(check_token)])
    def why_failing(machine: str, days: int = 7, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().why(machine, days=days, until=read_until(until), refresh=refresh))

    @app.get(f"/api/{SERVICE}/execution", dependencies=[Depends(check_token)])
    def one_execution(machine: str, ref: str, started: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_reads().execution(machine, ref, started=started, refresh=refresh))

    @app.get(f"/api/{SERVICE}/step-event", dependencies=[Depends(check_token)])
    def event_of_step(machine: str, ref: str, step: int, state: str = "", started: str = "") -> dict[str, Any]:
        return _answer(lambda: kept_reads().step_event(machine, ref, step, state=state, started=started))

    @app.get(f"/api/{SERVICE}/compare", dependencies=[Depends(check_token)])
    def compared(request: Request, machine: str, ref: str, days: int = 7, refresh: bool = False) -> dict[str, Any]:
        texts = {key: request.query_params.get(key, "") for key in ("other", "started")}
        asked = _sfn_compare().PairAsked(ref, days=days, until=read_until(request.query_params.get("until", "")), **texts)
        return _answer(lambda: kept_reads().compare(machine, asked, refresh=refresh))

    def forget_kept() -> None:
        kept_reads().forget()
        pages.get().forget()

    _add_start_routes(app, runner, check_token, started=forget_kept)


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
    def machine_list(step: str = "list", days: int | None = None, until: str = "",
                     refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_lister().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                  **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/machines/{{machine:path}}", dependencies=[Depends(check_token)])
    def machine_page(  # noqa: PLR0913
        machine: str, days: int = 7, until: str = "", refresh: bool = False, by: str = "", execution: str = "",
    ) -> dict[str, Any]:
        if machine.endswith(MARKS_SUFFIX):
            name = machine.removesuffix(MARKS_SUFFIX)
            return _answer(lambda: pages.get().marks(name, by=by, execution=execution, days=days,
                                                     until=read_until(until), refresh=refresh))
        return _answer(lambda: pages.get().page(machine, days=days, until=read_until(until), refresh=refresh))

    _add_definition_route(app, runner, check_token)
    _add_execution_routes(app, runner, check_token, pages)
