"""
What a knowledge base's Overview says first, pure: the verdict (one sentence, the numbers behind it and its tone), the
checks it passed (a row of short labels, so the good news is said too) and how its files add up. All of it comes from
what describe() and file_inventory() read; nothing here reads AWS.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..._kit.fmt import _plural, human_age
from ..models import DataSourceInfo, FileInventory, IngestionJob, KnowledgeBaseInfo
from .actions import SYNCED_BY_A_SYNC, TO_CONVERT, TO_FIX, files_verdict

FAILED_STATUSES = ("FAILED", "DELETE_UNSUCCESSFUL")
LISTED_KINDS = ("S3", "CUSTOM")
FAILED_SYNC = "FAILED"
COMPLETE_SYNC = "COMPLETE"


@dataclass
class OverviewVerdict:
    """
    The Overview's first sentence (`headline`), the numbers behind it (`detail`) and its tone: 'bad', 'warn', 'ok',
    or '' when there's nothing to judge.
    """

    headline: str
    detail: str
    tone: str


@dataclass
class FileTally:
    """
    A knowledge base's listed files added up: every one, those searches find as they are in S3 (`current`), those that
    failed to index (`failed`), those a sync would bring up to date (changed, new or deleted: `waiting`), those
    Bedrock passes by (skipped or ignored: `unread`) and the rest (being indexed, not checked).
    """

    total: int
    current: int
    failed: int
    waiting: int
    unread: int

    @property
    def others(self) -> int:
        return self.total - self.current - self.failed - self.waiting - self.unread


def tally_files(inventory: FileInventory) -> FileTally:
    """
    The inventory's files counted by what they mean for searches (see FileTally).
    """
    states = [f.state for f in inventory.files]
    return FileTally(
        total=len(states),
        current=states.count("indexed"),
        failed=sum(1 for state in states if state in TO_FIX),
        waiting=sum(1 for state in states if state in SYNCED_BY_A_SYNC),
        unread=sum(1 for state in states if state in TO_CONVERT),
    )


def _source_names(sources: list[DataSourceInfo]) -> str:
    return " and ".join(ds.name or ds.id for ds in sources)


def _last_sync_words(info: KnowledgeBaseInfo, now: datetime) -> str:
    """
    'Last synced 1d ago (help-center).' for the newest complete sync of any data source, '' when none finished.
    """
    finished = [(ds.last_success, ds) for ds in info.data_sources if ds.last_success and ds.last_success.started]
    if not finished:
        return ""
    newest, source = max(finished, key=lambda pair: pair[0].started)
    return f"Last synced {human_age(newest.started, now)} ({source.name or source.id})."


def _failed_kb_verdict(info: KnowledgeBaseInfo) -> OverviewVerdict:
    reason = info.failure_reasons[0] if info.failure_reasons else "Bedrock gives no reason"
    return OverviewVerdict(f"The knowledge base is {info.status}, so searches and answers can fail",
                           f"{reason.rstrip('.')}.", "bad")


def _waiting_words(inventory: FileInventory) -> str:
    waiting = tally_files(inventory).waiting
    return f" {_plural(waiting, 'file')} {'waits' if waiting == 1 else 'wait'} for it." if waiting else ""


def _never_synced_verdict(info: KnowledgeBaseInfo, inventory: FileInventory) -> OverviewVerdict | None:
    """
    'Nothing is searchable yet' when no data source has a finished sync and none is running.
    """
    sources = info.data_sources
    has_finished = any(ds.last_success for ds in sources)
    if not sources or has_finished or "ingestion" in info.errors:
        return None
    running = [ds for ds in sources if ds.last_sync and ds.last_sync.status not in (FAILED_SYNC, COMPLETE_SYNC)]
    if running:
        return OverviewVerdict("Its first sync is still running", f"{_source_names(running)} is being indexed.", "warn")
    failed = [ds for ds in sources if ds.last_sync and ds.last_sync.status == FAILED_SYNC]
    if failed:
        return OverviewVerdict("Nothing is searchable yet: every sync so far failed",
                               f"{_source_names(failed)}'s last sync failed; the fixes below say why.", "bad")
    noun = "it has" if len(sources) == 1 else "they have"
    detail = f"{_source_names(sources)}: {noun} never been synced.{_waiting_words(inventory)}"
    return OverviewVerdict("Nothing is searchable yet", detail, "bad")


def _files_headline(tally: FileTally) -> str:
    """
    '2 files failed to index, and 3 more wait for a sync', the parts that apply, worst first.
    """
    parts = []
    if tally.failed:
        parts.append(f"{_plural(tally.failed, 'file')} failed to index")
    if tally.waiting:
        noun = _plural(tally.waiting, "file") if not parts else f"{tally.waiting:,} more"
        verb = "waits" if tally.waiting == 1 else "wait"
        parts.append(f"{noun} {verb} for a sync")
    if tally.unread and not parts:
        parts.append(f"{_plural(tally.unread, 'file')} {'is' if tally.unread == 1 else 'are'} a type Bedrock "
                     "doesn't read")
    return ", and ".join(parts)


def _failed_syncs(info: KnowledgeBaseInfo) -> list[DataSourceInfo]:
    return [ds for ds in info.data_sources if ds.last_sync and ds.last_sync.status == FAILED_SYNC]


def overview_verdict(info: KnowledgeBaseInfo, inventory: FileInventory, warnings: int,
                     now: datetime) -> OverviewVerdict:
    """
    The Overview's first sentence: the knowledge base FAILED, else nothing is searchable yet, else files that failed
    or wait for a sync, else a data source whose last sync failed, else how many warnings its setup has, else that it's
    up to date. `warnings` is how many findings are warnings.
    """
    if info.status in FAILED_STATUSES:
        return _failed_kb_verdict(info)
    never = _never_synced_verdict(info, inventory)
    if never is not None:
        return never
    last_sync = _last_sync_words(info, now)
    tally = tally_files(inventory)
    headline = _files_headline(tally)
    if headline:
        tone = "bad" if tally.failed else "warn"
        return OverviewVerdict(headline, f"{files_verdict(inventory)} {last_sync}".strip(), tone)
    failed = _failed_syncs(info)
    if failed:
        return OverviewVerdict(f"The last sync of {_source_names(failed)} failed",
                               f"Searches use what earlier syncs indexed. {last_sync}".strip(), "warn")
    if warnings:
        noun = "warning" if warnings == 1 else "warnings"
        return OverviewVerdict(f"Its files are in, with {warnings:,} {noun} about its setup",
                               f"{files_verdict(inventory)} {last_sync}".strip(), "warn")
    up_to_date = files_verdict(inventory) or "Nothing in its settings to fix."
    return OverviewVerdict("Up to date", f"{up_to_date} {last_sync}".strip(), "ok")


def _sync_checks(info: KnowledgeBaseInfo) -> list[str]:
    sources = info.data_sources
    if not sources or "ingestion" in info.errors:
        return []
    checks = []
    if all(ds.last_success for ds in sources):
        checks.append("Every data source synced")
    last_syncs = [ds.last_sync for ds in sources]
    if all(job and job.status == COMPLETE_SYNC and not job.failed for job in last_syncs):
        checks.append("Last syncs had no failures")
    return checks


def _file_checks(inventory: FileInventory) -> list[str]:
    tally = tally_files(inventory)
    if not tally.total:
        return []
    checks = []
    if not tally.failed:
        checks.append("No file failed to index")
    if not tally.waiting:
        checks.append("Up to date with S3")
    if not tally.unread:
        checks.append("Every file a type Bedrock reads")
    return checks


def passing_checks(info: KnowledgeBaseInfo, inventory: FileInventory) -> list[str]:
    """
    The checks the knowledge base passed, each a few words ('Up to date with S3'), only for what was read.
    """
    checks = ["Active"] if info.status == "ACTIVE" else []
    checks += _sync_checks(info)
    checks += _file_checks(inventory)
    policies = [ds.deletion_policy for ds in info.data_sources]
    if policies and all(policy == "DELETE" for policy in policies):
        checks.append("Chunks go when their source does")
    return checks


def recent_syncs(info: KnowledgeBaseInfo, since: datetime) -> list[tuple[DataSourceInfo, IngestionJob]]:
    """
    Every data source's syncs that started since `since`, oldest first, each with its data source.
    """
    found = [(ds, job) for ds in info.data_sources for job in ds.jobs if job.started and job.started >= since]
    return sorted(found, key=lambda pair: pair[1].started)


def unlisted_sources(inventory: FileInventory) -> list[str]:
    """
    The data sources Bedrock keeps no file list for (a web crawler, Confluence, ...), by name: their files can't be
    counted.
    """
    return [inventory.sources.get(ds_id, ds_id) for ds_id, kind in inventory.kinds.items()
            if kind not in LISTED_KINDS]
