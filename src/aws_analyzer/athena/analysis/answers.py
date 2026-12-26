"""
Answers to what someone asks next about a region's Athena, pure: why queries fail, whether the failed ones cost
anything, why some tables answer with no rows, and what would make the dearest query cheaper. A sentence that answers the
question, then the facts it rests on. A region with nothing wrong has none.
"""

from __future__ import annotations

from ..._kit.answers import QuickAnswer
from ..._kit.fmt import human_money, human_size
from ..models import Overview, Query, QueryShape
from .failures import did_not_finish
from .listing import TableStanding, answers_nothing, lacks_partitions
from .region import _spending, cheaper_steps, failure_causes, named

FAILING = "Why do queries fail?"
PAYING = "Do I pay for the failed ones?"
NO_ROWS = "Why do some tables return no rows?"
CHEAPER = "How do I spend less?"
_SHOWN = 3


def _as_sentence(words: str) -> str:
    return f"{words[:1].upper()}{words[1:]}"


def _past_queries(overview: Overview) -> list[Query]:
    return overview.history.queries if overview.history else []


def failing_answer(overview: Overview) -> QuickAnswer | None:
    """
    What the most common failure means and what to do, then how many the others are.
    """
    causes = failure_causes(_past_queries(overview))
    if not causes:
        return None
    top, total = causes[0], sum(cause.count for cause in causes)
    points = [f"That's {'all' if top.count == total else f'{top.count} of the'} {total} that failed."] if total > 1 else []
    points += [f"What to do: {top.fix}.", f"The newest said: {top.message.strip()}" if top.message else ""]
    others = [f"{cause.title.lower()} ({cause.count})" for cause in causes[1:]]
    if others:
        points.append(f"The others: {', '.join(others)}. The Failures tab has what to do about each.")
    headline = f"Mostly, {top.meaning}." if len(causes) > 1 else f"{_as_sentence(top.meaning)}."
    return QuickAnswer(FAILING, headline, [point for point in points if point], "bad")


def paying_answer(overview: Overview) -> QuickAnswer | None:
    """
    Whether queries that didn't finish were billed: failed ones aren't, ones a scan limit cancelled are.
    """
    stopped = [query for query in _past_queries(overview) if did_not_finish(query)]
    if not stopped:
        return None
    cancelled = [query for query in stopped if not query.failed]
    if not cancelled:
        return QuickAnswer(PAYING, "No: Athena doesn't bill a query that fails.",
                           ["It cost whoever waited for it their time, and S3 may bill a few cents for the requests it "
                            "made."], "ok")
    read = human_size(sum(query.scanned_bytes for query in cancelled))
    count = "one" if len(cancelled) == 1 else f"{len(cancelled)}"
    return QuickAnswer(PAYING, f"Only for the {count} stopped by a scan limit, for what was read until then.",
                       [f"That's {read}. Queries that fail for any other reason aren't billed."], "")


def _why_empty(standing: TableStanding) -> str:
    table = standing.table
    if lacks_partitions(table):
        return (f"{table.full_name} is split into partitions and the catalog knows none of them, so Athena reads none. "
                "Files in its folder don't show up by themselves.")
    if table.location and table.location.state == "no bucket":
        return f"{table.full_name} points at a bucket that isn't there: {table.location_uri}."
    return f"{table.full_name} points at a folder with no files: {table.location_uri}."


def no_rows_answer(standings: list[TableStanding]) -> QuickAnswer | None:
    """
    Why queries on some tables come back empty without an error, a table at a time.
    """
    broken = [each for each in standings if answers_nothing(each.table)]
    if not broken:
        return None
    points = [_why_empty(each) for each in broken[:_SHOWN]]
    points.append("Athena calls that a success: the catalog only says where data should be, and it read what it found "
                  "there. Each table's page has the fix.")
    names = named([each.table.full_name for each in broken])
    return QuickAnswer(NO_ROWS, f"There's nothing where the catalog says {names} should be.", points, "bad")


def cheaper_answer(overview: Overview, standings: list[TableStanding], shapes: list[QueryShape]) -> QuickAnswer | None:
    """
    What would make the query behind most of the bill read less, the first thing to try as the headline. None when no
    query stands out.
    """
    if not _spending(shapes):
        return None
    top = shapes[0]
    database = next((query.database for query in _past_queries(overview) if query.id == top.last_id), "")
    steps = cheaper_steps(top, database, standings)
    if not steps:
        return None
    ran = "one run" if top.runs == 1 else f"{top.runs} runs"
    first, _, rest = steps[0].partition(". ")
    points = [*filter(None, [rest]), *steps[1:], f"The query it's for is billed for what it reads: {human_size(top.scanned_bytes)} over {ran}, "
                          f"{human_money(top.cost)}."]
    return QuickAnswer(CHEAPER, f"{first.rstrip('.')}.", points, "warn")


def region_answers(overview: Overview, standings: list[TableStanding],
                   shapes: list[QueryShape]) -> dict[str, list[QuickAnswer | None]]:
    """
    What Nim can say on each of the page's tabs: 'overview', which has them all, 'costs', 'failures' and 'tables'.
    """
    failing, paying = failing_answer(overview), paying_answer(overview)
    empty, cheaper = no_rows_answer(standings), cheaper_answer(overview, standings, shapes)
    return {"overview": [failing, paying, empty, cheaper], "costs": [cheaper], "failures": [failing, paying],
            "tables": [empty]}
