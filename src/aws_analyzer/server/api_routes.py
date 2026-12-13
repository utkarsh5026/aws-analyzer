"""
The routes of API Gateway's pages: GET /api/apigateway/apis[?step=list|numbers][&refresh=true], the region's API
list read in two steps (apigw_list.py), and GET /api/apigateway/apis/<api>[?stage=][&days=7][&refresh=true], an API's
page (api_pages.py). apigw_list and api_pages, and the apigateway analyzer with them, are imported the first time
they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code, _Hint
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "apigateway"
_NOT_FOUND = 404
_AWS_REFUSED = 502
_MISSING_API = ("NotFoundException",)


def _api_pages() -> ModuleType:
    from . import api_pages

    return api_pages


def _apigw_list() -> ModuleType:
    from . import apigw_list

    return apigw_list


class _LazyPages:
    """
    The runner's ApiPages, made the first time a page is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _api_pages().ApiPages(self.runner)
        return self._pages


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for an API or stage that isn't there (with the close names), 400 for a window
    that can't be read, 502 for another refusal from AWS, in words.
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
        if code in _MISSING_API:
            raise HTTPException(status_code=_NOT_FOUND, detail=f"{message} apis() lists the region's APIs.") from exc
        words = f"AWS refused it ({code}): {message}".rstrip(": ")
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_api_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's APIs as a list read in two steps (see apigw_list.py), and one API as one page of data (see
    api_pages.py). The name is the rest of the path, so 'orders-api/prod', which the analyzer reads as the API and its
    stage, arrives whole.
    """
    pages = _LazyPages(runner)
    lister: list[Any] = []

    def kept_lister() -> Any:
        if not lister:
            lister.append(_apigw_list().ApiLister())
        return lister[0]

    @app.get(f"/api/{SERVICE}/apis", dependencies=[Depends(check_token)])
    def api_list(step: str = "list", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_lister().read(runner.core(SERVICE), step=step, refresh=refresh))

    @app.get(f"/api/{SERVICE}/apis/{{api:path}}", dependencies=[Depends(check_token)])
    def api_page(api: str, stage: str = "", days: int = 7, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().page(api, stage=stage, days=days, refresh=refresh))
