"""
The routes of the RDS pages: GET /api/rds/databases[?step=list|usage][&refresh=true], the region's instances and
clusters read in two steps (rds_list.py), GET
/api/rds/database?ref=instance/<name>|cluster/<name>[&days=7][&until=2026-11-09][&refresh=true], one's page, and GET
/api/rds/load?ref=[&member=][&since=24h][&until=][&refresh=true], the statements that kept it busy (rds_pages.py). The
modules, and the rds analyzer with them, are imported the first time they're asked for, so `aws_analyzer.server.app`
alone loads no analyzer.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _Hint
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "rds"
_BAD_REQUEST = 400
_NOT_FOUND = 404
_AWS_REFUSED = 502
DAYS = 7


class _LazyRDS:
    """
    The list's reader and the pages', made the first time one is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._made: dict[str, Any] = {}
        self._lock = threading.Lock()

    def lister(self) -> Any:
        with self._lock:
            if "lister" not in self._made:
                from .rds_list import DatabaseLister

                self._made["lister"] = DatabaseLister()
            return self._made["lister"]

    def pages(self) -> Any:
        with self._lock:
            if "pages" not in self._made:
                from .rds_pages import RDSPages

                self._made["pages"] = RDSPages(self.runner)
            return self._made["pages"]


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    What was read as the API answers it: 404 for a database that isn't there, 400 for something that can't be read, 502
    for a refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=_BAD_REQUEST, detail=str(exc)) from exc
    except ClientError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_rds_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's databases as a list read in two steps, one as a page of data, and what kept one busy.
    """
    lazy = _LazyRDS(runner)

    @app.get(f"/api/{SERVICE}/databases", dependencies=[Depends(check_token)])
    def database_listing(step: str = "list", days: int | None = None, until: str = "",
                         refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.lister().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                  **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/database", dependencies=[Depends(check_token)])
    def database_page(ref: str, days: int = DAYS, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().page(ref, days=days, until=read_until(until), refresh=refresh))

    @app.get(f"/api/{SERVICE}/load", dependencies=[Depends(check_token)])
    def database_load(ref: str, member: str = "", since: str = "", until: str = "",
                      refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().load(ref, member=member, since=since, until=until, refresh=refresh))
