"""
What a list of knowledge bases says about each one, from describe() alone (its settings and its data sources' latest
syncs, no file listed): its status in a word or two with why, how many documents its syncs read and failed on, the
warning it leads with, and where it goes in a "problems first" order. Pure: the web page's knowledge base list draws
from it, as Lambda's function list draws from lambda_functions/analysis/listing.py.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.fmt import _plural
from ..models import DataSourceInfo, KnowledgeBaseInfo
from .overview import FAILED_STATUSES, FAILED_SYNC

ACTIVE = "ACTIVE"
VECTOR = "VECTOR"
_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}
_NEEDED_TO_JUDGE = {"data_sources": "data sources", "data_source": "data sources", "ingestion": "syncs"}


@dataclass
class KbStatus:
    """
    A knowledge base's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok', 'idle',
    or '' before it's described) and why, in a few words.
    """

    label: str
    tone: str
    why: str = ""


def documents_read(info: KnowledgeBaseInfo) -> int | None:
    """
    How many documents the last finished sync of each data source read, added up; None when none ever finished.
    """
    finished = [ds.last_success for ds in info.data_sources if ds.last_success]
    return sum(job.scanned for job in finished) if finished else None


def documents_failed(info: KnowledgeBaseInfo) -> int | None:
    """
    How many documents the last finished sync of each data source couldn't index; None when none ever finished.
    """
    finished = [ds.last_success for ds in info.data_sources if ds.last_success]
    return sum(job.failed for job in finished) if finished else None


def _names(sources: list[DataSourceInfo]) -> str:
    first = sources[0].name or sources[0].id
    return first if len(sources) == 1 else f"{first} and {len(sources) - 1} more"


def _kb_state_status(info: KnowledgeBaseInfo) -> KbStatus | None:
    """
    The status of a knowledge base Bedrock itself says isn't usable, None for an active one.
    """
    if info.status in FAILED_STATUSES:
        return KbStatus("Failed", "bad", "searches can fail")
    if info.status and info.status != ACTIVE:
        return KbStatus(info.status.replace("_", " ").capitalize(), "idle", "not ready to search")
    return None


def _unsearchable_status(info: KnowledgeBaseInfo) -> KbStatus | None:
    """
    The status of a knowledge base with nothing to search yet: no data source, or none that ever finished a sync.
    """
    sources = info.data_sources
    if not sources:
        return KbStatus("Empty", "idle", "no data source") if info.kb_type == VECTOR else None
    if any(ds.last_success for ds in sources):
        return None
    if any(ds.last_sync and ds.last_sync.running for ds in sources):
        return KbStatus("First sync", "warn", "nothing to search until it ends")
    if all(ds.last_sync is None for ds in sources):
        return KbStatus("Never synced", "bad", "nothing to search yet")
    return KbStatus("Sync failed", "bad", "nothing to search yet")


def _sync_status(info: KnowledgeBaseInfo) -> KbStatus | None:
    """
    The status of a searchable knowledge base whose syncs left something out, None when they didn't.
    """
    failed = documents_failed(info)
    if failed:
        return KbStatus("Files failed", "bad", f"{_plural(failed, 'file')} not searchable")
    stopped = [ds for ds in info.data_sources if ds.last_sync and ds.last_sync.status == FAILED_SYNC]
    if stopped:
        return KbStatus("Sync failed", "warn", f"{_names(stopped)}, out of date")
    unsynced = [ds for ds in info.data_sources if ds.last_sync is None]
    return KbStatus("Never synced", "warn", _names(unsynced)) if unsynced else None


def kb_status(info: KnowledgeBaseInfo, warnings: int, *, is_described: bool = True) -> KbStatus:
    """
    A knowledge base's status, the worst first: it can't be read or it FAILED, nothing is searchable yet, files or
    syncs that failed, `warnings` about its setup, else healthy. Something it needs to judge that couldn't be read
    makes it 'Not known', never healthy. is_described=False is for one only listed so far.
    """
    if "describe" in info.errors:
        return KbStatus("Can't read", "bad", "its settings couldn't be read")
    state = _kb_state_status(info)
    if state is not None:
        return state
    if not is_described:
        return KbStatus("", "")
    unread = [words for section, words in _NEEDED_TO_JUDGE.items() if section in info.errors]
    if unread:
        return KbStatus("Not known", "idle", f"its {unread[0]} couldn't be read")
    found = _unsearchable_status(info) or _sync_status(info)
    if found is not None:
        return found
    if warnings:
        return KbStatus("Worth a look", "warn", f"{_plural(warnings, 'warning')} about its setup")
    return KbStatus("Healthy", "ok")


def leading_warning(found: list[tuple[str, str]]) -> str:
    """
    The warning a knowledge base's line leads with: its first, or '' when it has none.
    """
    return next((message for level, message in found if level == "warn"), "")


def problem_rank(status: KbStatus, info: KnowledgeBaseInfo, warnings: int) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a knowledge base: by its status's tone, then a FAILED one, the most
    documents that failed, the most warnings and the most documents.
    """
    is_failed = int(info.status in FAILED_STATUSES)
    return (_TONE_RANKS.get(status.tone, 0), is_failed, documents_failed(info) or 0, warnings,
            documents_read(info) or 0)
