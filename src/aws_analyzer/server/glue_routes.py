"""
The routes of the Glue job pages: GET /api/glue/jobs[?step=list|runs][&refresh=true], the region's jobs read in two steps
(glue_list.py), GET /api/glue/job?name=[&since=7d][&until=][&refresh=true], a job's page, GET /api/glue/run?job=&run=, one
of its runs, and GET /api/glue/run-log?job=&run=[&stream=], that run's last lines (glue_pages.py). The modules, and the glue
analyzer with them, are imported the first time they're asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _aws_refusal, _Hint
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "glue"
_NOT_FOUND = 404
_AWS_REFUSED = 502


class _LazyGlue:
    """
    The job list's reader and the pages', made the first time one is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._made: dict[str, Any] = {}
        self._lock = threading.Lock()

    def lister(self) -> Any:
        with self._lock:
            if "lister" not in self._made:
                from .glue_list import JobLister

                self._made["lister"] = JobLister()
            return self._made["lister"]

    def pages(self) -> Any:
        with self._lock:
            if "pages" not in self._made:
                from .glue_pages import GluePages

                self._made["pages"] = GluePages(self.runner)
            return self._made["pages"]


def _answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    What was read as the API answers it: 404 for a job, run or stream that isn't there, 400 for something that can't be
    read, 502 for another refusal from AWS, in words.
    """
    try:
        return page_json(read())
    except _Hint as exc:
        raise HTTPException(status_code=_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def add_glue_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The region's Glue jobs as a list read in two steps, one job and one run as a page of data each, and a run's log.
    """
    lazy = _LazyGlue(runner)

    @app.get(f"/api/{SERVICE}/jobs", dependencies=[Depends(check_token)])
    def job_listing(step: str = "list", days: int | None = None, until: str = "",
                    refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.lister().read(runner.core(SERVICE), step=step, refresh=refresh,
                                                  **asked_days(days, until)))

    @app.get(f"/api/{SERVICE}/job", dependencies=[Depends(check_token)])
    def job_page(name: str, since: str = "", until: str = "", refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().job(name, since=since, until=until, refresh=refresh))

    @app.get(f"/api/{SERVICE}/run", dependencies=[Depends(check_token)])
    def run_page(job: str, run: str) -> dict[str, Any]:
        return _answer(lambda: lazy.pages().run(job, run))

    @app.get(f"/api/{SERVICE}/run-log", dependencies=[Depends(check_token)])
    def run_log(job: str, run: str, stream: str = "") -> dict[str, Any]:
        return _answer(lambda: lazy.pages().run_log(job, run, stream))
