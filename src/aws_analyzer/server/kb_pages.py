"""
What a Bedrock knowledge base's page shows, as the analyzer's own data rather than a drawn report, so the page can
filter, sort and open its files without asking again. What the notebook's knowledge base explorer does through
ipywidgets, the page does with what this module serves:

    files_page   describe() and file_inventory(): every file of its S3 and custom data sources next to Bedrock's
                 record of it, each file's state (failed, changed since the sync, not synced yet, ..., indexed) and
                 why, the counts per state, the findings about them, and the command that syncs what needs it
    file_page    one file: how it went from S3 into the vector store step by step (file_steps), its chunks in
                 document order (a Retrieve limited to the file), its metadata file checked, and what to fix
    probe_page   a question asked of one file and of the whole knowledge base (two Retrieves): the file's own
                 passages, and where its best one ranks among every file's

The routes are kb_routes.py's, which imports this module the first time a knowledge base's page is asked for, so the
server loads no analyzer before. `KbPages` keeps each knowledge base's settings and file list for INVENTORY_KEPT seconds, so opening its files one
after another reads only the file. Text from a knowledge base is untrusted: it goes out as JSON, which the page draws
as text. Nothing here writes to AWS: findings show the `aws bedrock-agent start-ingestion-job` command, never run it.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from botocore.exceptions import ClientError

from .._kit.errors import _error_name, _why
from .._kit.fmt import _utcnow
from .._kit.text import _clip
from ..bedrock_kb.analysis.files import (
    file_findings, file_state, file_steps, find_files, inventory_findings, probe_findings, sort_files, sync_needed,
)
from ..bedrock_kb.helpers import file_type, sync_command
from ..bedrock_kb.models import (
    FILE_STATES, DocumentChunks, FileInventory, FileProbe, KBFile, KnowledgeBaseInfo, MetadataFile,
)
from .page_parts import PageFinding, page_findings
from .runner import ReportRunner

SERVICE = "bedrock_kb"
INVENTORY_KEPT = 300
PASSAGE_CHARS = 20_000
PROBE_PASSAGES = 10
PROBE_ACROSS = 20
QUESTION_MOST = 1_000


class KbMissing(LookupError):
    """
    A knowledge base or file that isn't there, or a question that can't be asked of it; the message says which, in
    words for the page.
    """


@dataclass
class PageFile:
    """
    One file as the page lists it: where it is, its state ('failed', ..., 'indexed'), what the state is called and
    its tone, why it's in that state, Bedrock's status and reason, its size and when it changed in S3 and was
    indexed, whether it has a metadata file, whether searches find it, and its type (its extension).
    """

    uri: str
    name: str
    key: str
    folder: str
    data_source_id: str
    data_source: str
    state: str
    state_label: str
    tone: str
    note: str
    status: str
    reason: str
    size: int | None
    modified: datetime | None
    indexed: datetime | None
    storage_class: str
    has_metadata: bool
    searchable: bool
    type: str


@dataclass
class StateCount:
    """
    How many files are in one state, with what the state is called and its tone.
    """

    state: str
    label: str
    tone: str
    count: int


@dataclass
class SyncStep:
    """
    A data source that needs a sync: its name, and the AWS CLI command that syncs it (to copy: nothing here runs it).
    """

    data_source_id: str
    data_source: str
    command: str


@dataclass
class FilesPage:
    """
    A knowledge base's files, problems first: each as a PageFile, the counts per state (worst first), the findings
    about them, the data sources that need a sync with the command for each, the data sources looked at, what
    stopped at the limit (`truncated`: data source ID -> 'documents' or 'files') and what couldn't be read.
    """

    kb: dict[str, str]
    files: list[PageFile]
    counts: list[StateCount]
    findings: list[PageFinding]
    syncs: list[SyncStep]
    sources: dict[str, str]
    kinds: dict[str, str]
    last_sync: dict[str, datetime | None]
    truncated: dict[str, list[str]]
    errors: dict[str, dict[str, str]]
    limit: int | None
    read_at: datetime
    seconds: float
    from_memory: bool = False


@dataclass
class IndexStep:
    """
    One step of how a file was indexed: the step ('Cut into chunks'), what happened, a detail, and its tone.
    """

    step: str
    says: str
    detail: str
    tone: str


@dataclass
class PageChunk:
    """
    One of a file's chunks, in document order: its number, its text, its page, its estimated tokens and words, the
    characters it repeats from the chunk before, where it sits in the file's text (shares 0 to 1, when the text was
    read), and the metadata it carries.
    """

    number: int
    chunk_id: str
    text: str
    page: int | None
    tokens: int
    words: int
    overlap: int
    start: float | None
    end: float | None
    metadata: dict[str, Any]


@dataclass
class ChunkSummary:
    """
    What a file's chunks add up to: how many (`truncated` when Retrieve returned all it was asked for), their median
    size, the pages they come from, the tiny and repeated ones, the share of the file's text in a chunk (when it was
    read), passages of other files that came back anyway, why the file's text wasn't read, and how the chunks were
    asked for.
    """

    count: int
    truncated: bool
    median_tokens: int
    pages: list[int]
    tiny: int
    repeats: int
    coverage: float | None
    outside: int
    text_note: str
    query: str
    asked: int
    seconds: float


@dataclass
class PageMetadata:
    """
    A file's <file>.metadata.json: whether it has one, its attributes and their types, the ones embedded with the
    text, what's wrong with it, the error that stopped it being read, and the file as written.
    """

    uri: str
    found: bool
    attributes: dict[str, Any]
    types: dict[str, str]
    embedded: list[str]
    problems: list[str]
    error: str
    text: str
    size: int | None
    modified: datetime | None


@dataclass
class FilePage:
    """
    One file of a knowledge base: the file, how it was indexed step by step, its chunks in document order and what
    they add up to (None for a file with none to read: not searchable, or not in S3), its metadata file (None outside
    S3), its findings worst first, and notes on what couldn't be read.
    """

    kb: dict[str, str]
    file: PageFile
    steps: list[IndexStep]
    chunks: list[PageChunk] | None
    chunk_summary: ChunkSummary | None
    metadata: PageMetadata | None
    findings: list[PageFinding]
    notes: list[str] = field(default_factory=list)
    can_ask: bool = False


@dataclass
class PagePassage:
    """
    A passage a search found: its rank and score, the file it's from (and whether that's the file asked about), its
    page and text.
    """

    rank: int
    score: float | None
    uri: str
    name: str
    is_this_file: bool
    page: int | None
    text: str


@dataclass
class ProbePage:
    """
    A question asked of one file and of the whole knowledge base: the file's own best passages, the knowledge base's
    top `across`, where the file's best passage ranks among them (None: not in them), and what that means.
    """

    uri: str
    question: str
    inside: list[PagePassage]
    across: list[PagePassage]
    rank: int | None
    findings: list[PageFinding]
    seconds: float


def _kb_json(info: KnowledgeBaseInfo, region: str) -> dict[str, str]:
    return {"id": info.id, "name": info.name or info.id, "region": info.region or region, "status": info.status}


def _page_file(f: KBFile, sources: dict[str, str]) -> PageFile:
    label, tone = FILE_STATES.get(f.state, (f.state or "?", ""))
    return PageFile(
        uri=f.uri, name=f.name, key=f.key, folder=f.folder, data_source_id=f.data_source_id,
        data_source=sources.get(f.data_source_id, f.data_source_id), state=f.state, state_label=label, tone=tone,
        note=f.note, status=f.status, reason=f.reason, size=f.size, modified=f.modified, indexed=f.indexed,
        storage_class=f.storage_class, has_metadata=f.metadata_size is not None, searchable=f.searchable,
        type=file_type(f.uri),
    )


def _state_counts(inventory: FileInventory) -> list[StateCount]:
    counts = inventory.counts()
    return [StateCount(state, label, tone, counts[state]) for state, (label, tone) in FILE_STATES.items()
            if counts.get(state)]


def _can_ask(f: KBFile) -> bool:
    """
    Whether a question can be asked of a file: it's searchable, and in S3, where a filter can name it.
    """
    return f.searchable and f.uri.startswith("s3://")


def _passage(passage: Any, uri: str) -> PagePassage:
    return PagePassage(passage.rank, passage.score, passage.uri, passage.source, passage.uri == uri, passage.page,
                       _clip(passage.text, PASSAGE_CHARS))


def _text_share(position: int, length: int) -> float | None:
    return position / length if length else None


def _page_chunks(found: DocumentChunks) -> list[PageChunk]:
    stats, length = found.stats, found.text_length
    chunks = []
    for index, passage in enumerate(found.chunks):
        span = found.spans.get(passage.key)
        chunks.append(PageChunk(
            number=index + 1, chunk_id=passage.chunk_id, text=_clip(passage.text, PASSAGE_CHARS), page=passage.page,
            tokens=stats.tokens[index] if index < len(stats.tokens) else 0,
            words=stats.words[index] if index < len(stats.words) else 0,
            overlap=stats.overlaps[index] if index < len(stats.overlaps) else 0,
            start=_text_share(span[0], length) if span else None, end=_text_share(span[1], length) if span else None,
            metadata=dict(passage.metadata),
        ))
    return chunks


def _chunk_summary(found: DocumentChunks) -> ChunkSummary:
    stats = found.stats
    return ChunkSummary(
        count=stats.count, truncated=found.truncated, median_tokens=stats.median_tokens, pages=list(stats.pages),
        tiny=stats.tiny, repeats=stats.repeats, coverage=stats.coverage, outside=found.outside,
        text_note=found.text_note, query=found.query, asked=found.asked, seconds=found.seconds,
    )


def _page_metadata(meta: MetadataFile) -> PageMetadata:
    return PageMetadata(meta.uri, meta.found, dict(meta.attributes), dict(meta.types), list(meta.embedded),
                        list(meta.problems), meta.error, meta.text, meta.size, meta.modified)


@dataclass
class _Kept:
    """
    A knowledge base's settings and file list as read at `read_at` (monotonic seconds).
    """

    info: KnowledgeBaseInfo
    inventory: FileInventory
    read_at: float
    read_when: datetime


class KbPages:
    """
    The knowledge base pages' reads, on the service's analyzer (ReportRunner.core): each knowledge base's settings
    and files kept for INVENTORY_KEPT seconds, one read at a time per knowledge base.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: dict[str, _Kept] = {}
        self._lock = threading.Lock()
        self._reading: dict[str, threading.Lock] = {}

    def _core(self) -> Any:
        return self.runner.core(SERVICE)

    def _kb_id(self, kb: str) -> str:
        """
        The ID of the knowledge base a page names (its name, ID or ARN); one that isn't there is a KbMissing naming
        the ones that are.
        """
        try:
            return self._core().resolve(kb)
        except ValueError as exc:
            raise KbMissing(str(exc)) from exc

    def _read_lock(self, kb_id: str) -> threading.Lock:
        with self._lock:
            return self._reading.setdefault(kb_id, threading.Lock())

    def _files(self, kb_id: str, *, refresh: bool = False) -> tuple[_Kept, bool]:
        """
        A knowledge base's settings and files, from what's kept unless it's older than INVENTORY_KEPT or `refresh`;
        and whether it came from what was kept.
        """
        with self._read_lock(kb_id):
            kept = self._kept.get(kb_id)
            is_fresh = kept is not None and time.monotonic() - kept.read_at < INVENTORY_KEPT
            if kept is not None and is_fresh and not refresh:
                return kept, True
            core = self._core()
            info = core.describe(kb_id)
            inventory = core.file_inventory(kb_id, info=info)
            kept = _Kept(info, inventory, time.monotonic(), _utcnow())
            self._kept[kb_id] = kept
            return kept, False

    def files_page(self, kb: str, *, refresh: bool = False) -> FilesPage:
        """
        A knowledge base's files, problems first, with their counts, findings and the syncs they need.
        """
        kb_id = self._kb_id(kb)
        kept, from_memory = self._files(kb_id, refresh=refresh)
        inventory, region = kept.inventory, self._core().region
        syncs = [SyncStep(ds_id, inventory.sources.get(ds_id, ds_id), sync_command(kb_id, ds_id, region))
                 for ds_id in sync_needed(inventory)]
        return FilesPage(
            kb=_kb_json(kept.info, region),
            files=[_page_file(f, inventory.sources) for f in sort_files(inventory.files, "problems")],
            counts=_state_counts(inventory), findings=page_findings(inventory_findings(inventory)), syncs=syncs,
            sources=dict(inventory.sources), kinds=dict(inventory.kinds), last_sync=_last_syncs(inventory),
            truncated=dict(inventory.truncated), errors=dict(inventory.errors), limit=inventory.limit,
            read_at=kept.read_when, seconds=inventory.seconds, from_memory=from_memory,
        )

    def _file(self, kept: _Kept, uri: str) -> KBFile:
        found = [f for f in find_files(kept.inventory.files, uri) if f.uri == uri] or find_files(
            kept.inventory.files, uri)
        if len(found) != 1:
            raise KbMissing(f"{kept.info.name or kept.info.id} has no file {uri}: its file list may be older than "
                            "the file (↻ reads it again).")
        return found[0]

    def _recheck(self, kept: _Kept, f: KBFile, notes: list[str]) -> None:
        """
        A file the document list stopped before (unchecked), looked up on its own, its state set from what Bedrock
        says; a refusal is a note.
        """
        if f.state != "unchecked" or not f.data_source_id:
            return
        try:
            record = self._core().document_status(kept.info.id, f.uri, f.data_source_id)
        except ClientError as exc:
            why = _why(_error_name(exc), "bedrock:GetKnowledgeBaseDocuments")
            notes.append(f"Couldn't look up Bedrock's record of it ({why}), so whether it's indexed isn't known.")
            return
        inventory = kept.inventory
        last = inventory.last_sync.get(f.data_source_id)
        if record is not None:
            f.status, f.reason, f.indexed = record.status, record.reason, record.updated
        f.state, f.note = file_state(
            f, last.started if last else None,
            listed="files" not in inventory.truncated.get(f.data_source_id, []),
            sync_known="syncs" not in inventory.errors.get(f.data_source_id, {}))

    def _chunks(self, kb_id: str, f: KBFile, notes: list[str]) -> DocumentChunks | None:
        if not _can_ask(f):
            return None
        try:
            return self._core().document_chunks(kb_id, f.uri)
        except ClientError as exc:
            notes.append(f"Couldn't read its chunks ({_why(_error_name(exc), 'bedrock:Retrieve')}).")
            return None

    def file_page(self, kb: str, uri: str) -> FilePage:
        """
        One file: its state, how it was indexed, its chunks in order, its metadata file and what to fix.
        """
        kb_id = self._kb_id(kb)
        kept, _ = self._files(kb_id)
        f = self._file(kept, uri)
        notes: list[str] = []
        self._recheck(kept, f, notes)
        chunks = self._chunks(kb_id, f, notes)
        meta = self._core().metadata_file(f.uri) if f.uri.startswith("s3://") else None
        info = kept.info
        source = next((ds for ds in info.data_sources if ds.id == f.data_source_id), None)
        others = any(other.metadata_size is not None for other in kept.inventory.files
                     if other.data_source_id == f.data_source_id and other.uri != f.uri)
        found = file_findings(f, chunks, meta, source, kb_id=kb_id, region=self._core().region,
                              others_have_metadata=others)
        return FilePage(
            kb=_kb_json(info, self._core().region), file=_page_file(f, kept.inventory.sources),
            steps=[IndexStep(*step) for step in file_steps(f, source, info, chunks)],
            chunks=None if chunks is None else _page_chunks(chunks),
            chunk_summary=None if chunks is None else _chunk_summary(chunks),
            metadata=None if meta is None else _page_metadata(meta), findings=page_findings(found), notes=notes,
            can_ask=_can_ask(f),
        )

    def probe_page(self, kb: str, uri: str, question: str) -> ProbePage:
        """
        A question asked of one file and of the whole knowledge base, and where the file ranks.
        """
        question = " ".join(str(question or "").split())
        if not question:
            raise ValueError("Type a question the file should answer.")
        if len(question) > QUESTION_MOST:
            raise ValueError(f"A question can be at most {QUESTION_MOST:,} characters; this one is {len(question):,}.")
        kb_id = self._kb_id(kb)
        kept, _ = self._files(kb_id)
        f = self._file(kept, uri)
        if not _can_ask(f):
            label = FILE_STATES.get(f.state, (f.state,))[0].lower()
            raise KbMissing(f"{f.name} isn't searchable ({label}), so a question can't find it.")
        probe: FileProbe = self._core().probe_file(kb_id, f.uri, question, n=PROBE_PASSAGES, across=PROBE_ACROSS)
        return ProbePage(
            uri=f.uri, question=probe.question, inside=[_passage(p, f.uri) for p in probe.inside.passages],
            across=[_passage(p, f.uri) for p in probe.across.passages], rank=probe.rank,
            findings=page_findings(probe_findings(probe)), seconds=probe.inside.seconds + probe.across.seconds,
        )


def _last_syncs(inventory: FileInventory) -> dict[str, datetime | None]:
    """
    When each data source's last successful sync started.
    """
    return {ds_id: (job.started if job else None) for ds_id, job in inventory.last_sync.items()}
