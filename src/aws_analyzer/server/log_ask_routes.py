"""
The route behind the Logs tab's *Ask in words* (log_ask.py). That module, and the agent with it, is imported the first
time it's asked.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import Depends, FastAPI
from pydantic import BaseModel, Field

from .agent_chat import AgentChats, CantAsk, _refused
from .page_parts import page_json


class RunsSeenAsked(BaseModel):
    """
    What the runs on the page look like (log_ask.RunsSeen).
    """

    runs: int = 0
    median_ms: float | None = None
    slowest_ms: float | None = None
    timeout_s: int = 0
    window: str = ""


class LogsAsked(BaseModel):
    """
    A request in words, with the fields the function logs and what its runs on the page look like.
    """

    words: str = ""
    fields: list[str] = Field(default_factory=list)
    seen: RunsSeenAsked = Field(default_factory=RunsSeenAsked)
    zone: str = ""


def add_log_ask_route(app: FastAPI, chats: AgentChats, check_token: Callable[..., None]) -> None:
    """
    POST /api/lambda_functions/ask-logs: a request in words as a search of a function's runs. 400 says why there's none:
    nothing said, no model set up, or one that couldn't write it.
    """

    @app.post("/api/lambda_functions/ask-logs", dependencies=[Depends(check_token)])
    def ask_logs(asked: LogsAsked) -> dict[str, Any]:
        from .log_ask import LogRequest, RunsSeen, ask_for_search

        request = LogRequest(asked.words, asked.fields, RunsSeen(**asked.seen.model_dump()), asked.zone)
        try:
            return page_json(ask_for_search(chats, request))
        except CantAsk as exc:
            raise _refused(exc) from exc
