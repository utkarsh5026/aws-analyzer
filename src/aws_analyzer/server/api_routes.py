"""
The routes of API Gateway's pages: GET /api/apigateway/apis[?step=list|numbers][&refresh=true], the region's API
list read in two steps (apigw_list.py), and GET /api/apigateway/apis/<api>[?stage=][&days=7][&refresh=true], an API's
page (api_pages.py), and GET /api/apigateway/api-tabs/<tab>/<api>[?stage=][&since=24h][&until=][&refresh=true],
one of its other tabs (api_tabs.py); its Why, Test, Check-up and What changed tabs are api_check_routes.py's. apigw_list,
api_pages, api_tabs and api_checks, and the apigateway analyzer with them, are
imported the first time they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _error_code, _Hint
from .api_check_routes import _api_checks, add_check_routes
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "apigateway"
_NOT_FOUND = 404
_AWS_REFUSED = 502
_MISSING_API = ("NotFoundException",)
WINDOWED_TABS = ("errors", "performance", "calls")


def _api_pages() -> ModuleType:
    from . import api_pages

    return api_pages


def _api_tabs() -> ModuleType:
    from . import api_tabs

    return api_tabs


def _apigw_list() -> ModuleType:
    from . import apigw_list

    return apigw_list


class _LazyPages:
    """
    The runner's ApiPages, ApiTabs and ApiChecks, made the first time a page or tab is asked for, sharing one ApiReads.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None
        self._tabs: Any = None
        self._checks: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _api_pages().ApiPages(self.runner)
        return self._pages

    def tabs(self) -> Any:
        if self._tabs is None:
            self._tabs = _api_tabs().ApiTabs(self.get().reads)
        return self._tabs

    def checks(self) -> Any:
        if self._checks is None:
            self._checks = _api_checks().ApiChecks(self.get().reads)
        return self._checks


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
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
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
    add_check_routes(app, pages.checks, _answer, check_token)
    lister: list[Any] = []

    def kept_lister() -> Any:
        if not lister:
            lister.append(_apigw_list().ApiLister())
        return lister[0]

    @app.get(f"/api/{SERVICE}/apis", dependencies=[Depends(check_token)])
    def api_list(step: str = "list", days: int | None = None, until: str = "",
                 refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_lister().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                  **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/api-tabs/{{tab}}/{{api:path}}", dependencies=[Depends(check_token)])
    def api_tab(  # noqa: PLR0913
        tab: str, api: str, stage: str = "", since: str = "24h", until: str = "", refresh: bool = False,
    ) -> dict[str, Any]:
        def read() -> Any:
            tabs = pages.tabs()
            if tab in WINDOWED_TABS:
                window = _api_tabs().Window(stage, since, until)
                return getattr(tabs, tab)(api, window, refresh=refresh)
            if tab == "routes":
                return tabs.routes(api, stage=stage, refresh=refresh)
            if tab == "stages":
                return tabs.stages(api, refresh=refresh)
            raise _Hint(f"An API's page has no tab {tab!r}: its tabs are errors, performance, calls, routes and "
                        "stages.")

        return _answer(read)

    @app.get(f"/api/{SERVICE}/apis/{{api:path}}", dependencies=[Depends(check_token)])
    def api_page(api: str, stage: str = "", days: int = 7, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().page(api, stage=stage, days=days, until=read_until(until), refresh=refresh))
