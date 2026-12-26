"""
The Query writer's routes, /api/dynamodb/writer/<table> and what's under it (ddb_writer.py says what each does). The
module, and the agent and the dynamodb analyzer with it, are imported the first time they're asked for.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from fastapi import Depends, FastAPI
from pydantic import BaseModel

from .agent_chat import AgentChats, CantAsk, _refused
from .ddb_routes import _answer, _MadeOnce
from .runner import ReportRunner


def _ddb_writer() -> ModuleType:
    from . import ddb_writer

    return ddb_writer


class WriteAsked(BaseModel):
    """
    What's asked of the writer: words, a query to check with the error it gave, and whether it may see how an
    attribute's values are written.
    """

    words: str = ""
    code: str = ""
    error: str = ""
    shares_values: bool = False


def _written(work: Callable[[], Any]) -> dict[str, Any]:
    """
    What a route answers: 400 or 409 for what the writer can't be asked now, else as the other DynamoDB routes.
    """

    def checked() -> Any:
        try:
            return work()
        except CantAsk as exc:
            raise _refused(exc) from exc

    return _answer(checked)


def add_writer_routes(app: FastAPI, runner: ReportRunner, chats: AgentChats, check_token: Callable[..., None]) -> None:
    """
    400 for a request that can't be asked (no model, nothing said), 409 while another is worked on, 404 for a table or a
    read that isn't there.
    """
    writers = _MadeOnce(lambda: _ddb_writer().TableWriters(runner, chats))
    address = "/api/dynamodb/writer/{table}"

    @app.get(address, dependencies=[Depends(check_token)])
    def setup(table: str) -> dict[str, Any]:
        return _written(lambda: writers.get().setup(table))

    @app.post(address, dependencies=[Depends(check_token)])
    def ask(table: str, asked: WriteAsked) -> dict[str, Any]:
        def start() -> Any:
            request = _ddb_writer().checked_request(asked.words, asked.code, asked.error, asked.shares_values)
            return writers.get().ask(table, request)

        return _written(start)

    @app.post(f"{address}/new", dependencies=[Depends(check_token)])
    def start_over(table: str) -> dict[str, Any]:
        return _written(lambda: writers.get().start_over(table))

    @app.get(f"{address}/rows", dependencies=[Depends(check_token)])
    def rows(table: str, read: int, start: str = "") -> dict[str, Any]:
        return _written(lambda: writers.get().rows(table, read, start))
