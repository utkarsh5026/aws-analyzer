"""
A Glue job run as the pages draw it, shared by the job list (glue_list.py), a job's page and a run's page (glue_pages.py):
how it went in a word with a tone, why it failed, how long it took and what it cost.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..glue.analysis import explain_failure, run_cost, run_dpu_hours, seconds_so_far
from ..glue.models import (
    ERROR, EXPIRED, FAILED, RUNNING, STARTING, STOPPED, STOPPING, SUCCEEDED, TIMED_OUT, WAITING, GlueRun,
)

_STATE_WORDS = {SUCCEEDED: ("Worked", "ok"), FAILED: ("Failed", "bad"), ERROR: ("Failed", "bad"),
                TIMED_OUT: ("Timed out", "bad"), EXPIRED: ("Never started", "bad"), STOPPED: ("Stopped", "idle"),
                RUNNING: ("Running", "going"), STARTING: ("Starting", "going"), STOPPING: ("Stopping", "going"),
                WAITING: ("Queued", "going")}


@dataclass
class PageRun:
    """
    One run: `label` / `tone` how it went ('ok', 'bad', 'going' or 'idle'), `why` and `cause` why it failed, in words and
    as the key its runs share, `seconds` how long it took (or has, so far).
    """

    id: str
    label: str
    tone: str
    why: str
    cause: str
    started: datetime | None
    ended: datetime | None
    seconds: float
    dpu_hours: float | None
    cost: float | None
    attempt: int
    trigger: str
    size: str
    version: str
    is_flex: bool


def page_run(run: GlueRun, kind: str, prices: dict[str, float]) -> PageRun:
    """
    One run of a job of this kind, in words (see PageRun).
    """
    label, tone = _STATE_WORDS.get(run.state, (run.state.capitalize(), "idle"))
    failure = explain_failure(run) if run.is_failed else None
    return PageRun(
        id=run.id, label=label, tone=tone, why=failure.title if failure else "", cause=failure.kind if failure else "",
        started=run.started, ended=run.ended, seconds=seconds_so_far(run), dpu_hours=run_dpu_hours(run),
        cost=run_cost(run, kind, prices), attempt=run.attempt, trigger=run.trigger, size=run.capacity.words,
        version=run.capacity.version, is_flex=run.capacity.is_flex,
    )
