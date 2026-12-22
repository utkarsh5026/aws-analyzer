"""
The routes of a DynamoDB table's page: GET /api/dynamodb/tables/<table>[?refresh=true] (ddb_pages.py, its Overview),
GET /api/dynamodb/items/<table>[?index=&partition=&op=&sort=&descending=&where=&start=] (ddb_items.py, a page of its
items), GET /api/dynamodb/item/<table>?key= (one item whole) and GET /api/dynamodb/schema/<table>[?n=] (ddb_schema.py,
what a sample of its items looks like). The modules, and the dynamodb analyzer with them, are imported the first time they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "dynamodb"
USUAL_SAMPLE = 1_000
_NOT_FOUND = 404
_AWS_REFUSED = 502
_MISSING_TABLE = "ResourceNotFoundException"


def _ddb_pages() -> ModuleType:
    from . import ddb_pages

    return ddb_pages


def _ddb_items() -> ModuleType:
    from . import ddb_items

    return ddb_items


def _ddb_schema() -> ModuleType:
    from . import ddb_schema

    return ddb_schema


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for a table or item that isn't there, 400 for a key or filter that can't be
    read, 502 for another refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except LookupError as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc.args[0] if exc.args else exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        code = _error_code(exc)
        if code == _MISSING_TABLE:
            words = "There's no table of that name in this region. tables() lists the ones there are."
            raise HTTPException(status_code=_NOT_FOUND, detail=words) from exc
        message = exc.response.get("Error", {}).get("Message", "")
        words = f"AWS refused it ({code}): {message}".rstrip(": ")
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_ddb_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    One table's page (see ddb_pages.py), its items a page at a time and one item whole (see ddb_items.py), and what a
    sample of them looks like (see ddb_schema.py).
    """
    kept: list[Any] = []

    def pages() -> Any:
        if not kept:
            kept.append(_ddb_pages().TablePages(runner))
        return kept[0]

    @app.get(f"/api/{SERVICE}/tables/{{table}}", dependencies=[Depends(check_token)])
    def table_page(table: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages().page(table, refresh=refresh))

    @app.get(f"/api/{SERVICE}/items/{{table}}", dependencies=[Depends(check_token)])
    def table_items(  # noqa: PLR0913
        table: str, index: str = "", partition: str = "", op: str = "=", sort: str = "", descending: bool = False,
        where: str = "", start: str = "",
    ) -> dict[str, Any]:
        def read() -> Any:
            items = _ddb_items()
            asked = items.ItemsAsked(table, index, partition, op, sort, descending, where, start)
            return items.items_page(runner.core(SERVICE), asked)

        return _answer(read)

    @app.get(f"/api/{SERVICE}/item/{{table}}", dependencies=[Depends(check_token)])
    def one_item(table: str, key: str) -> dict[str, Any]:
        return _answer(lambda: _ddb_items().item_page(runner.core(SERVICE), table, key))

    @app.get(f"/api/{SERVICE}/schema/{{table}}", dependencies=[Depends(check_token)])
    def table_schema(table: str, n: int = USUAL_SAMPLE) -> dict[str, Any]:
        return _answer(lambda: _ddb_schema().schema_page(runner.core(SERVICE), table, n))
