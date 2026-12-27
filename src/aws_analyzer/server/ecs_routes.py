"""
The routes of the ECS pages: GET /api/ecs/services[?step=list|usage][&refresh=true], the region's services read in two
steps (ecs_list.py), GET /api/ecs/service?ref=<cluster>/<name>[&days=7][&refresh=true], a service's page, and GET
/api/ecs/task-log?cluster=&task=[&container=], a task's last lines (both ecs_pages.py). The modules, and the ecs analyzer
with them, are imported the first time they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _error_code, _Hint
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "ecs"
_NOT_FOUND = 404
_AWS_REFUSED = 502
DAYS = 7
_MISSING = ("ClusterNotFoundException",)


class _LazyEcs:
    """
    The service list's reader and the pages', made the first time one is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._made: dict[str, Any] = {}
        self._lock = threading.Lock()

    def lister(self) -> Any:
        with self._lock:
            if "lister" not in self._made:
                from .ecs_list import ServiceLister

                self._made["lister"] = ServiceLister()
            return self._made["lister"]

    def pages(self) -> Any:
        with self._lock:
            if "pages" not in self._made:
                from .ecs_pages import EcsPages

                self._made["pages"] = EcsPages(self.runner)
            return self._made["pages"]


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    What was read as the API answers it: 404 for a cluster, service or task that isn't there, 400 for something that
    can't be read, 502 for another refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        if _error_code(exc) in _MISSING:
            raise HTTPException(status_code=_NOT_FOUND, detail="There's no such cluster in this region.") from exc
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_ecs_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's ECS services as a list read in two steps, one service as a page of data, and a task's last lines.
    """
    lazy = _LazyEcs(runner)

    @app.get(f"/api/{SERVICE}/services", dependencies=[Depends(check_token)])
    def service_listing(step: str = "list", days: int | None = None, until: str = "",
                        refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.lister().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                  **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/service", dependencies=[Depends(check_token)])
    def service_page(ref: str, days: int = DAYS, until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().page(ref, days=days, until=read_until(until), refresh=refresh))

    @app.get(f"/api/{SERVICE}/task-log", dependencies=[Depends(check_token)])
    def task_log(cluster: str, task: str, container: str = "") -> dict[str, Any]:
        return _answer(lambda: lazy.pages().task_log(cluster, task, container))
