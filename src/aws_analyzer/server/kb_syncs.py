"""
A Bedrock knowledge base's Syncs tab as data (GET /api/bedrock_kb/kbs/<kb>/syncs): the verdict on its history
(bedrock_kb/analysis/syncs.py), the syncs of the days asked for (the last SYNC_DAYS unless
picked) newest first with what each did and why it failed, added up and drawn on a lane per data source, the patterns in them worth fixing (sync_findings), and
each data source with what its next sync has to do, for the page's Sync now button (kb_sync_start.py). Its settings and files are the ones KbPages keeps, so what
waits for a sync agrees with the Files tab. Nothing here starts a sync.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from .._kit.days import listed_window
from .._kit.fmt import _utcnow
from ..bedrock_kb.analysis.findings import sync_findings
from ..bedrock_kb.analysis.overview import OverviewVerdict, tally_files
from ..bedrock_kb.analysis.syncs import SyncTotals, sync_outcome, sync_totals, syncs_verdict, syncs_within
from ..bedrock_kb.models import IngestionJob
from .kb_overview import SYNC_DAYS, PageSource, PageSync, _sources
from .kb_pages import KbPages, SyncStep, _kb_json, sync_steps
from .list_windows import list_window
from .page_parts import PageFinding, page_findings

SYNCS_MOST = 50
SYNCS_READ = 1000
LONGEST_DAYS = 365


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
    A knowledge base's syncs (see the module's docstring). `history` is every sync of the window, newest first,
    the last `most` of them, and `syncs` the same oldest first, for the lanes. The window is the last `sync_days`, or
    those up to the day `until`; the verdict, the newest sync and the findings are about now, whatever the window.
    """

    kb: dict[str, str]
    verdict: OverviewVerdict
    totals: SyncTotals
    history: list[ListedSync]
    syncs: list[ListedSync]
    newest_sync: ListedSync | None
    sync_days: int
    until: date | None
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


def syncs_page(pages: KbPages, kb: str, *, days: int = SYNC_DAYS, until: date | None = None,
               refresh: bool = False) -> SyncsPage:
    """
    A knowledge base's syncs over the last `days`, or those up to the day `until`, what they add up to and what to do
    about them. Raises ValueError for too many days.
    """
    window = list_window(days, until, most=LONGEST_DAYS)
    kb_id = pages._kb_id(kb)
    kept, _ = pages._files(kb_id, refresh=refresh)
    info, inventory, core = kept.info, kept.inventory, pages._core()
    now, names = _utcnow(), {ds.id: ds.name for ds in info.data_sources}
    every_job = core.ingestion_jobs(kb_id, n=SYNCS_READ)
    jobs, waiting = every_job[:SYNCS_MOST], tally_files(inventory).waiting
    asked = syncs_within(every_job, *listed_window(window.days, window.until, now))
    core.add_sync_reasons(kb_id, asked[:SYNCS_MOST])
    history = [_listed(job, names) for job in asked[:SYNCS_MOST]]
    newest = {job.data_source_id: job for job in reversed(jobs)}
    return SyncsPage(
        kb=_kb_json(info, core.region), verdict=syncs_verdict(info, jobs, waiting, now),
        totals=sync_totals(asked), history=history,
        syncs=history[::-1],
        newest_sync=_listed(jobs[0], names) if jobs else None, sync_days=window.days, until=window.until, most=SYNCS_MOST,
        sources=_sources(info, inventory), waiting=waiting, findings=page_findings(sync_findings(jobs, names)),
        sync_steps=sync_steps(info, inventory, core.region, newest),
        read_at=now,
    )
