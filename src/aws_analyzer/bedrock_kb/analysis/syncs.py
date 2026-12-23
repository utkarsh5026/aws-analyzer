"""
What a knowledge base's sync history says, pure: the verdict that opens the web page's Syncs tab (one sentence, the
numbers behind it and its tone), what each sync came to in a word, and the history's totals. Reads nothing from AWS.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass
from datetime import datetime, timedelta

from ..._kit.fmt import _plural, human_age
from ..models import DataSourceInfo, IngestionJob, KnowledgeBaseInfo
from .listing import _names
from .overview import COMPLETE_SYNC, FAILED_SYNC, OverviewVerdict

OUTCOMES = {
    "COMPLETE": ("Done", "ok"),
    "FAILED": ("Failed", "bad"),
    "STARTING": ("Starting", ""),
    "IN_PROGRESS": ("Running", ""),
    "STOPPING": ("Stopping", ""),
    "STOPPED": ("Stopped", "warn"),
}


@dataclass
class SyncTotals:
    """
    A window of syncs added up: how many ran and failed, the files they added, changed and deleted, and how long one
    that finished usually takes, in seconds (None when none finished).
    """

    ran: int
    failed: int
    changed: int
    typical_seconds: float | None


def sync_outcome(job: IngestionJob) -> tuple[str, str]:
    """
    What a sync came to, and its tone: ('Done', 'ok'), ('2 files left out', 'warn'), ('Failed', 'bad').
    """
    if job.status == COMPLETE_SYNC and job.failed:
        return f"{_plural(job.failed, 'file')} left out", "warn"
    return OUTCOMES.get(job.status, (job.status.capitalize().replace("_", " "), ""))


def sync_totals(jobs: list[IngestionJob], since: datetime) -> SyncTotals:
    """
    The syncs that started since `since`, added up (see SyncTotals).
    """
    recent = [job for job in jobs if job.started and job.started >= since]
    took = [job.duration.total_seconds() for job in recent if job.status == COMPLETE_SYNC and job.duration]
    return SyncTotals(
        ran=len(recent),
        failed=sum(1 for job in recent if job.status == FAILED_SYNC),
        changed=sum(job.new + job.modified + job.deleted for job in recent),
        typical_seconds=statistics.median(took) if took else None,
    )


def _newest_done(jobs: list[IngestionJob]) -> IngestionJob | None:
    return next((job for job in jobs if job.status == COMPLETE_SYNC), None)


def _failed_verdict(failed: list[DataSourceInfo], done: IngestionJob | None, now: datetime) -> OverviewVerdict:
    reasons = [reason for ds in failed if ds.last_sync for reason in ds.last_sync.failure_reasons]
    why = f"{reasons[0].rstrip('.')}. " if reasons else ""
    left = f"Searches use what the sync {human_age(done.started, now)} indexed." if done else "Nothing is searchable."
    return OverviewVerdict(f"The last sync of {_names(failed)} failed", f"{why}{left}", "bad")


def syncs_verdict(info: KnowledgeBaseInfo, jobs: list[IngestionJob], waiting: int, now: datetime) -> OverviewVerdict:
    """
    The Syncs tab's first sentence, from the syncs newest first and how many files wait for one: never synced, one
    running, a data source's last sync failed, files its last sync left out, files waiting for the next, else that
    everything is in.
    """
    if not info.data_sources:
        return OverviewVerdict("It has no data source, so there is nothing to sync", "", "warn")
    if not jobs:
        return OverviewVerdict("It has never been synced, so nothing is searchable",
                               f"Sync {_names(info.data_sources)} to index its files.", "bad")
    newest = {ds.id: next((job for job in jobs if job.data_source_id == ds.id), None) for ds in info.data_sources}
    done = _newest_done(jobs)
    running = [ds for ds in info.data_sources if newest[ds.id] and newest[ds.id].running]
    if running:
        return OverviewVerdict(f"A sync of {_names(running)} is running now",
                               "Searches use the files already indexed until it finishes.", "")
    failed = [ds for ds in info.data_sources if newest[ds.id] and newest[ds.id].status == FAILED_SYNC]
    if failed:
        return _failed_verdict(failed, done, now)
    ago = f"Last synced {human_age(done.started, now)}." if done else ""
    waiting_words = f"{_plural(waiting, 'file')} changed in S3 since the last sync" if waiting else ""
    left_out = sum(job.failed for job in newest.values() if job)
    if left_out:
        from_sources = [ds for ds in info.data_sources if newest[ds.id] and newest[ds.id].failed]
        also = f" {waiting_words}." if waiting else ""
        return OverviewVerdict(f"The last sync of {_names(from_sources)} left {_plural(left_out, 'file')} out", f"{ago}{also}".strip(), "warn")
    if waiting:
        return OverviewVerdict(waiting_words, f"{ago} Answers use the old versions until the next one.".strip(), "warn")
    return OverviewVerdict("The last syncs took in every file", ago, "ok")


def syncs_since(now: datetime, days: int) -> datetime:
    """
    When a window of the last `days` days starts.
    """
    return now - timedelta(days=days)
