"""
One Step Functions execution as it runs, for its page's Logs tab in the browser (the live stream
stepfunctions/execution in feeds.py): each sample is the whole of it so far, so a page that joins late, or misses one,
is right again at the next. The steps with where they sit and their tries, the Lambda run behind each try as the Logs
tab of a function reads a run (runs.py's run_json), how long it usually takes, the states ahead, and how fresh both
reads are. StepFunctionsAnalyzer.follow() does the reading; what a sample says is stepfunctions/analysis/live.py's.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any

from .._kit.datasets import json_value
from ..stepfunctions.analysis.failures import can_redrive
from ..stepfunctions.analysis.findings import redrive_command
from ..stepfunctions.analysis.inspection import execution_console, execution_verdict
from ..stepfunctions.analysis.live import LiveStep, PlannedState, RunKey, live_steps, planned_states
from ..stepfunctions.analysis.machine_overview import MachineVerdict
from ..stepfunctions.following import ExecutionLook
from .runs import run_json
from .sfn_pages import PageExecution, page_execution

LINES_MOST = 4_000
"""
At most how many log lines a sample carries: the failed runs' first, then the newest runs'.
"""

RUN_LINES_MOST = 400

STEPS_MOST = 2_000

SAY_SO_SECONDS = 10.0
"""
A look that found nothing new is still sent this often, so the page knows the reads go on.
"""

Sample = dict[str, Any]


@dataclass
class LiveExecution:
    """
    A sample (see the module's docstring): the execution and its state machine, the steps (at most STEPS_MOST, the
    newest) and how many were left out, the Lambda run of each try as {'<step id>.<try>': run}, how many lines were left
    out, the states of the definition, the usual seconds of a whole execution and over how many, when each read was,
    the functions whose logs are missing or cut and why, and once it has ended its verdict and the command that
    redrives it. settled says nothing more is coming.
    """

    machine: str
    execution: PageExecution
    console: str
    read_at: datetime
    logs_read_at: datetime | None
    steps: list[LiveStep]
    steps_left_out: int
    states: list[PlannedState]
    start_at: str
    usual_seconds: float | None
    usual_from: int
    notes: dict[str, str]
    functions_left_out: int
    settled: bool
    verdict: MachineVerdict | None = None
    redrive: str = ""
    lines_left_out: int = 0
    runs: dict[str, dict[str, Any]] = field(default_factory=dict)


def _cut_run(run: dict[str, Any], most: int) -> int:
    """
    Keeps a run's last `most` lines, where what went wrong is, and says how many were dropped.
    """
    dropped = max(0, len(run["lines"]) - most)
    if dropped:
        run["lines"] = run["lines"][dropped:]
    return dropped


def sent_runs(look: ExecutionLook) -> tuple[dict[str, dict[str, Any]], int]:
    """
    The Lambda runs a sample carries, by '<step id>.<try>', at most LINES_MOST lines in all, and how many lines were
    left out.
    """
    failed = {step.id for step in look.detail.steps if step.status == "failed"}

    def order(item: tuple[RunKey, tuple[Any, str]]) -> tuple[bool, float]:
        (step_id, _), (run, _) = item
        return step_id not in failed, -run.start.timestamp()

    room, left_out = LINES_MOST, 0
    sent = {}
    for (step_id, number), (run, _) in sorted(look.runs.items(), key=order):
        shown = run_json(run)
        left_out += _cut_run(shown, min(RUN_LINES_MOST, max(room, 0)) or 0)
        room -= len(shown["lines"])
        sent[f"{step_id}.{number}"] = shown
    return sent, left_out


def live_execution(look: ExecutionLook) -> LiveExecution:
    """
    A look at an execution as the page reads it (pure but for run_json, which only reshapes the runs).
    """
    detail, execution = look.detail, look.detail.execution
    steps = live_steps(detail, look.runs)
    runs, lines_left_out = sent_runs(look)
    has_ended = execution.stop is not None
    redrivable = has_ended and execution.failed and can_redrive(execution, look.read_at)
    usual = look.usual
    return LiveExecution(
        machine=detail.machine.name if detail.machine is not None else execution.machine,
        execution=page_execution(execution), console=execution_console(detail), read_at=look.read_at,
        logs_read_at=look.logs_read_at, steps=steps[-STEPS_MOST:], steps_left_out=max(0, len(steps) - STEPS_MOST),
        states=planned_states(detail.machine, usual), start_at=detail.machine.start_at if detail.machine else "",
        usual_seconds=usual.seconds if usual is not None else None,
        usual_from=usual.executions if usual is not None else 0, notes=look.notes,
        functions_left_out=look.functions_left_out, settled=look.settled,
        verdict=execution_verdict(detail, look.read_at) if has_ended else None,
        redrive=redrive_command(execution.arn) if redrivable else "", lines_left_out=lines_left_out, runs=runs,
    )


def execution_reader(core: Any, ref: str, *, machine: str,
                     started: datetime | None = None) -> Callable[[], Sample | None]:
    """
    A reader for the live stream: each call looks at the execution once more, and answers None when it found nothing
    new since the last sample (but not for longer than SAY_SO_SECONDS).
    """
    follower = core.follow(ref, machine=machine, started=started)
    said: dict[str, Any] = {"body": None, "at": None}

    def read() -> Sample | None:
        look = follower.look()
        sample = json_value(asdict(live_execution(look)))
        body = {key: value for key, value in sample.items() if key not in ("read_at", "logs_read_at")}
        is_recent = said["at"] is not None and (look.read_at - said["at"]).total_seconds() < SAY_SO_SECONDS
        if body == said["body"] and (is_recent or look.settled):
            return None
        said["body"], said["at"] = body, look.read_at
        return sample

    return read
