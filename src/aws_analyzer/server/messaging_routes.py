"""
The routes of SQS, SNS and EventBridge's pages: GET /api/messaging/overview[?days=7][&until=2026-11-09][&refresh=true]
(messaging_pages.py) and GET /api/messaging/thing?kind=queue|topic|rule|any&name=[&days=7][&until=][&refresh=true]
(messaging_things.py; the name is a parameter because a rule's has a slash). messaging_pages, and the messaging
analyzer with it, is imported the first time it's asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _Hint
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "messaging"
_NOT_THERE = 404
_AWS_REFUSED = 502


def _messaging_pages() -> ModuleType:
    from . import messaging_pages

    return messaging_pages


class _LazyPages:
    """
    The runner's MessagingPages, made the first time the page is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _messaging_pages().MessagingPages(self.runner)
        return self._pages


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 400 for a window that can't be read, 404 for a name that isn't
    there, 502 for a refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_THERE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_messaging_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's queues, topics and rules as one page of data (see messaging_pages.py).
    """
    pages = _LazyPages(runner)

    @app.get(f"/api/{SERVICE}/overview", dependencies=[Depends(check_token)])
    def overview(days: int = 7, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().overview_page(days=days, until=read_until(until),
                                                    refresh=refresh))

    @app.get(f"/api/{SERVICE}/thing", dependencies=[Depends(check_token)])
    def thing(kind: str, name: str, days: int = 7, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().thing_page(kind=kind, name=name, days=days, until=read_until(until),
                                                    refresh=refresh))
