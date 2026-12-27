"""
The routes of DynamoDB's pages: GET /api/dynamodb/tables[?step=list|numbers][&refresh=true] (ddb_list.py, the region's
tables), GET /api/dynamodb/tables/<table>[?refresh=true] (ddb_pages.py, a table's Overview), GET
/api/dynamodb/items/<table>[?index=&partition=&op=&sort=&descending=&where=&start=&spread=] (ddb_items.py, a page of its
items), GET /api/dynamodb/item/<table>?key= (one item whole), GET /api/dynamodb/schema/<table>[?n=] (ddb_schema.py, what
a sample of its items looks like), GET /api/dynamodb/partiql/<table>?statement=[&values=&start=] (ddb_sql.py, a SELECT),
GET /api/dynamodb/advice/<table>?known=[&order=&descending=&count=] (ddb_advice.py, the best way to ask for some items)
and POST /api/dynamodb/reads (ddb_reads.py, a count or another read of many items, as a job). The modules, and the
dynamodb analyzer with them, are imported the first time they're asked for, so `aws_analyzer.server.app` alone loads no
analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import ValidationError

from .._kit.errors import _aws_refusal, _error_code
from .list_windows import asked_days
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


def _ddb_list() -> ModuleType:
    from . import ddb_list

    return ddb_list


def _ddb_sql() -> ModuleType:
    from . import ddb_sql

    return ddb_sql


def _ddb_advice() -> ModuleType:
    from . import ddb_advice

    return ddb_advice


def _ddb_reads() -> ModuleType:
    from . import ddb_reads

    return ddb_reads


class _MadeOnce:
    """
    Something made the first time it's asked for, and kept.
    """

    def __init__(self, make: Callable[[], Any]) -> None:
        self._make = make
        self._made: list[Any] = []

    def get(self) -> Any:
        if not self._made:
            self._made.append(self._make())
        return self._made[0]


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
            words = "There's no table of that name in this region. DynamoDB's first page lists the ones there are."
            raise HTTPException(status_code=_NOT_FOUND, detail=words) from exc
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def _first_problem(exc: ValueError) -> str:
    """
    What's wrong with what was asked, in a line: pydantic's first problem, or the error's own words.
    """
    problems = exc.errors() if isinstance(exc, ValidationError) else []
    return f"{problems[0]['loc'][0]}: {problems[0]['msg']}" if problems else str(exc)


def add_ddb_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's tables (see ddb_list.py), one table's page (ddb_pages.py), its items a page at a time and one item
    whole (ddb_items.py), and what a sample of them looks like (ddb_schema.py).
    """
    pages = _MadeOnce(lambda: _ddb_pages().TablePages(runner))
    lister = _MadeOnce(lambda: _ddb_list().TableLister())

    @app.get(f"/api/{SERVICE}/tables", dependencies=[Depends(check_token)])
    def table_list(step: str = "list", days: int | None = None, until: str = "",
                   refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lister.get().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                 **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/tables/{{table}}", dependencies=[Depends(check_token)])
    def table_page(table: str, days: int | None = None, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().page(table, refresh=refresh, **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/items/{{table}}", dependencies=[Depends(check_token)])
    def table_items(  # noqa: PLR0913
        table: str, index: str = "", partition: str = "", op: str = "=", sort: str = "", descending: bool = False,
        where: str = "", start: str = "", spread: bool = False,
    ) -> dict[str, Any]:
        def read() -> Any:
            items = _ddb_items()
            asked = items.ItemsAsked(table, index, partition, op, sort, descending, where, start, spread)
            return items.items_page(runner.core(SERVICE), asked)

        return _answer(read)

    @app.get(f"/api/{SERVICE}/item/{{table}}", dependencies=[Depends(check_token)])
    def one_item(table: str, key: str) -> dict[str, Any]:
        return _answer(lambda: _ddb_items().item_page(runner.core(SERVICE), table, key))

    @app.get(f"/api/{SERVICE}/schema/{{table}}", dependencies=[Depends(check_token)])
    def table_schema(table: str, n: int = USUAL_SAMPLE) -> dict[str, Any]:
        return _answer(lambda: _ddb_schema().schema_page(runner.core(SERVICE), table, n))

    _add_reading_routes(app, runner, check_token)


def _add_reading_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    A SELECT's items (see ddb_sql.py), the query advisor (ddb_advice.py), and a read of many items as a job (see ddb_reads.py), whose summary comes back
    at once: 400 for one that can't be read.
    """

    @app.get(f"/api/{SERVICE}/partiql/{{table}}", dependencies=[Depends(check_token)])
    def table_sql(table: str, statement: str, values: str = "", start: str = "") -> dict[str, Any]:
        return _answer(lambda: _ddb_sql().sql_page(runner.core(SERVICE), table, statement, values, start))

    @app.get(f"/api/{SERVICE}/advice/{{table}}", dependencies=[Depends(check_token)])
    def table_advice(
        table: str, known: str, order: str = "", descending: bool = False, count: int = 0,
    ) -> dict[str, Any]:
        def read() -> Any:
            advice = _ddb_advice()
            return advice.advice_page(runner.core(SERVICE), table, advice.read_need(known, order, descending, count))

        return _answer(read)

    @app.post(f"/api/{SERVICE}/reads", dependencies=[Depends(check_token)])
    def start_read(asked: dict[str, Any]) -> dict[str, Any]:
        reads = _ddb_reads()
        try:
            return reads.TableReads(runner).start(reads.ReadAsked(**asked)).summary()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=_first_problem(exc)) from exc
