"""
The routes of one Lambda run's page (lambda_run.py): GET /api/lambda_functions/functions/<name>/runs/<request id>, and
.../story and .../compare of the same run, each with ?at= (when it ran, ISO, so only the logs around then are searched)
and ?region=. lambda_run, and the lambda_functions analyzer with it, is imported the first time one is asked for.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import Depends, FastAPI, HTTPException

from .runner import ReportRunner


class _LazyRuns:
    """
    The runner's LambdaRuns, made the first time a run's page opens.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._runs: Any = None

    def get(self) -> Any:
        if self._runs is None:
            from .lambda_run import LambdaRuns

            self._runs = LambdaRuns(self.runner)
        return self._runs


def add_run_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None],
                   answer: Callable[[Callable[[], Any], str], dict[str, Any]]) -> None:
    """
    The three reads of a run's page (see the module's docstring), each answered with `answer`, which says what went
    wrong in words; 404 for a run whose lines aren't in the log.
    """
    runs = _LazyRuns(runner)
    base = "/api/lambda_functions/functions/{name}/runs/{request_id}"

    def answered(read: str, name: str, request_id: str, at: str, region: str) -> dict[str, Any]:
        from .lambda_run import RunAsked, RunNotFound

        try:
            return answer(lambda: getattr(runs.get(), read)(RunAsked(name, request_id, at, region)), name)
        except RunNotFound as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get(base, dependencies=[Depends(check_token)])
    def one_run(name: str, request_id: str, at: str = "", region: str = "") -> dict[str, Any]:
        return answered("page", name, request_id, at, region)

    @app.get(f"{base}/story", dependencies=[Depends(check_token)])
    def run_story(name: str, request_id: str, at: str = "", region: str = "") -> dict[str, Any]:
        return answered("side", name, request_id, at, region)

    @app.get(f"{base}/compare", dependencies=[Depends(check_token)])
    def run_compare(name: str, request_id: str, at: str = "", region: str = "") -> dict[str, Any]:
        return answered("around", name, request_id, at, region)
