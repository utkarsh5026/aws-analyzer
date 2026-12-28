"""
The things that run for a while in AWS and then end, whoever started them: a Step Functions execution, a knowledge
base's sync, a Glue job's run, a SageMaker training job or pipeline run, an ECS deployment. Each is an Ending: what it's
called and the page that shows it, and one cheap read that says whether it's over and how it went. follower.py asks them
again and again; another kind of thing is one more Ending in ENDINGS, and nothing else here or in the page's
`KeepMePosted` changes.

A thing is named by its `parts`, in the order its Ending gives. Nothing here loads an analyzer: `core` is one already.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import quote, urlencode

from ..._kit.fmt import _duration
from .errands import EXECUTION, Errand, Outcome

SYNC = "sync"
GLUE_RUN = "glue_run"
TRAINING_JOB = "training_job"
PIPELINE_RUN = "pipeline_run"
DEPLOYMENT = "deployment"

_STILL_RUNNING = frozenset({"RUNNING", "PENDING_REDRIVE"})
_ENDED_WORDS = {
    "SUCCEEDED": "worked", "FAILED": "failed", "TIMED_OUT": "ran out of time", "TIMEOUT": "ran out of time",
    "ABORTED": "was stopped", "STOPPED": "was stopped", "ERROR": "failed", "EXPIRED": "never got to start",
    "COMPLETED": "is done", "COMPLETE": "is done", "COMPLETEDWITHFAILURES": "finished with failures",
}
_ARN_PARTS = 8
_MACHINE_IN_ARN, _NAME_IN_ARN = 6, 7


@dataclass(frozen=True)
class Look:
    """
    A thing as it stands: when it started, and how it ended, None while it runs.
    """

    started: datetime | None
    outcome: Outcome | None


@dataclass(frozen=True)
class Ending:
    """
    One kind of thing with an end: its service, how many parts name one, what to call one (`errand`; it may read AWS
    once) and how one stands now (`look`, which gets its title).
    """

    service: str
    parts: int
    errand: Callable[[Any, tuple[str, ...]], Errand]
    look: Callable[[Any, tuple[str, ...], str], Look]


def _page(service: str, kind: str, name: str, **args: str) -> str:
    query = f"?{urlencode(args, quote_via=quote)}" if args else ""
    return f"#/{service}/@{kind}/{quote(name, safe='')}{query}"


def _ended(title: str, status: str, seconds: float | None) -> str:
    """
    'orders: o-1 failed after 1m 30s'.
    """
    took = "" if seconds is None else f" after {_duration(seconds)}"
    return f"{title} {_ENDED_WORDS.get(status.upper(), status.lower())}{took}"


def _seconds(started: datetime | None, ended: datetime | None) -> float | None:
    return (ended - started).total_seconds() if started and ended else None


def _execution(_core: Any, parts: tuple[str, ...]) -> Errand:
    named = parts[0].split(":")
    if len(named) != _ARN_PARTS or named[5] != "execution":
        raise ValueError("Only a Standard execution can be followed to its end: Step Functions doesn't say how an "
                         "Express one ended.")
    machine, name = named[_MACHINE_IN_ARN], named[_NAME_IN_ARN]
    return Errand(EXECUTION, "stepfunctions", f"{machine}: {name}",
                  _page("stepfunctions", "execution", name, machine=machine), thing=f"state machine|{machine}")


def _look_at_execution(core: Any, parts: tuple[str, ...], title: str) -> Look:
    execution = core.execution_status(parts[0])
    if execution.status in _STILL_RUNNING:
        return Look(execution.start, None)
    said = _ended(title, execution.status, execution.seconds)
    if not execution.failed:
        return Look(execution.start, Outcome(False, said, action="See its steps"))
    more = ": ".join(part for part in (execution.error, execution.cause) if part)
    return Look(execution.start, Outcome(True, said, more, action="See where it failed"))


def _sync(core: Any, parts: tuple[str, ...]) -> Errand:
    kb, source, _ = parts
    kb_id = core.resolve(kb)
    name, source_name = core.kb_name(kb_id), core.data_source_names(kb_id).get(source, source)
    return Errand(SYNC, "bedrock_kb", f"{name}: sync of {source_name}", _page("bedrock_kb", "kb", name, tab="syncs"),
                  thing=f"knowledge base|{name}")


def _look_at_sync(core: Any, parts: tuple[str, ...], title: str) -> Look:
    from ...bedrock_kb.analysis.syncs import sync_story

    job = core.ingestion_job(*parts)
    if job.running:
        return Look(job.started, None)
    said = _ended(title, job.status, job.duration.total_seconds() if job.duration else None)
    left_out = f", {job.failed:,} left out" if job.failed and job.status == "COMPLETE" else ""
    story = sync_story(job, title.rpartition(" of ")[2])
    return Look(job.started, Outcome(not job.ok, f"{said}{left_out}", story.detail,
                                     action="See its syncs" if job.ok else "See what went wrong"))


def _glue_run(_core: Any, parts: tuple[str, ...]) -> Errand:
    job, run = parts
    return Errand(GLUE_RUN, "glue", f"{job}: Glue run", _page("glue", "job_run", run, job=job), thing=f"glue job|{job}")


def _look_at_glue_run(core: Any, parts: tuple[str, ...], title: str) -> Look:
    from ...glue import explain_failure

    run = core.run_status(*parts)
    if run.is_going:
        return Look(run.started, None)
    said = _ended(title, run.state, _seconds(run.started, run.ended))
    if run.is_good:
        return Look(run.started, Outcome(False, said, action="See the run"))
    failure = explain_failure(run) if run.is_failed else None
    more = f"{failure.title}. {failure.fix}" if failure else ""
    return Look(run.started, Outcome(True, said, more, action="See why"))


def _training_job(_core: Any, parts: tuple[str, ...]) -> Errand:
    name = parts[0]
    return Errand(TRAINING_JOB, "sagemaker_env", f"{name}: training", _page("sagemaker_env", "training_job", name),
                  thing=f"training job|{name}")


def _look_at_training_job(core: Any, parts: tuple[str, ...], title: str) -> Look:
    from ...sagemaker_env import short_reason

    job = core.training_job(parts[0], logs=False).job
    started = job.started or job.created
    if not job.is_finished:
        return Look(started, None)
    said, is_good = _ended(title, job.status, job.seconds()), job.status == "Completed"
    return Look(started, Outcome(not is_good, said, short_reason(job.failure),
                                 action="See its results" if is_good else "See why"))


def _pipeline_run(core: Any, parts: tuple[str, ...]) -> Errand:
    pipeline, arn = parts
    query = urlencode({"pipeline": pipeline, "run": arn}, quote_via=quote)
    return Errand(PIPELINE_RUN, "sagemaker_env", f"{pipeline}: {core.pipeline_run_status(pipeline, arn).name}",
                  f"#/sagemaker_env/pipelines?{query}", thing=f"pipeline|{pipeline}")


def _look_at_pipeline_run(core: Any, parts: tuple[str, ...], title: str) -> Look:
    run = core.pipeline_run_status(*parts)
    if not run.is_finished:
        return Look(run.started, None)
    is_good = run.status == "Succeeded"
    return Look(run.started, Outcome(not is_good, _ended(title, run.status, run.seconds()), run.failure,
                                     action="See the run" if is_good else "See the step that failed"))


def _deployment(_core: Any, parts: tuple[str, ...]) -> Errand:
    ref = parts[0]
    return Errand(DEPLOYMENT, "ecs", f"{ref}: deployment", _page("ecs", "service", ref), thing=f"ecs service|{ref}")


def _look_at_deployment(core: Any, parts: tuple[str, ...], title: str) -> Look:
    deployment = core.deployment_status(*parts)
    if deployment is None or deployment.status != "PRIMARY":
        return Look(None, Outcome(True, f"{title} was replaced by a newer one", action="See the service"))
    if deployment.rollout == "IN_PROGRESS":
        return Look(deployment.created, None)
    said = _ended(title, deployment.rollout or "COMPLETED", _seconds(deployment.created, deployment.updated))
    has_failed = deployment.rollout == "FAILED"
    more = deployment.reason if has_failed else f"{deployment.running} of {deployment.desired} tasks running"
    return Look(deployment.created, Outcome(has_failed, said, more, action="See why" if has_failed else "See the service"))


ENDINGS: dict[str, Ending] = {
    EXECUTION: Ending("stepfunctions", 1, _execution, _look_at_execution),
    SYNC: Ending("bedrock_kb", 3, _sync, _look_at_sync),
    GLUE_RUN: Ending("glue", 2, _glue_run, _look_at_glue_run),
    TRAINING_JOB: Ending("sagemaker_env", 1, _training_job, _look_at_training_job),
    PIPELINE_RUN: Ending("sagemaker_env", 2, _pipeline_run, _look_at_pipeline_run),
    DEPLOYMENT: Ending("ecs", 2, _deployment, _look_at_deployment),
}


def ending_of(kind: str, parts: tuple[str, ...]) -> Ending:
    """
    How things of a kind end; a ValueError when there's no such kind, or it isn't named by these parts.
    """
    ending = ENDINGS.get(kind)
    if ending is None or len(parts) != ending.parts or not all(parts):
        raise ValueError("That isn't something whose end can be told.")
    return ending
