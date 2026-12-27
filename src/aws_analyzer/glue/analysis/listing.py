"""
What a list of jobs says about each one, pure: its status in a word or two with why, what starts it, and where it goes in
a "problems first" order.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta

from ..._kit.days import is_past, over_days
from ..._kit.fmt import _plural
from ..helpers import schedule_words
from ..models import CONDITIONAL, EVENT, ON_DEMAND, SCHEDULED, WAITING, GlueTrigger, JobFacts
from .cost import runs_cost
from .failures import explain_failure
from .findings import Finding, _lower
from .history import failing_streak, slowdown
from .versions import version_standing

_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}


@dataclass
class JobStatus:
    """
    A job's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok' or 'idle') and why, in a
    few words.
    """

    label: str
    tone: str
    why: str


def _version_status(facts: JobFacts) -> JobStatus | None:
    standing = version_standing(facts.job, facts.until.date()) if facts.until else None
    if standing is None or not standing.is_gone:
        return None
    return JobStatus("Can't run", "bad", f"{standing.name} is gone")


def _failing_status(facts: JobFacts) -> JobStatus | None:
    streak = failing_streak(facts)
    if not streak:
        return None
    why = _lower(explain_failure(streak[0]).title)
    if len(streak) == 1:
        return JobStatus("Last run failed", "bad", why)
    return JobStatus("Failing", "bad", f"{len(streak)} runs in a row, {why}")


def _going_status(facts: JobFacts) -> JobStatus | None:
    going = [run for run in facts.runs if run.is_going]
    if going and all(run.state == WAITING for run in going):
        return JobStatus("Queued", "warn", "waiting for capacity")
    slow = slowdown(facts)
    if slow is not None:
        verb = "it's taking" if slow.run.is_going else "the last took"
        return JobStatus("Slower than usual", "warn", f"{verb} {slow.ratio:.1f} times as long")
    if going:
        return JobStatus("Running", "ok", _plural(len(going), "run") if len(going) > 1 else "")
    if facts.job.is_streaming and facts.has_runs_read:
        return JobStatus("Not running", "warn", "a streaming job runs all the time")
    return None


def _quiet_status(facts: JobFacts) -> JobStatus:
    if any(trigger.is_off for trigger in facts.triggers) and not any(trigger.is_on for trigger in facts.triggers):
        return JobStatus("Switched off", "warn", "its trigger is off")
    return JobStatus("No runs", "idle", f"none in {_window_words(facts)}")


def _window_words(facts: JobFacts) -> str:
    days = round(facts.days)
    last = (facts.until - timedelta(seconds=1)).date() if facts.until else None
    if is_past(last):
        return over_days(max(days, 1), last)
    return f"{days} days" if days > 1 else "a day"


def job_status(facts: JobFacts, found: list[Finding]) -> JobStatus:
    """
    What a job's line says about it, the worst first; 'Reading' while its runs aren't read.
    """
    gone = _version_status(facts)
    if gone is not None:
        return gone
    if not facts.has_runs_read:
        return JobStatus("Unknown", "idle", "its runs couldn't be read") if "runs" in facts.errors else \
            JobStatus("Reading", "idle", "")
    status = _failing_status(facts) or _going_status(facts)
    if status is not None:
        return status
    if not facts.runs:
        return _quiet_status(facts)
    failed = sum(run.is_failed for run in facts.runs)
    if failed:
        return JobStatus("Fails sometimes", "warn", f"{failed} of {_plural(len(facts.runs), 'run')}")
    if all(not run.is_good for run in facts.runs):
        return JobStatus("Stopped", "idle", "somebody stopped its last run")
    warnings = sum(level == "warn" for level, _ in found)
    if warnings:
        return JobStatus("Worth fixing", "warn", _plural(warnings, "thing"))
    return JobStatus("Healthy", "ok", "")


def problem_rank(status: JobStatus, facts: JobFacts, prices: dict[str, float]) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a job: its tone, then the runs failing in a row, what failing cost, and what
    it costs.
    """
    failed = [run for run in facts.runs if run.is_failed]
    return (_TONE_RANKS.get(status.tone, 0), len(failing_streak(facts)), runs_cost(facts, failed, prices),
            runs_cost(facts, facts.runs, prices))


def trigger_words(trigger: GlueTrigger) -> str:
    """
    What starts a trigger's jobs, in words: 'every day at 02:15 UTC', 'after orders-etl'.
    """
    if trigger.kind == SCHEDULED:
        return schedule_words(trigger.schedule)
    if trigger.kind == CONDITIONAL:
        return f"after {', '.join(trigger.waits_for)}" if trigger.waits_for else "after nothing"
    if trigger.kind == EVENT:
        return "on an EventBridge event"
    return "when somebody starts its trigger" if trigger.kind == ON_DEMAND else trigger.kind.lower()


def starts_words(facts: JobFacts) -> str:
    """
    What starts the job, for its line; '' when nothing in Glue does.
    """
    by_need = sorted(facts.triggers, key=lambda trigger: (not trigger.is_on, trigger.kind == ON_DEMAND))
    if not by_need:
        return ""
    more = f" and {len(by_need) - 1} more" if len(by_need) > 1 else ""
    return f"{trigger_words(by_need[0])}{more}"
