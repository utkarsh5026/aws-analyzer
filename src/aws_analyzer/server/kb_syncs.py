"""
A Bedrock knowledge base's Syncs tab as data (GET /api/bedrock_kb/kbs/<kb>/syncs): the verdict on its history
(bedrock_kb/analysis/syncs.py), its last SYNCS_MOST syncs newest first with what each did and why it failed, the last
SYNC_DAYS added up and drawn on a lane per data source, the patterns in them worth fixing (sync_findings), and the
command that syncs each data source that needs it, to copy. Its settings and files are the ones KbPages keeps, so what
waits for a sync agrees with the Files tab. Nothing here starts a sync.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from .._kit.fmt import _utcnow
from ..bedrock_kb.analysis.files import sync_needed
from ..bedrock_kb.analysis.findings import sync_findings
from ..bedrock_kb.analysis.overview import OverviewVerdict, tally_files
from ..bedrock_kb.analysis.syncs import SyncTotals, sync_outcome, sync_totals, syncs_since, syncs_verdict
from ..bedrock_kb.helpers import sync_command
from ..bedrock_kb.models import IngestionJob
from .kb_overview import SYNC_DAYS, PageSource, PageSync, _sources
from .kb_pages import KbPages, SyncStep, _kb_json
from .page_parts import PageFinding, page_findings

SYNCS_MOST = 50


@dataclass
class ListedSync(PageSync):
    """
    A sync as the list shows it: a PageSync, what it came to with its tone, and how many seconds it took.
    """

    id: str
    outcome: str
    tone: str
    seconds: float | None


@dataclass
class SyncsPage:
    """
    A knowledge base's syncs (see the module's docstring). `history` is every sync read, newest first, and `syncs`
    those of the last `sync_days`, oldest first, for the lanes.
    """

    kb: dict[str, str]
    verdict: OverviewVerdict
    totals: SyncTotals
    history: list[ListedSync]
    syncs: list[ListedSync]
    newest_sync: ListedSync | None
    sync_days: int
    most: int
    sources: list[PageSource]
    waiting: int
    findings: list[PageFinding]
    sync_steps: list[SyncStep]
    read_at: datetime


def _listed(job: IngestionJob, names: dict[str, str]) -> ListedSync:
    outcome, tone = sync_outcome(job)
    return ListedSync(
        data_source=names.get(job.data_source_id) or job.data_source_id, started=job.started, updated=job.updated,
        status=job.status, scanned=job.scanned, new=job.new, modified=job.modified, deleted=job.deleted,
        failed=job.failed, reasons=list(job.failure_reasons), id=job.id, outcome=outcome, tone=tone,
        seconds=job.duration.total_seconds() if job.duration else None)


def syncs_page(pages: KbPages, kb: str, *, refresh: bool = False) -> SyncsPage:
    """
    A knowledge base's syncs, what they add up to and what to do about them.
    """
    kb_id = pages._kb_id(kb)
    kept, _ = pages._files(kb_id, refresh=refresh)
    info, inventory, core = kept.info, kept.inventory, pages._core()
    now, names = _utcnow(), {ds.id: ds.name for ds in info.data_sources}
    jobs = core.ingestion_jobs(kb_id, n=SYNCS_MOST)
    since, waiting = syncs_since(now, SYNC_DAYS), tally_files(inventory).waiting
    history = [_listed(job, names) for job in jobs]
    needed = sync_needed(inventory) if jobs else [ds.id for ds in info.data_sources]
    return SyncsPage(
        kb=_kb_json(info, core.region), verdict=syncs_verdict(info, jobs, waiting, now),
        totals=sync_totals(jobs, since), history=history,
        syncs=[sync for sync in reversed(history) if sync.started and sync.started >= since],
        newest_sync=history[0] if history else None, sync_days=SYNC_DAYS, most=SYNCS_MOST,
        sources=_sources(info, inventory), waiting=waiting, findings=page_findings(sync_findings(jobs, names)),
        sync_steps=[SyncStep(ds_id, names.get(ds_id) or ds_id, sync_command(kb_id, ds_id, core.region))
                    for ds_id in needed],
        read_at=now,
    )
