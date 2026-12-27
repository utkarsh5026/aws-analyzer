"""
What an API Gateway API's page and its tabs read, once, on the service's analyzer (ReportRunner.core): its report
(APIGatewayAnalyzer.report(), CloudWatch over some days) and what its stage's access log says over a window
(APIGatewayAnalyzer.errors(): CloudWatch's counts and every call the log recorded, the failed ones grouped), and how the
stage is set up (APIGatewayAnalyzer.setup(): what it serves, its deployments, who may run its functions). Each is kept for READ_KEPT seconds, so moving between the page's tabs reads nothing again.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import date
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from ..apigateway.analysis import group_errors
from ..apigateway.models import ApiReport, ErrorReport
from ..apigateway.setup_models import ApiSetup
from .runner import ReportRunner

SERVICE = "apigateway"
READ_KEPT = 120
MOST_DAYS = 30


@dataclass
class LogRead:
    """
    What a stage's access log says over a window: the ErrorReport (None when the stage keeps no log or it couldn't
    be read) and the parts that couldn't be read ('access log' -> error code).
    """

    report: ErrorReport | None
    errors: dict[str, str]


@dataclass
class _Kept:
    value: Any
    read_at: float


class ApiReads:
    """
    The reads an API's page shares (see the module's docstring), one at a time.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[tuple[Any, ...], _Kept] = {}
        self._lock = threading.Lock()

    def core(self) -> Any:
        return self.runner.core(SERVICE)

    def _kept_or_read(self, key: tuple[Any, ...], read: Callable[[], Any], refresh: bool) -> Any:
        with self._lock:
            kept = self._kept.get(key)
            if kept is not None and not refresh and time.monotonic() - kept.read_at < READ_KEPT:
                return kept.value
            value = read()
            self._kept[key] = _Kept(value, time.monotonic())
            return value

    def report(self, name: str, *, stage: str = "", days: int = 7, until: date | None = None,
               refresh: bool = False) -> ApiReport:
        """
        An API's report over the last `days` days (1 to MOST_DAYS), or those up to the day `until`, on a stage (its
        main one when '').
        """
        if not 1 <= days <= MOST_DAYS:
            raise ValueError(f"days must be from 1 to {MOST_DAYS}, not {days}.")

        def read() -> ApiReport:
            if refresh:
                self.core().forget()
            return self.core().report(name, stage=stage or None, days=days, until=until)

        return self._kept_or_read(("report", name, stage, days, until), read, refresh)

    def setup(self, report: ApiReport, *, refresh: bool = False) -> ApiSetup:
        """
        How the report's stage is set up.
        """
        key = ("setup", report.api.id, report.stage.name if report.stage is not None else "")
        return self._kept_or_read(key, lambda: self.core().setup(report.api, report.stage), refresh)

    def log(self, report: ApiReport, *, since: str = "24h", until: str = "", refresh: bool = False) -> LogRead:
        """
        What the report's stage's access log says since `since` ('24h', '7d', '2026-12-01T00:00:00Z') and until
        `until` (now when ''), or nothing when it keeps none.
        """
        stage = report.stage
        if stage is None or not stage.has_access_log:
            return LogRead(None, {})
        key = ("log", report.api.id, stage.name, since, until)
        return self._kept_or_read(key, lambda: self._read_log(report, stage.name, since, until), refresh)

    def _errors(self, report: ApiReport, stage: str, since: str, until: str) -> ErrorReport:
        """
        errors() when the window reaches now; else the calls between the two moments, grouped the same way
        (CloudWatch's counts are errors()'s up to now only, so they're left out).
        """
        core = self.core()
        if not until:
            return core.errors(report.api.id, stage=stage, since=since)
        page = core.calls(report.api.id, stage=stage, since=since, until=until)
        return ErrorReport(report.api, report.stage, since=page.since, page=page, groups=group_errors(page.calls))

    def _read_log(self, report: ApiReport, stage: str, since: str, until: str) -> LogRead:
        try:
            return LogRead(self._errors(report, stage, since, until), {})
        except ClientError as exc:
            return LogRead(None, {"access log": _error_code(exc)})
        except BotoCoreError as exc:
            return LogRead(None, {"access log": type(exc).__name__})
