"""
Glue's answers turned into the models, pure. The value of an argument the user made up is never kept, only its name.
"""

from __future__ import annotations

from typing import Any

from ..helpers import SHOWN_ARGUMENTS, SPARK
from ..models import Capacity, GlueJob, GlueRun, GlueTrigger


def split_arguments(raw: dict[str, str] | None) -> tuple[dict[str, str], list[str]]:
    """
    A job's or run's arguments: Glue's own settings with their values, and the names of the others.
    """
    given = raw or {}
    settings = {name: value for name, value in given.items() if name in SHOWN_ARGUMENTS}
    return settings, sorted(name for name in given if name not in SHOWN_ARGUMENTS)


def _capacity(raw: dict[str, Any]) -> Capacity:
    return Capacity(
        version=raw.get("GlueVersion", ""), worker_type=raw.get("WorkerType", ""), workers=raw.get("NumberOfWorkers"),
        max_capacity=raw.get("MaxCapacity"), execution_class=raw.get("ExecutionClass") or "STANDARD",
    )


def parse_job(raw: dict[str, Any]) -> GlueJob:
    """
    One of GetJobs' Jobs.
    """
    command = raw.get("Command") or {}
    settings, names = split_arguments(raw.get("DefaultArguments"))
    return GlueJob(
        name=raw["Name"], kind=command.get("Name") or SPARK, script=command.get("ScriptLocation", ""),
        python=command.get("PythonVersion", ""), capacity=_capacity(raw), timeout=raw.get("Timeout"),
        max_retries=raw.get("MaxRetries") or 0,
        most_at_once=(raw.get("ExecutionProperty") or {}).get("MaxConcurrentRuns") or 1,
        role=raw.get("Role", "").rsplit("/", 1)[-1], connections=(raw.get("Connections") or {}).get("Connections", []),
        settings=settings, argument_names=names, security_configuration=raw.get("SecurityConfiguration", ""),
        description=raw.get("Description", ""), created=raw.get("CreatedOn"), changed=raw.get("LastModifiedOn"),
    )


def parse_run(raw: dict[str, Any]) -> GlueRun:
    """
    One of GetJobRuns' JobRuns.
    """
    settings, names = split_arguments(raw.get("Arguments"))
    return GlueRun(
        id=raw["Id"], job=raw.get("JobName", ""), state=raw.get("JobRunState", ""), started=raw.get("StartedOn"),
        ended=raw.get("CompletedOn"), seconds=raw.get("ExecutionTime") or 0.0, dpu_seconds=raw.get("DPUSeconds"),
        capacity=_capacity(raw), attempt=raw.get("Attempt") or 0, previous=raw.get("PreviousRunId", ""),
        trigger=raw.get("TriggerName", ""), error=raw.get("ErrorMessage", ""), detail=raw.get("StateDetail", ""),
        timeout=raw.get("Timeout"), log_group=raw.get("LogGroupName", ""), settings=settings, argument_names=names,
    )


def parse_trigger(raw: dict[str, Any]) -> GlueTrigger:
    """
    One of GetTriggers' Triggers.
    """
    conditions = (raw.get("Predicate") or {}).get("Conditions") or []
    waits_for = [each.get("JobName") or each.get("CrawlerName") or "" for each in conditions]
    return GlueTrigger(
        name=raw["Name"], kind=raw.get("Type", ""), state=raw.get("State", ""), schedule=raw.get("Schedule", ""),
        workflow=raw.get("WorkflowName", ""), waits_for=[name for name in waits_for if name],
        jobs=[action["JobName"] for action in raw.get("Actions") or [] if action.get("JobName")],
    )
