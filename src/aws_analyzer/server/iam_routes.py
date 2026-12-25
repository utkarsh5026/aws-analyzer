"""
The routes of the IAM pages: GET /api/iam/roles[?step=list|policies][&refresh=true], the account's roles read in two steps
(iam_list.py), and GET /api/iam/role?name=, /api/iam/usage?name= and /api/iam/check?name=&actions=[&resource=], a role's
page, what it uses and whether it may do something (iam_pages.py). The modules, and the iam analyzer with them, are
imported the first time they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _aws_refusal, _Hint
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "iam"
_NOT_FOUND = 404
_AWS_REFUSED = 502


class _LazyIam:
    """
    The role list's reader and the pages', made the first time one is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._made: dict[str, Any] = {}
        self._lock = threading.Lock()

    def lister(self) -> Any:
        with self._lock:
            if "lister" not in self._made:
                from .iam_list import RoleLister

                self._made["lister"] = RoleLister()
            return self._made["lister"]

    def pages(self) -> Any:
        with self._lock:
            if "pages" not in self._made:
                from .iam_pages import RolePages

                self._made["pages"] = RolePages(self.runner)
            return self._made["pages"]


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    What was read as the API answers it: 404 for a role that isn't there or a report IAM hasn't finished, 400 for
    something that can't be read, 502 for a refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_iam_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The account's roles as a list read in two steps, one role as a page of data, what it used, and what it may do.
    """
    lazy = _LazyIam(runner)

    @app.get(f"/api/{SERVICE}/roles", dependencies=[Depends(check_token)])
    def role_listing(step: str = "list", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.lister().read(runner.core(SERVICE), step=step, refresh=refresh))

    @app.get(f"/api/{SERVICE}/role", dependencies=[Depends(check_token)])
    def role_page(name: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().page(name, refresh=refresh))

    @app.get(f"/api/{SERVICE}/usage", dependencies=[Depends(check_token)])
    def role_usage(name: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().usage(name, refresh=refresh))

    @app.get(f"/api/{SERVICE}/check", dependencies=[Depends(check_token)])
    def role_check(name: str, actions: str, resource: str = "") -> dict[str, Any]:
        return _answer(lambda: lazy.pages().check(name, actions, resource))
