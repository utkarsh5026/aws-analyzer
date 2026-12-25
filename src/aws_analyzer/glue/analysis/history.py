"""
What a job's runs say together, pure: how long one usually takes, how many failed since the last that worked, what
changed before they began to, and how much of its workers a measured run used.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from statistics import median

from ..._kit.fmt import _duration, _utcnow
from ..models import GlueRun, JobFacts, MetricPoint

FEWEST_RUNS = 3
SLOW_RATIO = 1.75
SLOW_SECONDS = 300
_WORKERS_FOR_DRIVER = 1
_DAY = 86400


def time_words(seconds: float) -> str:
    """
    How long a run took, in words: '4m 12s', '8 hours', '5.9 days'.
    """
    if seconds >= 2 * _DAY:
        return f"{seconds / _DAY:.1f} days".replace(".0 ", " ")
    if seconds >= 3600 and seconds % 3600 == 0:
        hours = round(seconds / 3600)
        return f"{hours} hour{'' if hours == 1 else 's'}"
    return _duration(seconds)


def typical_seconds(runs: list[GlueRun]) -> float | None:
    """
    How long a run that works usually takes: the median; None with none.
    """
    times = [run.seconds for run in runs if run.is_good and run.seconds]
    return median(times) if times else None


def seconds_so_far(run: GlueRun, now: datetime | None = None) -> float:
    """
    How long a run has taken: what Glue counted, or since it started for one still running.
    """
    if run.is_going and run.started:
        return max(run.seconds, ((now or _utcnow()) - run.started).total_seconds())
    return run.seconds


@dataclass
class Slowdown:
    """
    A run that took much longer than the ones before it.
    """

    run: GlueRun
    seconds: float
    typical: float

    @property
    def ratio(self) -> float:
        return self.seconds / self.typical


def slowdown(facts: JobFacts) -> Slowdown | None:
    """
    The newest run, when it took (or is taking) much longer than usual; None when it didn't, when there are too few before
    it to say, or for a streaming job, which has no usual time.
    """
    runs = [run for run in facts.runs if run.is_good or run.is_going]
    if facts.job.is_streaming or not runs:
        return None
    before = [run for run in runs[1:] if run.is_good]
    typical = typical_seconds(before)
    if typical is None or len(before) < FEWEST_RUNS:
        return None
    seconds = seconds_so_far(runs[0])
    is_slow = seconds > SLOW_RATIO * typical and seconds - typical >= SLOW_SECONDS
    return Slowdown(runs[0], seconds, typical) if is_slow else None


def settled_runs(facts: JobFacts) -> list[GlueRun]:
    """
    The runs that worked or failed, newest first: not those running, nor those somebody stopped.
    """
    return [run for run in facts.runs if run.is_good or run.is_failed]


def failing_streak(facts: JobFacts) -> list[GlueRun]:
    """
    The failed runs since the last that worked, newest first; [] when the newest worked.
    """
    streak = []
    for run in settled_runs(facts):
        if not run.is_failed:
            break
        streak.append(run)
    return streak


def last_good(facts: JobFacts, before: GlueRun | None = None) -> GlueRun | None:
    """
    The newest run that worked, or the newest before a given one.
    """
    return next((run for run in facts.runs if run.is_good and (before is None or run.moment < before.moment)), None)


def _setting_changes(older: GlueRun, newer: GlueRun) -> list[str]:
    changes = []
    was, now = older.capacity, newer.capacity
    if was.version != now.version:
        changes.append(f"Glue {was.version or '?'} became {now.version or '?'}")
    if was.words != now.words:
        changes.append(f"its workers went from {was.words or 'none'} to {now.words or 'none'}")
    if was.execution_class != now.execution_class:
        changes.append("it moved to Flex" if now.is_flex else "it moved off Flex")
    if (older.settings, older.argument_names) != (newer.settings, newer.argument_names):
        changes.append("it was given different arguments")
    return changes


def what_changed(facts: JobFacts, older: GlueRun | None, newer: GlueRun) -> list[str]:
    """
    What's different about a run from one before it, each in a few words: its version, workers and arguments, and whether
    the job itself was changed in between. A script edited in S3 isn't seen.
    """
    if older is None:
        return []
    changes = _setting_changes(older, newer)
    changed = facts.job.changed
    if changed and older.started and newer.started and older.started < changed <= newer.started:
        changes.append("the job's settings or script were saved")
    return changes


@dataclass
class WorkerUse:
    """
    How much of its workers a run used: the most the work could have kept busy, beside those it had.
    """

    needed: int
    had: int

    @property
    def is_wasteful(self) -> bool:
        return self.had >= 4 and self.needed * 2 <= self.had


def worker_use(points: list[MetricPoint]) -> WorkerUse | None:
    """
    How many of its workers a run used, from its Spark metrics; None without them.
    """
    had = [point.executors for point in points if point.executors]
    needed = [point.needed for point in points if point.needed is not None]
    if not had or not needed:
        return None
    return WorkerUse(max(round(max(needed)), 1), round(max(had)))


def workers_to_try(use: WorkerUse) -> int:
    """
    How many workers would do: those the work kept busy, a few to spare, and the driver's.
    """
    return max(round(use.needed * 1.25) + _WORKERS_FOR_DRIVER, 2)


def peak_of(points: list[MetricPoint], name: str) -> float | None:
    """
    The highest a run's metric reached; None without it.
    """
    values = [getattr(point, name) for point in points if getattr(point, name) is not None]
    return max(values) if values else None
