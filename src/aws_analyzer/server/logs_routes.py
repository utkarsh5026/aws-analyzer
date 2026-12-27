"""
The routes of the CloudWatch Logs pages: GET /api/cloudwatch_logs/lines?since=&until=&q=&errors=&kind=&groups=, the
newest lines of many log groups at once, GET /api/cloudwatch_logs/groups?step=list|activity, the region's log groups,
and GET /api/cloudwatch_logs/around?group=&stream=&at=, the lines beside one. logs_pages.py, and the analyzer with it,
is imported the first time one is asked for, so `aws_analyzer.server.app` alone loads no analyzer.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException

from .._kit.errors import _error_code, _why
from .list_windows import asked_days
from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "cloudwatch_logs"
_BAD_REQUEST, _NOT_FOUND, _AWS_REFUSED = 400, 404, 502


class LazyLogsPages:
    """
    The server's LogsPages, made the first time a page or the live stream needs it.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None
        self._making = threading.Lock()

    def get(self) -> Any:
        with self._making:
            if self._pages is None:
                from .logs_pages import LogsPages

                self._pages = LogsPages(lambda: self.runner.core(SERVICE))
            return self._pages


def _answer(read: Callable[[], Any], permission: str) -> dict[str, Any]:
    """
    A page as the API answers it: 400 for what can't be read as asked, 404 for a log group or stream that isn't there,
    502 for another refusal from AWS, naming the permission it needs.
    """
    try:
        return page_json(read())
    except ValueError as exc:
        raise HTTPException(status_code=_BAD_REQUEST, detail=str(exc)) from exc
    except ClientError as exc:
        code = _error_code(exc)
        if code == "ResourceNotFoundException":
            raise HTTPException(status_code=_NOT_FOUND, detail="That log group or stream isn't there any more.") from exc
        raise HTTPException(status_code=_AWS_REFUSED, detail=f"AWS refused it: {_why(code, permission)}") from exc
    except BotoCoreError as exc:
        words = f"AWS couldn't be reached ({type(exc).__name__})."
        raise HTTPException(status_code=_AWS_REFUSED, detail=words) from exc


def group_names(text: str) -> list[str]:
    """
    The log groups named in an address, separated by commas (a name can't hold one).
    """
    return list(dict.fromkeys(name.strip() for name in text.split(",") if name.strip()))


def add_logs_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The logs of the whole region: its lines, the errors before them, one request followed, its log groups, and the
    lines beside one.
    """
    pages = LazyLogsPages(runner)

    @app.get(f"/api/{SERVICE}/lines", dependencies=[Depends(check_token)])
    def lines(since: str = "1h", until: str = "", q: str = "", errors: bool = False,  # noqa: PLR0913
              kind: str = "", groups: str = "") -> dict[str, Any]:
        def read() -> Any:
            from .logs_pages import LinesAsked

            return pages.get().lines(LinesAsked(since, until, q, errors, kind, group_names(groups)))

        return _answer(read, "logs:DescribeLogGroups")

    @app.get(f"/api/{SERVICE}/earlier", dependencies=[Depends(check_token)])
    def earlier(since: str, until: str = "", q: str = "", kind: str = "", groups: str = "") -> dict[str, Any]:
        def read() -> Any:
            from .logs_pages import LinesAsked

            return pages.get().earlier(LinesAsked(since, until, q, True, kind, group_names(groups)))

        return _answer(read, "logs:FilterLogEvents")

    @app.get(f"/api/{SERVICE}/trace", dependencies=[Depends(check_token)])
    def trace(id: str, at: str = "", since: str = "24h", until: str = "", group: str = "") -> dict[str, Any]:
        def read() -> Any:
            from .logs_trace import TraceAsked, trace_page

            return trace_page(pages.get(), runner.core(SERVICE), TraceAsked(id, at, since, until, group))

        return _answer(read, "logs:FilterLogEvents")

    @app.get(f"/api/{SERVICE}/groups", dependencies=[Depends(check_token)])
    def groups_page(step: str = "list", days: int | None = None, until: str = "",
                    refresh: bool = False) -> dict[str, Any]:
        return _answer(lambda: pages.get().groups(step=step, refresh=refresh,
                                                  **asked_days(days, until)), "logs:DescribeLogGroups")

    @app.get(f"/api/{SERVICE}/around", dependencies=[Depends(check_token)])
    def around(group: str, stream: str, at: str) -> dict[str, Any]:
        return _answer(lambda: pages.get().around(group, stream, at), "logs:GetLogEvents")
