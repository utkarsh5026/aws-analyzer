"""
What a knowledge base's sync history says, pure: the verdict that opens the web page's Syncs tab (one sentence, the
numbers behind it and its tone), what each sync came to in a word, the history's totals, what a data source's next
sync has to do (SyncPlan) and how one that was started stands (sync_story). Reads nothing from AWS.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass
from datetime import datetime

from ..._kit.fmt import _plural, human_age
from ..models import DataSourceInfo, FileInventory, IngestionJob, KnowledgeBaseInfo
from .actions import TO_CONVERT, TO_FIX
from .listing import _names
from .overview import COMPLETE_SYNC, FAILED_SYNC, LISTED_KINDS, OverviewVerdict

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


@dataclass
class SyncPlan:
    """
    A data source's files next to its index: how many there are (`total`), how many are indexed as they are in the
    source (`current`), and what its next sync has to do: add the `new`, index the `changed` again, remove the
    `deleted` and try the `failed` again (`expected` in all). Bedrock doesn't read the `unread`. `is_partial`: the
    files couldn't all be read, so there may be more.
    """

    total: int
    current: int
    new: int
    changed: int
    deleted: int
    failed: int
    unread: int
    expected: int
    is_partial: bool


def sync_plan(inventory: FileInventory, data_source_id: str) -> SyncPlan | None:
    """
    What a data source's next sync has to do, or None for one whose files can't be listed (a web crawler, ...).
    """
    if inventory.kinds.get(data_source_id) not in LISTED_KINDS:
        return None
    states = [f.state for f in inventory.files if f.data_source_id == data_source_id]
    new, changed, deleted = states.count("new"), states.count("changed"), states.count("deleted")
    failed = sum(1 for state in states if state in TO_FIX)
    return SyncPlan(
        total=len(states), current=states.count("indexed"), new=new, changed=changed, deleted=deleted, failed=failed,
        unread=sum(1 for state in states if state in TO_CONVERT), expected=new + changed + deleted + failed,
        is_partial=bool(inventory.truncated.get(data_source_id) or inventory.errors.get(data_source_id)),
    )


def files_handled(job: IngestionJob) -> int:
    """
    How many files a sync has dealt with so far: added, updated, removed or failed on.
    """
    return job.new + job.modified + job.deleted + job.failed


def _index_changes(job: IngestionJob) -> str:
    """
    '3 added, 1 updated, 2 removed', '' when it changed nothing.
    """
    parts = ((job.new, "added"), (job.modified, "updated"), (job.deleted, "removed"))
    return ", ".join(f"{count:,} {what}" for count, what in parts if count)


def _running_story(job: IngestionJob, name: str, expected: int | None) -> OverviewVerdict:
    handled = files_handled(job)
    if not job.scanned and not handled:
        return OverviewVerdict(f"The sync of {name} has started", "Bedrock is listing its files.", "")
    if expected and handled <= expected:
        headline = f"Syncing {name}: {handled:,} of about {_plural(expected, 'file')} done"
    else:
        headline = f"Syncing {name}: {_plural(handled, 'file')} done"
    changes = _index_changes(job)
    looked = f"{_plural(job.scanned, 'file')} looked at{f', {changes}' if changes else ''}."
    return OverviewVerdict(headline, f"{looked} It goes on if you leave this page.", "")


def _finished_story(job: IngestionJob, name: str) -> OverviewVerdict:
    changes = _index_changes(job)
    unchanged = max(0, job.scanned - job.new - job.modified - job.failed - job.skipped)
    looked = f"{_plural(job.scanned, 'file')} looked at"
    kept = f", {unchanged:,} already up to date" if unchanged else ""
    if job.failed:
        done = f" The rest: {changes}." if changes else ""
        return OverviewVerdict(f"{name} synced, but {_plural(job.failed, 'file')} failed",
                               f"{looked}{kept}.{done} Searches don't see the latest version of a file that failed.",
                               "warn")
    headline = f"{name} is synced: {changes}" if changes else f"{name} is synced: nothing had changed"
    return OverviewVerdict(headline, f"{looked}{kept}.", "ok")


def sync_story(job: IngestionJob, name: str, expected: int | None = None) -> OverviewVerdict:
    """
    How one sync of the data source `name` stands, in a sentence and the numbers behind it. `expected` is how many
    files were waiting for it when it started, when that's known.
    """
    if job.running:
        return _running_story(job, name, expected)
    if job.status == COMPLETE_SYNC:
        return _finished_story(job, name)
    changes = _index_changes(job)
    before = f"Before that: {changes}." if changes else "Searches use what earlier syncs indexed."
    if job.status == FAILED_SYNC:
        why = f"{job.failure_reasons[0].rstrip('.')}. " if job.failure_reasons else ""
        return OverviewVerdict(f"The sync of {name} failed", f"{why}{before}", "bad")
    return OverviewVerdict(f"The sync of {name} was stopped", before, "warn")


def sync_outcome(job: IngestionJob) -> tuple[str, str]:
    """
    What a sync came to, and its tone: ('Done', 'ok'), ('2 files left out', 'warn'), ('Failed', 'bad').
    """
    if job.status == COMPLETE_SYNC and job.failed:
        return f"{_plural(job.failed, 'file')} left out", "warn"
    return OUTCOMES.get(job.status, (job.status.capitalize().replace("_", " "), ""))


def syncs_within(jobs: list[IngestionJob], since: datetime, until: datetime | None = None) -> list[IngestionJob]:
    """
    The syncs that started from `since` on, before `until` when there is one.
    """
    started = [job for job in jobs if job.started and job.started >= since]
    return started if until is None else [job for job in started if job.started < until]


def sync_totals(jobs: list[IngestionJob]) -> SyncTotals:
    """
    These syncs added up (see SyncTotals).
    """
    took = [job.duration.total_seconds() for job in jobs if job.status == COMPLETE_SYNC and job.duration]
    return SyncTotals(
        ran=len(jobs),
        failed=sum(1 for job in jobs if job.status == FAILED_SYNC),
        changed=sum(job.new + job.modified + job.deleted for job in jobs),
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
