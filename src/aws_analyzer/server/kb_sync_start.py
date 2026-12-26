"""
Starting a sync from a knowledge base's page, and following it: POST /api/bedrock_kb/kbs/<kb>/sync starts one of a data
source (bedrock_kb/start.py's SyncStarter, the only thing here that isn't a read), and GET of the same path answers how
it stands, which the page asks every few seconds until it ends: how many files it has looked at, added, updated,
removed and failed on, out of how many were waiting when it started.

What was waiting is only known for a sync started here (it's counted from the file list as the button is clicked); one
started elsewhere is followed with its counts alone. Once a sync starts, and again once it ends, what KbPages keeps
about the knowledge base is dropped, so the next look at its files is a fresh one.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .._kit.preflight import JobAccess
from ..bedrock_kb.analysis.overview import OverviewVerdict
from ..bedrock_kb.analysis.syncs import files_handled, sync_plan, sync_story
from ..bedrock_kb.models import DataSourceInfo, IngestionJob, KnowledgeBaseInfo
from ..bedrock_kb.start import CantSync, SyncStarter
from .kb_pages import KbPages
from .kb_syncs import ListedSync, _listed


@dataclass
class SyncLook:
    """
    A sync as it stands: its counts, whether it's still going, what to say about it, and how many of the files that
    were waiting it has dealt with (`expected` is None when that isn't known).
    """

    sync: ListedSync
    data_source_id: str
    is_running: bool
    verdict: OverviewVerdict
    handled: int
    expected: int | None


class SyncDesk:
    """
    Starts syncs and follows them, remembering how many files each one it started had to deal with.
    """

    def __init__(self, pages: KbPages) -> None:
        self.pages = pages
        self._expected: dict[str, int] = {}

    def _look(self, job: IngestionJob, names: dict[str, str]) -> SyncLook:
        name, expected = names.get(job.data_source_id) or job.data_source_id, self._expected.get(job.id)
        return SyncLook(sync=_listed(job, names), data_source_id=job.data_source_id, is_running=job.running,
                        verdict=sync_story(job, name, expected), handled=files_handled(job), expected=expected)

    def _names(self, kb_id: str) -> dict[str, str]:
        kept, _ = self.pages._files(kb_id)
        return {ds.id: ds.name for ds in kept.info.data_sources}

    @staticmethod
    def _source(info: KnowledgeBaseInfo, data_source_id: str) -> DataSourceInfo:
        found = next((source for source in info.data_sources if source.id == data_source_id), None)
        if found is None:
            raise CantSync(f"{info.name or info.id} has no data source {data_source_id!r}.")
        return found

    def access(self, kb: str, data_source_id: str) -> JobAccess:
        """
        Whether a sync of a data source would be allowed all the way: to you, who start it, and to the knowledge
        base's role, which does it.
        """
        kept, _ = self.pages._files(self.pages._kb_id(kb))
        return self._core().sync_access(kept.info, self._source(kept.info, data_source_id))

    def start(self, kb: str, data_source_id: str) -> SyncLook:
        """
        Starts one sync of a knowledge base's data source, by its ID.
        """
        kb_id = self.pages._kb_id(kb)
        kept, _ = self.pages._files(kb_id)
        names = {ds.id: ds.name for ds in kept.info.data_sources}
        self._source(kept.info, data_source_id)
        plan = sync_plan(kept.inventory, data_source_id)
        job = SyncStarter(self._core()).start(kb_id, data_source_id)
        if plan is not None and not plan.is_partial:
            self._expected[job.id] = plan.expected
        self.pages.forget(kb_id)
        return self._look(job, names)

    def look(self, kb: str, data_source_id: str, job_id: str) -> SyncLook:
        """
        How a sync stands now.
        """
        kb_id = self.pages._kb_id(kb)
        names = self._names(kb_id)
        job = self._core().ingestion_job(kb_id, data_source_id, job_id)
        if not job.running:
            self.pages.forget(kb_id)
        return self._look(job, names)

    def _core(self) -> Any:
        return self.pages._core()
