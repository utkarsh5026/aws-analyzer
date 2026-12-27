"""
The routes of the VPC pages: GET /api/vpc/vpcs[?step=list|traffic][&refresh=true], the region's VPC list read in two
steps (vpc_list.py), and GET /api/vpc/vpcs/<vpc>[?days=30][&until=2026-11-09][&refresh=true], a VPC's page
(vpc_pages.py). Both modules, and the vpc analyzer with them, are imported the first time they're asked for, so
`aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _error_code, _Hint
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "vpc"
_NOT_FOUND = 404
_AWS_REFUSED = 502
_MISSING_VPC = ("InvalidVpcID.NotFound", "InvalidVpcID.Malformed")


def _vpc_pages() -> ModuleType:
    from . import vpc_pages

    return vpc_pages


def _vpc_list() -> ModuleType:
    from . import vpc_list

    return vpc_list


class _LazyPages:
    """
    The runner's VpcPages, made the first time a page is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _vpc_pages().VpcPages(self.runner)
        return self._pages


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for a VPC that isn't there, 400 for a window that can't be read, 502 for
    another refusal from AWS, in words.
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
        if code in _MISSING_VPC:
            raise HTTPException(status_code=_NOT_FOUND, detail=f"{message} vpcs() lists the region's VPCs.") from exc
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_vpc_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's VPCs as a list read in two steps (see vpc_list.py), and one VPC as one page of data (see
    vpc_pages.py). The name is the rest of the path, since a VPC the console's
    wizard made is named after its CIDR block ('genai-10.98.0.0/16-vpc'), and its slash, sent as %2F, is a '/' again
    by the time routes are matched.
    """
    pages = _LazyPages(runner)
    lister: list[Any] = []

    def kept_lister() -> Any:
        if not lister:
            lister.append(_vpc_list().VpcLister())
        return lister[0]

    @app.get(f"/api/{SERVICE}/vpcs", dependencies=[Depends(check_token)])
    def vpc_listing(step: str = "list", days: int | None = None, until: str = "",
                    refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_lister().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                  **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/vpcs/{{vpc:path}}", dependencies=[Depends(check_token)])
    def vpc_page(vpc: str, days: int = 30, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().page(vpc, days=days, until=read_until(until), refresh=refresh))
