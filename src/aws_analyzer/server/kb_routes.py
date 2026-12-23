"""
The routes of the Bedrock knowledge base pages: GET /api/bedrock_kb/kbs[?step=list|details][&refresh=true], the
region's knowledge base list read in two steps (kb_list.py), and a knowledge base's page (kb_pages.py):
GET /api/bedrock_kb/kbs/<kb>/overview[?refresh=true] (kb_overview.py), .../files[?refresh=true], .../file?uri= and
.../probe?uri=&question=, where <kb> is a knowledge base's name, ID or ARN. These modules, and the bedrock_kb analyzer
with them, are imported the first time one is asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "bedrock_kb"
_NOT_FOUND = "ResourceNotFoundException"
_AWS_REFUSED = 502


def _kb_pages() -> ModuleType:
    from . import kb_pages

    return kb_pages


def _kb_overview() -> ModuleType:
    from . import kb_overview

    return kb_overview


def _kb_list() -> ModuleType:
    from . import kb_list

    return kb_list


class _LazyPages:
    """
    The runner's KbPages, made the first time a knowledge base's page is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _kb_pages().KbPages(self.runner)
        return self._pages


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    A page as the API answers it: 404 for a knowledge base or file that isn't there, 400 for what can't be asked as
    it was, 502 for any other refusal from AWS, the reason in words each time.
    """
    missing = _kb_pages().KbMissing
    try:
        return page_json(read())
    except missing as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        code = _error_code(exc)
        if code == _NOT_FOUND:
            words = "There's no knowledge base of that name in this region."
            raise HTTPException(status_code=404, detail=words) from exc
        message = exc.response.get("Error", {}).get("Message", "")
        words = f"AWS refused it ({code}): {message}".rstrip(": ")
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_kb_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's knowledge bases as a list, and a knowledge base's Overview, its files, one file and a question asked
    of it, as data (see the module's docstring).
    """
    pages = _LazyPages(runner)
    lister: list[Any] = []
    base = f"/api/{SERVICE}/kbs/{{kb}}"

    def kept_lister() -> Any:
        if not lister:
            lister.append(_kb_list().KbLister())
        return lister[0]

    @app.get(f"/api/{SERVICE}/kbs", dependencies=[Depends(check_token)])
    def kb_listing(step: str = "list", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: kept_lister().read(runner.core(SERVICE), step=step, refresh=refresh))

    @app.get(f"{base}/overview", dependencies=[Depends(check_token)])
    def overview(kb: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: _kb_overview().overview_page(pages.get(), kb, refresh=refresh))

    @app.get(f"{base}/files", dependencies=[Depends(check_token)])
    def files(kb: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().files_page(kb, refresh=refresh))

    @app.get(f"{base}/file", dependencies=[Depends(check_token)])
    def file(kb: str, uri: str) -> dict[str, Any]:
        return _answer(lambda: pages.get().file_page(kb, uri))

    @app.get(f"{base}/probe", dependencies=[Depends(check_token)])
    def probe(kb: str, uri: str, question: str = "") -> dict[str, Any]:
        return _answer(lambda: pages.get().probe_page(kb, uri, question))
