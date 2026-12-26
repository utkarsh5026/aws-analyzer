"""
The query writer's toolkit: the DynamoDB tools, and the ones that turn what someone wants from a table into the reads
that get it. try_query runs a read the model wrote in DynamoDB's own expressions (checked against the table first, and
stopped early), suggest_index works out the index that would do better, attribute_values shows how an attribute's values
are written when the user lets it, and show_query puts the finished query in front of the user.

Not in TOOLKITS: query_writer.py's QueryWriter gives it to an agent of its own. The code the user copies is written here
from the read that was tried (native_snippets), never by the model, so it can't differ from what was measured. No item's
values reach the model: try_query hands it counts and attribute names, and attribute_values refuses until
`shares_values` is set.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.fmt import _plural
from ..budget import Budget
from ..results import _money, hide_secrets
from .dynamodb_tools import DYNAMODB_TOOL_READS, DynamoDBToolkit, _ddb_module

if TYPE_CHECKING:
    from ...dynamodb import IndexIdea, ItemPage, NativeRead, TableMetrics

TRY_EXAMINES = 1_000
TRY_FINDS = 200
VALUES_SAMPLE = 500
VALUES_SHOWN = 25
VALUE_CHARACTERS = 80
INDEX_SAMPLE = 200
MOST_STEPS = 6
_METRICS_READ = 4
MOST_NOTES = 8
QUERY_TOOL_READS: dict[str, tuple[str, ...]] = {
    **{name: DYNAMODB_TOOL_READS[name] for name in ("table_details", "table_shape")},
    "attribute_values": ("dynamodb:DescribeTable", "dynamodb:Scan"),
    "try_query": ("dynamodb:DescribeTable", "dynamodb:Query", "dynamodb:Scan", "dynamodb:GetItem"),
    "suggest_index": ("dynamodb:DescribeTable", "dynamodb:Scan", "cloudwatch:GetMetricData"),
    "show_query": (),
}


@dataclass
class TriedRead:
    """
    A read the model tried: its number, what it asked, how many items it found of those it examined, the read units that
    took, and whether that was all of it or only the start. `whole_units` is what reading all of a Scan takes, when it
    can be told.
    """

    number: int
    read: NativeRead
    found: int
    examined: int
    read_units: float
    is_partial: bool
    whole_units: float | None
    attributes: list[str]
    notes: list[str]


@dataclass
class QueryStep:
    """
    One read of a query, and what it's for.
    """

    tried: TriedRead
    why: str


@dataclass
class QueryProblem:
    """
    Something wrong with a query the user had: what it is, why DynamoDB behaves so, and what the new one does instead.
    """

    what: str
    why: str
    fix: str


@dataclass
class ShownQuery:
    """
    A finished query as the user sees it: what it gets, its reads in order, a Python program when the reads need
    joining or adding up, what was wrong with the query it replaces, what changed since the one before, what to know
    before using it, and the index that would make it cheaper.
    """

    title: str
    summary: str
    steps: list[QueryStep]
    program: str = ""
    problems: list[QueryProblem] = field(default_factory=list)
    changes: list[str] = field(default_factory=list)
    cautions: list[str] = field(default_factory=list)
    index: IndexIdea | None = None


def _texts(values: Any) -> list[str]:
    """
    A list of sentences the model gave, or one, as clean text.
    """
    given = [values] if isinstance(values, str) else list(values or [])
    return [str(each).strip() for each in given if str(each).strip()][:MOST_NOTES]


def _problems(values: Any) -> list[QueryProblem]:
    given = [each for each in (values or []) if isinstance(each, dict) and each.get("what")]
    return [QueryProblem(str(each["what"]).strip(), str(each.get("why") or "").strip(),
                         str(each.get("fix") or "").strip()) for each in given[:MOST_NOTES]]


class QueryWriterToolkit(DynamoDBToolkit):
    """
    The tools the query writer works with. `tried` keeps every read of the conversation by its number and `ideas` every
    index worked out by its name, so a later question can go on from them; `draft` is what show_query last showed, taken
    by take_draft(). `shares_values` lets attribute_values hand the model an attribute's values.
    """

    name = "query_writer"
    title = "DynamoDB query writer"
    reads = QUERY_TOOL_READS
    privacy = ("DynamoDB: never an item; try_query hands the model counts and attribute names, and an attribute's values "
               "only when you let it see them.")
    covers = ("writing DynamoDB reads: turning what someone wants from a table into the Query, Scan or GetItem calls that "
              "get it for the fewest read units, and finding what's wrong with a query that doesn't work.")

    def __init__(self, analyzer: Any = None):
        super().__init__(analyzer)
        self.shares_values = False
        self.tried: dict[int, TriedRead] = {}
        self.ideas: dict[str, IndexIdea] = {}
        self.draft: ShownQuery | None = None

    def start_over(self) -> None:
        """
        Forgets the reads, indexes and query of the conversation.
        """
        self.tried.clear()
        self.ideas.clear()
        self.draft = None

    def take_draft(self) -> ShownQuery | None:
        """
        The query shown since it was last taken, or None.
        """
        draft, self.draft = self.draft, None
        return draft

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        """
        The two DynamoDB tools that read a table's structure, then the ones that write a query.
        """
        return [self.table_details, self.table_shape, self.attribute_values, self.try_query, self.suggest_index,
                self.show_query]

    def view_commands(self) -> dict[str, Callable[..., Any]]:
        """
        None: its answer is a query, not a report to open.
        """
        return {}

    def instructions(self, budget: Budget) -> str:
        return """\
Writing DynamoDB queries
- Your job is to give the user the query, working and tried, on the page beside your answer (show_query). They may ask
  for something new, ask why a query is wrong, or ask you to change the last one ("cheaper", "only this month").
- Learn the table first, once per conversation: table_details for its keys and indexes, table_shape for what its items
  look like. Many tables hold several kinds of item, told apart by the shape of their keys (USER#, ORDER#): work out
  which kind the user means, and use the attribute names and types the items really have.
- Then choose the read that costs least. DynamoDB finds items by key and by nothing else: a Query needs one exact
  partition key of the table or an index, and can narrow the sort key by =, <, <=, >, >=, BETWEEN or begins_with. A
  filter runs after the read, so it never makes one cheaper. So prefer, in order: GetItem, a Query that needs no filter,
  a Query with a filter, several Queries joined in code, and only then a Scan. Say when a Scan is all the table can do.
- DynamoDB can't join, group, sum, sort by anything but the sort key, or say OR across partition keys: split such a
  question into reads (steps) and write a short Python program that puts them together.
- Try every read with try_query before you show it, and fix what it says is wrong. The table is real: a count of 0
  usually means a value is written another way. You never see items, only counts. Dates in the table have a shape: write
  bounds in that shape, worked out from the time the question was asked.
- Put attribute names through #placeholders and values through :placeholders. When the user didn't give a value (whose
  orders?), pick a plausible one, and say in cautions that they should put in their own.
- When no key fits and the user will ask often, call suggest_index and name the index in show_query. Don't suggest one
  for a question asked once, or for a small table.
- When the user pasted a query (boto3, AWS CLI, JavaScript, PartiQL) or an error, find every real problem in it by the
  rules above and the table's own keys, then show the query that works with `problems`: each one what's wrong, why
  DynamoDB behaves so (from first principles, for someone who knows SQL), and what the new one does instead. If theirs is
  right, say so plainly and don't invent problems. A write you're shown is yours to explain, never to run or to write.
- Finish with show_query, unless the user only asked for an explanation. Your message then is short: what the query does
  and the one thing to know, in two or three sentences. Never paste the query's code in the message: it's on the page.
  Asked why or how, explain from first principles, as long as it needs. Leave out the sentence on what you checked.
- A question about something else than this table's data: say in one line that you only write queries here."""

    def attribute_values(self, table: str, attribute: str) -> dict[str, Any]:
        """
        How one attribute's values are written, from a sample of items: its commonest values with how many items have
        each. For an attribute with a few values (a status, a type), so a condition is spelled as the table spells it.
        Only works when the user let you see values; otherwise it says so, and you say which value you assumed.
        attribute: its name, or a dotted path into a map ('address.city').
        """
        if not self.shares_values:
            return {"not_shared": "The user hasn't let you see values. Use the value they named, or a likely one, check "
                                  "with try_query that it matches something, and say what you assumed.",
                    "_summary": "not shared: you haven't let it see values"}
        counts = self.analyzer.value_counts(table, attribute, limit=VALUES_SAMPLE)
        self._count_scan(counts.stats.read_units)
        shown = list(counts.counts.items())[:VALUES_SHOWN]
        return {"table": table, "attribute": attribute, "items_sampled": counts.items,
                "values": [{"value": hide_secrets(value)[:VALUE_CHARACTERS], "items": stat.count}
                           for value, stat in shown],
                "distinct_values": len(counts.counts), "items_without_it": counts.missing.count,
                "_summary": f"{_plural(len(counts.counts), 'value')} in {_plural(counts.items, 'item')}"}

    def try_query(  # noqa: PLR0913
        self, table: str, operation: str, index: str = "", key_condition: str = "", filter: str = "",
        projection: str = "", names: dict[str, str] | None = None, values: dict[str, Any] | None = None,
        key: dict[str, Any] | None = None, descending: bool = False, limit: int = 0,
    ) -> dict[str, Any]:
        """
        Tries one read of a DynamoDB table and says how it went: how many items it found and examined, the read units
        that took, the attributes they have, and what to know. It stops early, so a big read is only started
        (complete: false). What DynamoDB would refuse comes back as `problems`, without being sent. The `read` number is
        what show_query takes.
        operation: 'query', 'scan' or 'get'. index: an index's name, '' for the table. key_condition: a query's
        KeyConditionExpression, '#status = :status AND #created >= :from'. filter: a FilterExpression. projection: a
        ProjectionExpression, '' for whole items. names: {'#status': 'status'}. values: {':status': 'failed'} as plain
        JSON values, a number as a number. key: a get's whole key, {'pk': 'USER#1', 'sk': 'PROFILE'}. descending: the
        sort key's highest first. limit: how many items the user wants, 0 for all.
        """
        ddb = _ddb_module()
        read = ddb.NativeRead(str(operation or "").strip().lower(), table, str(index or "").strip(),
                              str(key_condition or "").strip(), str(filter or "").strip(), str(projection or "").strip(),
                              dict(names or {}), dict(values or {}), dict(key or {}), bool(descending),
                              max(0, int(limit or 0)))
        core = self.analyzer
        problems = ddb.read_problems(core.table(table), read)
        if problems:
            return {"problems": problems, "sent": False, "_summary": f"not sent: {problems[0]}"}
        page = core.native(read, n=min(read.limit or TRY_FINDS, TRY_FINDS),
                           scan_limit=min(TRY_EXAMINES, self.budget.dynamodb_items))
        self._count_scan(page.stats.read_units)
        return self._tried(self._keep(read, page))

    def _keep(self, read: NativeRead, page: ItemPage) -> TriedRead:
        """
        What trying a read showed, numbered. A read that stopped at the items it was asked for is a whole one.
        """
        ddb = _ddb_module()
        info = self.analyzer.table(read.table)
        has_all_asked = bool(read.limit) and page.stats.matched >= read.limit
        page.stats.truncated = page.stats.truncated and not has_all_asked
        tried = TriedRead(
            len(self.tried) + 1, read, page.stats.matched, page.stats.scanned, page.stats.read_units,
            page.stats.truncated, ddb.scan_units(info) if read.operation == "scan" and not read.index else None,
            sorted({name for item in page.items for name in item}), ddb.read_notes(read, page.stats))
        self.tried[tried.number] = tried
        return tried

    def _tried(self, tried: TriedRead) -> dict[str, Any]:
        """
        A tried read as the model reads it.
        """
        prices = self.analyzer.prices
        out = {"read": tried.number, "found": tried.found, "examined": tried.examined,
               "read_units": round(tried.read_units, 1), "attributes_returned": tried.attributes, "notes": tried.notes}
        if tried.is_partial:
            out["cut_short"] = True
        if tried.whole_units is not None:
            out["whole_table_read_units"] = round(tried.whole_units)
            out["whole_table_cost"] = _money(_ddb_module().request_cost(tried.whole_units, 0.0, prices))
        out["_summary"] = (f"read {tried.number}: found {tried.found:,} of {tried.examined:,} examined, "
                           f"{tried.read_units:,.1f} read units" + (", only the start" if tried.is_partial else ""))
        return out

    def suggest_index(self, table: str, exact: list[str], sort_by: str = "") -> dict[str, Any]:
        """
        The global secondary index that would answer a question by key instead of a filter or a Scan, worked out from a
        sample of the table's items: its keys, how many items it would hold, what it costs a month, and the caveats; or
        why no index can. exact: the attributes the user knows exact values for (['status']). sort_by: the attribute
        they want a range of, or the items ordered by ('created'), '' for none. Name the index in show_query to offer
        it; the command that creates it is shown to the user, for them to run.
        """
        ddb = _ddb_module()
        core = self.analyzer
        page = core.sample(table, INDEX_SAMPLE)
        self._count_scan(page.stats.read_units)
        need = ddb.Need(tuple(ddb.Known(name, "=", "") for name in _texts(exact)), str(sort_by or "").strip())
        info = ddb.with_sampled_size(core.table(table), page.items)
        idea, why = ddb.design_index(info, need, page.items, core.prices, self._last_day(table))
        if idea is None:
            return {"no_index": why or "The table or one of its indexes already has these keys: query that.",
                    "_summary": "no new index would help"}
        self.ideas[idea.name] = idea
        keys = " and ".join(name for name in (idea.partition_key, idea.sort_key) if name)
        return {"index": idea.name, "partition_key": idea.partition_key, "sort_key": idea.sort_key, "items": idea.items,
                "storage_per_month": _money(idea.storage_monthly), "cost_to_build": _money(idea.build_cost),
                "notes": idea.notes, "_summary": f"{idea.name}, by {keys}"}

    def _last_day(self, table: str) -> TableMetrics | None:
        """
        A day of the table's traffic, which an index's writes are priced from; None when CloudWatch can't be read.
        """
        try:
            metrics = self.analyzer.table_metrics(table)
        except (ClientError, BotoCoreError):
            return None
        self._count_cloudwatch(_METRICS_READ)
        return metrics

    def show_query(  # noqa: PLR0913
        self, title: str, summary: str, steps: list[dict[str, Any]], program: str = "",
        problems: list[dict[str, str]] | None = None, changes: list[str] | None = None,
        cautions: list[str] | None = None, index: str = "",
    ) -> dict[str, Any]:
        """
        Shows the user the finished query beside your answer, with its code in Python, the AWS CLI and JavaScript (made
        from the reads you tried, so don't write that code). Call it once per answer; again replaces it.
        title: what it gets, short ('Failed orders this month, newest first'). summary: one or two sentences on how it
        gets that and why this way. steps: the reads in order, each {'read': 3, 'why': 'finds the failed orders'}, by
        the number try_query gave. program: a whole Python (boto3) program that joins, counts or sums the reads, only
        when one read isn't enough; it may only read. problems: what was wrong with the user's own query, each
        {'what': ..., 'why': ..., 'fix': ...}. changes: what's different from the query you showed before, a line each.
        cautions: what to know before using it (a value to fill in, a cost that grows with the table). index: the name
        suggest_index gave, to offer it.
        """
        wrong = self._cant_show(steps, program, index)
        if wrong:
            return {"problems": wrong, "shown": False, "_summary": f"not shown: {wrong[0]}"}
        made = [QueryStep(self.tried[int(step["read"])], str(step.get("why") or "").strip()) for step in steps]
        self.draft = ShownQuery(str(title).strip(), str(summary).strip(), made, str(program or "").strip(),
                                _problems(problems), _texts(changes), _texts(cautions), self.ideas.get(index))
        return {"shown": self.draft.title, "note": "It's on the page beside your answer: don't repeat its code.",
                "_summary": self.draft.title}

    def _cant_show(self, steps: Any, program: str, index: str) -> list[str]:
        """
        Why a query can't be shown yet, [] when it can.
        """
        known = ", ".join(map(str, self.tried)) or "none yet"
        numbers = [step.get("read") if isinstance(step, dict) else None for step in steps or []]
        if not 0 < len(numbers) <= MOST_STEPS:
            return [f"It needs 1 to {MOST_STEPS} steps, each a read you tried."]
        untried = [number for number in numbers if not str(number).isdigit() or int(number) not in self.tried]
        if untried:
            return [f"There's no tried read {untried[0]!r} (tried: {known}): try it with try_query first."]
        if index and index not in self.ideas:
            return [f"suggest_index hasn't worked out an index {index!r}: call it first, or leave index out."]
        return _ddb_module().program_problems(program) if program else []
