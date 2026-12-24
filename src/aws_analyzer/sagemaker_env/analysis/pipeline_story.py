"""
Pipelines told for the web page: each with its latest runs and how many failed in a row, the verdict on the region,
and one run (RunStory): its steps laid out as a graph and on a time axis, and the command that retries it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import _plural, _utcnow

from ..models import PipelineInfo, PipelineRun, PipelineRunSummary, PipelinesReport, PipelineStep
from .common import TabVerdict
from .pipelines import (
    STEP_HEIGHT, STEP_WIDTH, StepEdge, failed_steps, pipeline_layout, run_reason, step_next, step_waterfall,
)
from .training import short_reason

_RUN_TONES = {"Failed": "bad", "Succeeded": "ok", "Executing": "live", "Stopping": "live", "Stopped": "warn",
          "CompletedWithFailures": "bad", "Starting": "live"}
_WORDS = {"Executing": "Running", "CompletedWithFailures": "Finished with failures"}
_FAILED_STEP = re.compile(r"step (\S+) failed")
_TIMES = {1: "once", 2: "twice"}


@dataclass
class RunMark:
    """
    A run in a pipeline's row of squares.
    """

    name: str
    arn: str
    status: str
    tone: str
    started: datetime | None


@dataclass
class PipelineLine:
    """
    A pipeline and its latest runs, newest first: how the newest went, why it failed, and how many failed in a row.
    """

    name: str
    description: str
    status: str
    tone: str
    last_run: datetime | None
    streak: int
    reason: str
    runs: list[RunMark]


@dataclass
class StepBox:
    """
    A step of a run: what it is, how it went, the job it started and where its box is drawn; `start` and `width` place
    its bar on the run's time axis (shares of it, None when it didn't run). `look` is the command that shows its log.
    """

    name: str
    type: str
    status: str
    tone: str
    x: float
    y: float
    seconds: float | None
    start: float | None
    width: float | None
    is_cached: bool
    attempts: int
    branch: str
    job_kind: str
    job: str
    reason: str
    look: str


@dataclass
class RunStory:
    """
    One run as the page draws it: how it went in a sentence, its steps and arrows, the drawing's size, and the command
    that retries it from the step that failed ('' when it didn't fail).
    """

    name: str
    arn: str
    status: str
    tone: str
    started: datetime | None
    seconds: float | None
    summary: str
    steps: list[StepBox] = field(default_factory=list)
    edges: list[StepEdge] = field(default_factory=list)
    width: float = 0.0
    height: float = 0.0
    box_width: float = STEP_WIDTH
    box_height: float = STEP_HEIGHT
    retry: str = ""


def run_mark(run: PipelineRunSummary) -> RunMark:
    """
    One of a pipeline's runs as a square.
    """
    return RunMark(run.name, run.arn, _WORDS.get(run.status, run.status), _RUN_TONES.get(run.status, ""), run.started)


def _streak(runs: list[PipelineRunSummary]) -> int:
    count = 0
    for run in runs:
        if run.status != "Failed":
            break
        count += 1
    return count


def pipeline_line(pipeline: PipelineInfo) -> PipelineLine:
    """
    One pipeline with its latest runs.
    """
    latest = pipeline.runs[0] if pipeline.runs else None
    mark = run_mark(latest) if latest else None
    return PipelineLine(
        name=pipeline.name, description=pipeline.description, status=mark.status if mark else "Never ran",
        tone=mark.tone if mark else "", last_run=latest.started if latest else pipeline.last_run,
        streak=_streak(pipeline.runs), reason=run_reason(latest.failure) if latest else "",
        runs=[run_mark(run) for run in pipeline.runs])


def pipelines_verdict(report: PipelinesReport, lines: list[PipelineLine]) -> TabVerdict:
    """
    How the region's pipelines stand: the one failing, how many times in a row and at which step.
    """
    if "pipelines" in report.errors:
        return TabVerdict("The pipelines couldn't be read.")
    if not lines:
        return TabVerdict("There are no pipelines here.")
    failing = [line for line in lines if line.streak]
    running = sum(line.tone == "live" for line in lines)
    if not failing:
        detail = f"{running} running now" if running else ""
        if not any(line.runs for line in lines):
            return TabVerdict(f"{_plural(len(lines), 'pipeline')}, and none has run lately.")
        return TabVerdict("Every pipeline's latest run went well.", detail, "ok")
    first = failing[0]
    if len(failing) > 1:
        names = ", ".join(line.name for line in failing)
        return TabVerdict(f"The latest run of {len(failing)} pipelines failed.", names, "bad")
    times = f"{_TIMES.get(first.streak, f'{first.streak} times')} in a row" if first.streak > 1 else "in its latest run"
    others = len(lines) - 1
    fine = f"the other {others} are fine" if others > 1 else "the other one is fine" if others else ""
    step = _FAILED_STEP.match(first.reason)
    where = f", at {step.group(1)}" if step else ""
    reason = "" if step else first.reason[:1].upper() + first.reason[1:]
    return TabVerdict(f"{first.name} failed {times}{where}.", " · ".join(filter(None, [reason, fine])), "bad")


def _run_summary(run: PipelineRun) -> str:
    broken = failed_steps(run)
    never = sum(not step.status for step in run.steps)
    if broken:
        later = f", so {_plural(never, 'step')} never ran" if never else ""
        return f"It broke at {broken[0].name}{later}."
    if run.status == "Failed":
        return f"The run failed: {short_reason(run.failure).rstrip('.')}." if run.failure else "The run failed."
    done = sum(step.status == "Succeeded" for step in run.steps)
    if not run.is_finished:
        return f"{done} of {_plural(len(run.steps), 'step')} done."
    return f"{_plural(done, 'step')} ran."


def _step_tone(step: PipelineStep) -> str:
    return _RUN_TONES.get(step.status, "")


def run_story(run: PipelineRun, now: datetime | None = None) -> RunStory:
    """
    pipeline_run()'s report as the page draws it.
    """
    now = now or _utcnow()
    layout = pipeline_layout(run.steps)
    bars, _ = step_waterfall(run, now)
    place = {bar.name: bar for bar in bars}
    steps = []
    for node in layout.nodes:
        step, bar = node.step, place.get(node.step.name)
        steps.append(StepBox(
            name=step.name, type=step.type, status=_WORDS.get(step.status, step.status) or "Never ran",
            tone=_step_tone(step), x=node.x, y=node.y, seconds=step.seconds(now), start=bar.start if bar else None,
            width=bar.width if bar else None, is_cached=step.cached, attempts=step.attempts, branch=step.branch[1],
            job_kind=step.job[0], job=step.job[1], reason=short_reason(step.failure),
            look=step_next(step)))
    has_failed = bool(failed_steps(run)) and run.status == "Failed"
    retry = f"aws sagemaker retry-pipeline-execution --pipeline-execution-arn {run.arn}" if has_failed else ""
    return RunStory(
        name=run.name, arn=run.arn, status=_WORDS.get(run.status, run.status), tone=_RUN_TONES.get(run.status, ""),
        started=run.started, seconds=run.seconds(now), summary=_run_summary(run), steps=steps, edges=layout.edges,
        width=layout.width, height=layout.height, retry=retry)
