"""
The routes of Athena and the Glue Data Catalog: GET /api/athena/overview[?since=&until=&refresh=true]
(athena_pages.py, the region read once for every tab), and from athena_details.py GET /api/athena/query/<id> (a past
query whole), GET /api/athena/tables/<database.table>[?since=&until=] (a table's page) and POST /api/athena/plan (what
a query would read and cost, never run). The modules, and the athena analyzer with them, are imported the first time
they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from .._kit.errors import _error_code
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "athena"
_NOT_FOUND = 404
_AWS_REFUSED = 502


class PlanAsked(BaseModel):
    """
    A query to price before it's run: its SQL, the database its bare table names are in, and its workgroup.
    """

    sql: str
    database: str = ""
    workgroup: str = ""


def _athena_pages() -> ModuleType:
    from . import athena_pages

    return athena_pages


def _athena_details() -> ModuleType:
    from . import athena_details

    return athena_details


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for a table or query that isn't there, 400 for what can't be read as asked,
    502 for another refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except LookupError as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc.args[0] if exc.args else exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        message = exc.response.get("Error", {}).get("Message", "")
        if "was not found" in message:
            words = "Athena has no query of that ID in this region: it keeps 45 days of them."
            raise HTTPException(status_code=_NOT_FOUND, detail=words) from exc
        words = f"AWS refused it ({_error_code(exc)}): {message}".rstrip(": ")
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_athena_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's page, one query, one table, and what a new query would cost.
    """
    kept: list[Any] = []

    def pages() -> Any:
        if not kept:
            kept.append(_athena_pages().AthenaPages(runner))
        return kept[0]

    @app.get(f"/api/{SERVICE}/overview", dependencies=[Depends(check_token)])
    def athena_overview(since: str = "", until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages().overview_page(since=since, until=until, refresh=refresh))

    @app.get(f"/api/{SERVICE}/query/{{query_id}}", dependencies=[Depends(check_token)])
    def athena_query(query_id: str) -> dict[str, Any]:
        return _answer(lambda: _athena_details().query_page(runner.core(SERVICE), query_id))

    @app.get(f"/api/{SERVICE}/tables/{{name}}", dependencies=[Depends(check_token)])
    def athena_table(name: str, since: str = "", until: str = "") -> dict[str, Any]:
        return _answer(lambda: _athena_details().table_page(runner.core(SERVICE), name, since=since,
                                                            until=until))

    @app.post(f"/api/{SERVICE}/plan", dependencies=[Depends(check_token)])
    def athena_plan(asked: PlanAsked) -> dict[str, Any]:
        return _answer(lambda: _athena_details().plan_page(runner.core(SERVICE), asked.sql, database=asked.database,
                                                           workgroup=asked.workgroup))
