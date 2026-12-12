"""
The route of SageMaker's This machine page (machine_pages.py): GET /api/sagemaker_env/machine[?refresh=true].
machine_pages, and the sagemaker_env analyzer with it, is imported the first time it's asked for, so
`aws_analyzer.server.app` alone loads no analyzer. watch_on_sagemaker() starts the machine watch when `serve` starts
in a SageMaker notebook, so the page's chart already holds the last minutes when it's first opened.
"""

from __future__ import annotations

from pathlib import Path
from types import ModuleType
from typing import Any, Callable

from fastapi import Depends, FastAPI

from .page_parts import page_json
from .runner import ReportRunner

SERVICE = "sagemaker_env"
METADATA = Path("/opt/ml/metadata/resource-metadata.json")


def _machine_pages() -> ModuleType:
    from . import machine_pages

    return machine_pages


class _LazyPages:
    """
    The runner's MachinePages, made the first time the page is asked for.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._pages: Any = None

    def get(self) -> Any:
        if self._pages is None:
            self._pages = _machine_pages().MachinePages(self.runner)
        return self._pages


def watch_on_sagemaker(runner: ReportRunner) -> bool:
    """
    Starts watching this machine when it's a SageMaker notebook (its metadata file is there). True when it started.
    """
    if not METADATA.exists():
        return False
    from .machine_watch import watch_for

    watch_for(runner.core(SERVICE)).ask()
    return True


def add_machine_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    This machine as one page of data (see machine_pages.py).
    """
    pages = _LazyPages(runner)

    @app.get(f"/api/{SERVICE}/machine", dependencies=[Depends(check_token)])
    def machine_page(refresh: bool = False) -> dict[str, Any]:
        return page_json(pages.get().page(refresh=refresh))
