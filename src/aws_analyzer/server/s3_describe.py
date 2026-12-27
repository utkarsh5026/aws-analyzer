"""
S3's search box in plain English: POST /api/s3/describe {words} turns "big csv files nobody has touched in a month" into
the browser's own search (`.csv >1GB older:30d`), which the page then runs like one that was typed. The agent's model
writes it (agent/search_writer.py) from the words alone: no file's name is sent, and nothing is read from AWS here.

The search is read back with the browser's own parser (s3/analysis/name_query.py) before the page gets it. A request to
only put files in order ("the 10 largest files") isn't a search, so its answer names the ranking that shows it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from .agent_chat import AgentChats
from .page_parts import page_json

WORDS_MOST = 500
RANKED_ORDERS = ("largest", "newest", "oldest")
ONLY_FILES = "is:file"
_BAD_REQUEST = 400
_NO_MODEL = 409
_MODEL_FAILED = 502


@dataclass
class DescribedReading:
    """
    How a vague word was read: 'big' as 'over 1 GB'.
    """

    words: str
    means: str


@dataclass
class DescribedSearch:
    """
    The search some words describe: its text ('' for none), where to look ('here', 'below' or 'bucket'), the order
    asked for ('largest', 'smallest', 'newest', 'oldest' or ''), how vague words were read, what a search can't do of
    what was asked, and the ranking that answers it when it's only an order ('largest', 'newest', 'oldest' or '').
    """

    search: str
    where: str
    sort: str
    readings: list[DescribedReading]
    left_out: str
    ranking: str


class DescribeAsked(BaseModel):
    """
    POST /api/s3/describe's body: the files wanted, in the user's words.
    """

    words: str = ""


def _problems_of(search: str) -> list[str]:
    from ..s3.analysis.name_query import KIND_PROBLEM, parse_name_query

    return [f"{term.raw}: {term.problem}" for term in parse_name_query(search).terms if term.kind == KIND_PROBLEM]


def _checked_words(words: str) -> str:
    text = " ".join(words.split())
    if not text:
        raise HTTPException(_BAD_REQUEST, "Describe the files you want first.")
    if len(text) > WORDS_MOST:
        raise HTTPException(_BAD_REQUEST, f"Describe the files in at most {WORDS_MOST} characters.")
    return text


def describe(core: Any, words: str) -> DescribedSearch:
    """
    The search `words` describe, by the agent's model (core: its AgentAnalyzer). An HTTPException says why there's
    none: 400 for no words, 409 without a model, 502 when the model failed or answered with no search.
    """
    text = _checked_words(words)
    if not core.provider and core.chat_model is None:
        raise HTTPException(_NO_MODEL, "This needs a model to read your words, and none is set up.")
    from .._kit.errors import _Hint
    from ..agent.search_writer import write_search

    try:
        draft = write_search(core, text, _problems_of)
    except _Hint as hint:
        raise HTTPException(_MODEL_FAILED, str(hint)) from hint
    if draft.is_empty:
        raise HTTPException(_MODEL_FAILED, "The model didn't answer with a search. Try other words, or type filters.")
    is_only_order = bool(draft.sort) and draft.search in ("", ONLY_FILES)
    ranking = draft.sort if is_only_order and draft.sort in RANKED_ORDERS else ""
    search = draft.search or (ONLY_FILES if draft.sort else "")
    return DescribedSearch("" if ranking else search, draft.where, draft.sort,
                           [DescribedReading(each.words, each.means) for each in draft.readings], draft.left_out, ranking)


def add_describe_route(app: FastAPI, chats: AgentChats, check_token: Callable[..., None]) -> None:
    """
    POST /api/s3/describe (see the module's docstring).
    """

    @app.post("/api/s3/describe", dependencies=[Depends(check_token)])
    def described(asked: DescribeAsked) -> dict[str, Any]:
        _checked_words(asked.words)
        return page_json(describe(chats.view.core, asked.words))
