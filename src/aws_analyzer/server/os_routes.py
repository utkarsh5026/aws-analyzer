"""
The routes of the OpenSearch pages: GET /api/opensearch/stores (os_list.py, every domain and Serverless collection),
/api/opensearch/store and /index (os_pages.py, one's Overview and one of its indexes), /documents and /document
(os_documents.py) and /search (os_search.py). A store is named by ?store=, since it can also be an address
(https://host:9200). The modules, and the opensearch analyzer with them, are imported the first time they're asked for,
so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

import re
from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "opensearch"
_NOT_FOUND = 404
_REFUSED = 502
_IN_THE_NOTEBOOK = (
    (re.compile(r"indexes\([^)]*\) lists them"), "The Indexes tab lists them"),
    (re.compile(r"overview\(\) lists them; they're regional"), "The list shows this region's"),
    (re.compile(r"An OpenSearch you run yourself works by URL, like indexes\('([^']*)'\)"),
     r"An OpenSearch you run yourself opens by its address, like \1"),
    (re.compile(r"index_info\([^)]*\) lists the fields"), "The Indexes tab lists the fields"),
    (re.compile(r"sample\(\) shows some document IDs"), "The Documents tab shows some IDs"),
)


def _page_modules() -> tuple[ModuleType, ModuleType, ModuleType, ModuleType]:
    from . import os_documents, os_list, os_pages, os_search

    return os_list, os_pages, os_documents, os_search


def on_the_page(message: str) -> str:
    """
    A sentence written for a notebook, with the calls it names said as where the page shows the same.
    """
    for call, words in _IN_THE_NOTEBOOK:
        message = call.sub(words, message)
    return message


def _refused_request(core: Any, exc: Exception) -> HTTPException:
    """
    A request the endpoint itself refused: 404 for an index that isn't there, else 502, in words.
    """
    from ..opensearch.analysis.refusals import explain_request

    pages = _page_modules()[1]
    status = _NOT_FOUND if exc.kind == "index_not_found_exception" else _REFUSED
    words = explain_request(exc, lambda store: pages.index_names(core, store))
    return HTTPException(status_code=status, detail=on_the_page(words))


def _answer(runner: ReportRunner, read: Callable[[], Any]) -> dict[str, Any]:
    """
    The page as the API answers it: 404 for a store, index or document that isn't there, 400 for a filter or field that
    can't be used, 502 for a refusal from AWS or from the endpoint, in words.
    """
    from ..opensearch.http import OpenSearchError

    try:
        return page_json(read())
    except LookupError as exc:
        words = on_the_page(str(exc.args[0] if exc.args else exc))
        raise HTTPException(status_code=_NOT_FOUND, detail=words) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=on_the_page(str(exc))) from exc
    except OpenSearchError as exc:
        raise _refused_request(runner.core(SERVICE), exc) from exc
    except ClientError as exc:
        message = exc.response.get("Error", {}).get("Message", "")
        words = f"AWS refused it ({_error_code(exc)}): {message}".rstrip(": ")
        raise HTTPException(status_code=_REFUSED, detail=words) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_REFUSED, detail=words) from exc


def add_os_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The list, a store's page and one of its indexes, its documents and its search.
    """
    kept: dict[str, Any] = {}
    guarded = [Depends(check_token)]

    def lister() -> Any:
        return kept.setdefault("list", _page_modules()[0].StoreLister())

    def pages() -> Any:
        return kept.setdefault("pages", _page_modules()[1].StorePages(runner))

    @app.get(f"/api/{SERVICE}/stores", dependencies=guarded)
    def stores(step: str = "list", refresh: bool = False) -> dict[str, Any]:
        return _answer(runner, lambda: lister().read(runner.core(SERVICE), step=step, refresh=refresh))

    @app.get(f"/api/{SERVICE}/store", dependencies=guarded)
    def store_page(store: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(runner, lambda: pages().page(store, refresh=refresh))

    @app.get(f"/api/{SERVICE}/index", dependencies=guarded)
    def index_page(store: str, index: str, refresh: bool = False) -> dict[str, Any]:
        return _answer(runner, lambda: pages().index(store, index, refresh=refresh))

    _add_document_routes(app, runner, guarded)


def _add_document_routes(app: FastAPI, runner: ReportRunner, guarded: list[Any]) -> None:
    @app.get(f"/api/{SERVICE}/documents", dependencies=guarded)
    def documents(store: str, index: str, n: int = 50, where: str = "", field: str = "") -> dict[str, Any]:
        def read() -> Any:
            module = _page_modules()[2]
            return module.documents_page(runner.core(SERVICE), module.DocumentsAsked(store, index, n, where, field))

        return _answer(runner, read)

    @app.get(f"/api/{SERVICE}/document", dependencies=guarded)
    def document(store: str, index: str, id: str) -> dict[str, Any]:
        return _answer(runner, lambda: _page_modules()[2].document_page(runner.core(SERVICE), store, index, id))

    @app.get(f"/api/{SERVICE}/search", dependencies=guarded)
    def search(  # noqa: PLR0913
        store: str, index: str, question: str = "", like: str = "", k: int = 10, where: str = "", field: str = "",
        model: str = "",
    ) -> dict[str, Any]:
        def read() -> Any:
            module = _page_modules()[3]
            asked = module.SearchAsked(store, index, question, like, k, where, field, model)
            return module.search_page(runner.core(SERVICE), asked)

        return _answer(runner, read)
