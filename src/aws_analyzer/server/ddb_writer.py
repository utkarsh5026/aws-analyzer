"""
The Query writer on a DynamoDB table's page: someone says what they want from the table, and an agent reads its
structure, tries reads and shows the query that gets it, with its code; or they paste a query that doesn't work and it
says why, with one that does. Each request goes on from the one before.

- GET /api/dynamodb/writer/<table>: the model it writes with (the Agent page's, or why there's none), the requests so
  far with their queries, and the one being worked on.
- POST /api/dynamodb/writer/<table>: a request ({words, code, error, shares_values}) as a job, whose events are 'step'
  (as the Agent page's: agent_chat.step_json), then 'turn', 'note' and 'done'.
- POST /api/dynamodb/writer/<table>/new: a new conversation.
- GET /api/dynamodb/writer/<table>/rows?read=<n>[&start=]: what one of its reads finds, a page of items (ddb_items.py's
  ItemsPage). Read by the server for the page: the model never sees them.

The agent is query_writer.py's QueryWriter, one per table, on the Agent page's model and with a conversation of its own.
It only reads, behind the agent's guard.
"""

from __future__ import annotations

import logging
import threading
import traceback
from dataclasses import dataclass, field
from typing import Any

from .._kit.errors import _Hint
from ..agent.query_writer import QueryWriter, WriteRequest, Written
from ..agent.toolkits.query_tools import ShownQuery, QueryProblem, QueryStep
from ..agent.view import answer_tree
from ..dynamodb import (
    DynamoDBAnalyzer, IndexIdea, ItemPage, NativeRead, Snippet, in_plain_words, items_table, native_snippets,
    request_cost,
)
from .agent_chat import AgentBusy, AgentChats, CantAsk, _model_json, call_json, step_json
from .ddb_items import ITEMS_PER_PAGE, SCAN_LIMIT, ItemsPage, item_row, key_text, read_key
from .jobs import DONE, FAILED, STOPPED, Job
from .page_parts import page_json
from .runner import ReportRunner

log = logging.getLogger("aws_analyzer.server")
SERVICE = "dynamodb"
COMMAND = "query_writer"
WORDS_MOST = 4_000
CODE_MOST = 12_000
TABLES_KEPT = 20
LABEL_CHARACTERS = 80


@dataclass
class StepView:
    """
    One read of a query as the page draws it: what it's for, what it asks in plain words (`by` its key, `filter` after
    the read), what trying it took, `whole_units` for a Scan's every item, and its code.
    """

    read: int
    why: str
    operation: str
    table: str
    index: str
    by: str
    filter: str
    attributes: str
    limit: int
    descending: bool
    found: int
    examined: int
    read_units: float
    is_partial: bool
    whole_units: float | None
    cost: float | None
    notes: list[str]
    snippets: list[Snippet]


@dataclass
class DraftView:
    """
    A finished query as the page draws it.
    """

    title: str
    summary: str
    steps: list[StepView]
    program: str
    problems: list[QueryProblem]
    changes: list[str]
    cautions: list[str]
    index: IndexIdea | None


@dataclass
class WrittenView:
    """
    A request and what came of it: the words, code and error as they were given, the answer's markdown as nodes, the
    tool calls behind it, the query it showed (None when it only explained), what the model cost and how long it took.
    """

    number: int
    words: str
    code: str
    error: str
    answer: list[dict[str, Any]]
    calls: list[dict[str, Any]]
    draft: DraftView | None
    seconds: float
    cost: float | None
    problem: str
    stopped: str


@dataclass
class Conversation:
    """
    What's been asked and written about a table so far, and the job of the request being worked on.
    """

    turns: list[WrittenView]
    busy: dict[str, Any] | None = None


@dataclass
class WriterSetup(Conversation):
    """
    What the tab opens with: the conversation, and the model it writes with.
    """

    model: dict[str, Any] = field(default_factory=dict)


@dataclass
class Started:
    """
    A request's job.
    """

    job: dict[str, Any]


def _key_words(read: NativeRead) -> str:
    """
    What a read asks for by key, in plain words: 'status = "failed" AND created >= "2026-06-01"'.
    """
    if read.key:
        placeholders = {f":{name}": value for name, value in read.key.items()}
        asked = NativeRead(read.operation, read.table, values=placeholders)
        return " AND ".join(in_plain_words(f"{name} = :{name}", asked) for name in read.key)
    return in_plain_words(read.key_condition, read)


def _step_view(core: DynamoDBAnalyzer, step: QueryStep) -> StepView:
    tried, read = step.tried, step.tried.read
    units = tried.whole_units if tried.whole_units is not None else tried.read_units
    cost = request_cost(units, 0.0, core.prices) if core.table(read.table).on_demand else None
    return StepView(tried.number, step.why, read.operation, read.table, read.index, _key_words(read),
                    in_plain_words(read.filter, read), in_plain_words(read.projection, read), read.limit,
                    read.descending, tried.found, tried.examined, tried.read_units, tried.is_partial, tried.whole_units,
                    cost, tried.notes, native_snippets(read, core.region or ""))


def draft_view(core: DynamoDBAnalyzer, draft: ShownQuery | None) -> DraftView | None:
    """
    A query as the page draws it, its code written for the page's region.
    """
    if draft is None:
        return None
    return DraftView(draft.title, draft.summary, [_step_view(core, step) for step in draft.steps], draft.program,
                     draft.problems, draft.changes, draft.cautions, draft.index)


def written_view(core: DynamoDBAnalyzer, written: Written, number: int) -> WrittenView:
    """
    A request and its answer as the page draws them.
    """
    asked, answer = written.request, written.answer
    return WrittenView(number, asked.words, asked.code, asked.error, answer_tree(answer.text) if answer.text else [],
                       [call_json(call) for call in answer.calls], draft_view(core, written.draft),
                       round(answer.seconds, 1), answer.cost, answer.error or "", answer.stopped or "")


def rows_page(core: DynamoDBAnalyzer, read: NativeRead, start: str = "") -> ItemsPage:
    """
    A page of what a read finds, as the Items tab lists them. A row opens when it holds the whole key.
    """
    info = core.table(read.table)
    most = min(read.limit, ITEMS_PER_PAGE) if read.limit else ITEMS_PER_PAGE
    page: ItemPage = core.native(read, n=most, start_key=read_key(start) if start else None, scan_limit=SCAN_LIMIT)
    rows = [item_row(item, info.keys) for item in page.items]
    for row, item in zip(rows, page.items):
        row.key = row.key if all(name in item for name in info.keys) else ""
    columns, _ = items_table(page.items, page.keys, flatten=False)
    units = page.stats.read_units
    has_all_asked = bool(read.limit) and read.limit <= ITEMS_PER_PAGE and len(rows) >= read.limit
    return ItemsPage(page.operation, page.keys, columns, rows, page.stats.scanned, units,
                     request_cost(units, 0.0, core.prices) if info.on_demand else None,
                     key_text(page.last_key) if page.last_key and not has_all_asked else "", "")


class TableWriter:
    """
    One table's query writer: its agent, what's been written so far and the job working now, one request at a time.
    """

    def __init__(self, runner: ReportRunner, writer: QueryWriter):
        self.runner = runner
        self.writer = writer
        self.written: list[Written] = []
        self.running: Job | None = None
        self._asking = threading.Lock()

    @property
    def core(self) -> DynamoDBAnalyzer:
        return self.runner.core(SERVICE)

    @property
    def is_busy(self) -> bool:
        return self._asking.locked()

    def conversation(self) -> Conversation:
        """
        What's been asked and written so far, and the request being worked on.
        """
        running = self.running if self.running is not None and self.running.is_running else None
        return Conversation([written_view(self.core, each, number) for number, each in enumerate(self.written, 1)],
                            running.summary() if running else None)

    def ask(self, request: WriteRequest) -> Job:
        """
        Starts a request as a job. AgentBusy while another is being worked on.
        """
        if not self._asking.acquire(blocking=False):
            raise AgentBusy("It's still working on the last request: wait for it, or press Stop.")
        words = request.words.strip() or "What's wrong with this query?"
        job = Job(SERVICE, COMMAND, f"write a query: {words[:LABEL_CHARACTERS]}",
                  {"table": self.writer.table, "question": words})
        self.running = job
        try:
            self.runner.jobs.start(job, lambda started: self._write(started, request))
        except BaseException:
            self._asking.release()
            raise
        return job

    def _write(self, job: Job, request: WriteRequest) -> None:
        """
        A request's work on the job's thread: each step as it happens, then the turn, or a note when it couldn't be asked.
        """
        state = FAILED
        try:
            written = self.writer.ask(request, stop=job.stop, on_step=lambda step: job.add("step", step_json(step)))
            self.written.append(written)
            job.add("turn", {"turn": page_json(written_view(self.core, written, len(self.written)))})
            state = STOPPED if job.stop.is_set() else (FAILED if written.answer.error else DONE)
        except _Hint as hint:
            job.add("note", {"text": str(hint), "level": "warn"})
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            log.error("the query writer failed:\n%s", traceback.format_exc())
            job.add("note", {"text": f"It stopped with {type(exc).__name__}: {exc}. The details are in the terminal "
                                     "running aws-analyzer serve.", "level": "warn"})
        finally:
            self._asking.release()
            job.finish(state)

    def start_over(self) -> Conversation:
        """
        A new conversation. AgentBusy while a request is being worked on.
        """
        if self.is_busy:
            raise AgentBusy("It's still working on the last request: stop it first.")
        self.writer.start_over()
        self.written.clear()
        return self.conversation()


def checked_request(words: str, code: str, error: str, shares_values: bool) -> WriteRequest:
    """
    A request the writer can be asked. CantAsk says what's missing or too long.
    """
    if not (words.strip() or code.strip()):
        raise CantAsk("Paste the query that gave this error too." if error.strip() else "Say what you want first.")
    if len(words) > WORDS_MOST or len(code) > CODE_MOST or len(error) > WORDS_MOST:
        raise CantAsk(f"That's too long: at most {WORDS_MOST:,} characters of words and {CODE_MOST:,} of code.")
    return WriteRequest(words, code, error, shares_values)


class TableWriters:
    """
    The query writers the page has open, one per table, made when a table is first asked about. The oldest that isn't
    working goes once there are TABLES_KEPT.
    """

    def __init__(self, runner: ReportRunner, chats: AgentChats):
        self.runner = runner
        self.chats = chats
        self._writers: dict[str, TableWriter] = {}
        self._lock = threading.Lock()

    def setup(self, table: str) -> WriterSetup:
        """
        What the tab opens with: the model and the conversation so far.
        """
        writer = self._writers.get(table)
        conversation = writer.conversation() if writer else Conversation([])
        return WriterSetup(conversation.turns, conversation.busy, _model_json(self.chats.view.core))

    def _writer(self, table: str) -> TableWriter:
        core = self.runner.core(SERVICE)
        core.table(table)
        with self._lock:
            if table not in self._writers:
                self._forget_oldest()
                analyzer = DynamoDBAnalyzer(core.session, prices=core.prices)
                try:
                    writer = QueryWriter(self.chats.view.core, table, analyzer=analyzer)
                except (_Hint, ImportError) as exc:
                    raise CantAsk(str(exc)) from exc
                self._writers[table] = TableWriter(self.runner, writer)
            return self._writers[table]

    def _forget_oldest(self) -> None:
        idle = [name for name, writer in self._writers.items() if not writer.is_busy]
        if len(self._writers) >= TABLES_KEPT and idle:
            del self._writers[idle[0]]

    def ask(self, table: str, request: WriteRequest) -> Started:
        """
        Starts a request about a table: its job.
        """
        return Started(self._writer(table).ask(request).summary())

    def start_over(self, table: str) -> Conversation:
        """
        A new conversation about a table.
        """
        writer = self._writers.get(table)
        return writer.start_over() if writer else Conversation([])

    def rows(self, table: str, read: int, start: str = "") -> ItemsPage:
        """
        What one of the reads tried for a table finds. LookupError when there's no such read (the server restarted, or
        a new conversation began).
        """
        writer = self._writers.get(table)
        tried = writer.writer.toolkit.tried.get(read) if writer else None
        if tried is None:
            raise LookupError("That query was forgotten when the server restarted: ask for it again.")
        return rows_page(self.runner.core(SERVICE), tried.read, start)
