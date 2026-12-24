"""
The routes of the Bedrock knowledge base pages: GET /api/bedrock_kb/kbs[?step=list|details][&refresh=true], the
region's knowledge base list read in two steps (kb_list.py), and a knowledge base's page (kb_pages.py):
GET /api/bedrock_kb/kbs/<kb>/overview[?refresh=true] (kb_overview.py), .../files[?refresh=true], .../file?uri= and
.../probe?uri=&question=, .../syncs[?refresh=true] (kb_syncs.py), .../search?question=, .../compare?question= and
.../check?cases=[[question, file], ...] (kb_search.py), .../connections, .../connections/checks and .../trace?uri=
(kb_connections.py, with the region's map at GET /api/bedrock_kb/connections), where <kb> is a knowledge base's name, ID or ARN. These modules, and the bedrock_kb analyzer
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


def _kb_syncs() -> ModuleType:
    from . import kb_syncs

    return kb_syncs


def _kb_search() -> ModuleType:
    from . import kb_search

    return kb_search


def _kb_connections() -> ModuleType:
    from . import kb_connections

    return kb_connections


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
    of it, its syncs and its searches, as data (see the module's docstring).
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

    @app.get(f"{base}/syncs", dependencies=[Depends(check_token)])
    def syncs(kb: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: _kb_syncs().syncs_page(pages.get(), kb, refresh=refresh))

    _add_search_routes(app, pages, base, check_token)
    _add_connection_routes(app, pages, base, check_token)


def _add_connection_routes(app: FastAPI, pages: _LazyPages, base: str, check_token: Callable[..., None]) -> None:
    """
    What a knowledge base is connected to, the checks behind it, one file followed into the index, and the region's
    knowledge bases on one map.
    """
    kept: list[Any] = []

    def connections() -> Any:
        if not kept:
            kept.append(_kb_connections().KbConnections(pages.get()))
        return kept[0]

    @app.get(f"/api/{SERVICE}/connections", dependencies=[Depends(check_token)])
    def region_connections(refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: connections().region(refresh=refresh))

    @app.get(f"{base}/connections", dependencies=[Depends(check_token)])
    def kb_connections(kb: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: connections().page(kb, refresh=refresh))

    @app.get(f"{base}/connections/checks", dependencies=[Depends(check_token)])
    def connection_checks(kb: str) -> dict[str, Any]:
        return _answer(lambda: connections().checks(kb))

    @app.get(f"{base}/trace", dependencies=[Depends(check_token)])
    def trace(kb: str, uri: str) -> dict[str, Any]:
        return _answer(lambda: connections().trace(kb, uri))


def _how(n: int = 5, search_type: str = "", source: str = "", where: str = "", rerank: bool = False) -> Any:
    """
    How to search, from the address (kb_search.py's How).
    """
    return _kb_search().How(n, search_type, source, where, rerank)


def _add_search_routes(app: FastAPI, pages: _LazyPages, base: str, check_token: Callable[..., None]) -> None:
    """
    A question searched for, the same question under several settings, and test questions checked, each GET answered by
    Bedrock's Retrieve alone.
    """

    @app.get(f"{base}/search", dependencies=[Depends(check_token)])
    def search(kb: str, question: str = "", how: Any = Depends(_how)) -> dict[str, Any]:
        return _answer(lambda: _kb_search().search_page(pages.get(), kb, question, how))

    @app.get(f"{base}/compare", dependencies=[Depends(check_token)])
    def compare(kb: str, question: str = "", how: Any = Depends(_how)) -> dict[str, Any]:
        return _answer(lambda: _kb_search().compare_page(pages.get(), kb, question, how))

    @app.get(f"{base}/check", dependencies=[Depends(check_token)])
    def check(kb: str, cases: str = "", how: Any = Depends(_how)) -> dict[str, Any]:
        return _answer(lambda: _kb_search().check_page(pages.get(), kb, cases, how))
