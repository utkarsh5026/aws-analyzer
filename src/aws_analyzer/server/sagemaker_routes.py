"""
The routes of SageMaker's tabs (sagemaker_pages.py), each GET /api/sagemaker_env/<tab> with ?refresh=true to read it
again: disk[?path=], envs, running, notebook?name= (one notebook's settings), training[?since=7d], job?name=,
endpoints[?days=30], pipelines, run?pipeline=[&run=] and access[?days=30]. The module, and the sagemaker_env analyzer
with it, is imported the first time it's asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _Hint
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "sagemaker_env"
TRAIL_DAYS = 90
"""
How far back CloudTrail's event history goes.
"""
_NOT_FOUND = 404
_AWS_REFUSED = 502
_IN_THE_PAGE = (
    ("training_jobs() lists the recent ones.", "The Training jobs tab lists the recent ones."),
    ("pipelines() lists the ones that have.", "the Pipelines tab lists the ones that have."),
    ("pipelines() lists them.", "the Pipelines tab lists them."),
    ("pipelines() shows its runs.", "the Pipelines tab shows its runs."),
)


def _sagemaker_pages() -> ModuleType:
    from . import sagemaker_pages

    return sagemaker_pages


def _in_page(words: str) -> str:
    """
    A sentence of the analyzer's with the calls it names said as the page's tabs.
    """
    for call, tab in _IN_THE_PAGE:
        words = words.replace(call, tab)
    return words


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for a job, pipeline or run that isn't there, 400 for what can't be read as
    asked, 502 for a refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=_in_page(str(exc))) from exc
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=400, detail=_in_page(str(exc))) from exc
    except ClientError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


class _LazyPages:
    """
    The runner's SageMakerPages, made the first time a tab is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _sagemaker_pages().SageMakerPages(self.runner)
        return self._pages


def add_sagemaker_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The notebook's own tabs, then the account's.
    """
    pages = _LazyPages(runner)
    _add_notebook_routes(app, pages, check_token)
    _add_account_routes(app, pages, check_token)


def _add_notebook_routes(app: FastAPI, pages: _LazyPages, check_token: Callable[..., None]) -> None:
    @app.get(f"/api/{SERVICE}/disk", dependencies=[Depends(check_token)])
    def sagemaker_disk(path: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().disk(path=path, refresh=refresh))

    @app.get(f"/api/{SERVICE}/envs", dependencies=[Depends(check_token)])
    def sagemaker_envs(refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().envs(refresh=refresh))


def _add_account_routes(app: FastAPI, pages: _LazyPages, check_token: Callable[..., None]) -> None:
    @app.get(f"/api/{SERVICE}/running", dependencies=[Depends(check_token)])
    def sagemaker_running(refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().running(refresh=refresh))

    @app.get(f"/api/{SERVICE}/notebook", dependencies=[Depends(check_token)])
    def sagemaker_notebook(name: str) -> dict[str, Any]:
        return _answer(lambda: pages.get().notebook(name))

    @app.get(f"/api/{SERVICE}/training", dependencies=[Depends(check_token)])
    def sagemaker_training(since: str = "7d", until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().training(since=since, until=until, refresh=refresh))

    @app.get(f"/api/{SERVICE}/job", dependencies=[Depends(check_token)])
    def sagemaker_job(name: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().job(name, refresh=refresh))

    @app.get(f"/api/{SERVICE}/endpoints", dependencies=[Depends(check_token)])
    def sagemaker_endpoints(days: int = 30, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().endpoints(days=days, until=read_until(until), refresh=refresh))

    @app.get(f"/api/{SERVICE}/pipelines", dependencies=[Depends(check_token)])
    def sagemaker_pipelines(refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().pipelines(refresh=refresh))

    @app.get(f"/api/{SERVICE}/run", dependencies=[Depends(check_token)])
    def sagemaker_run(pipeline: str, run: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().run(pipeline, run, refresh=refresh))

    @app.get(f"/api/{SERVICE}/access", dependencies=[Depends(check_token)])
    def sagemaker_access(days: int = 30, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().access(days=days, until=read_until(until, keeps=TRAIL_DAYS),
                                                refresh=refresh))
