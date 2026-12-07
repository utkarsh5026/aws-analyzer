"""
The route of a VPC's page (vpc_pages.py): GET /api/vpc/vpcs/<vpc>[?days=30][&refresh=true]. vpc_pages, and the vpc
analyzer with it, is imported the first time it's asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code, _Hint
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "vpc"
_NOT_FOUND = 404
_AWS_REFUSED = 502
_MISSING_VPC = ("InvalidVpcID.NotFound", "InvalidVpcID.Malformed")


def _vpc_pages() -> ModuleType:
    from . import vpc_pages

    return vpc_pages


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
        words = f"AWS refused it ({code}): {message}".rstrip(": ")
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_vpc_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    One VPC as one page of data (see vpc_pages.py). The name is the rest of the path, since a VPC the console's
    wizard made is named after its CIDR block ('genai-10.98.0.0/16-vpc'), and its slash, sent as %2F, is a '/' again
    by the time routes are matched.
    """
    pages = _LazyPages(runner)

    @app.get(f"/api/{SERVICE}/vpcs/{{vpc:path}}", dependencies=[Depends(check_token)])
    def vpc_page(vpc: str, days: int = 30, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().page(vpc, days=days, refresh=refresh))
