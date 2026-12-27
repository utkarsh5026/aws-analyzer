"""
The Logs tab's *Ask in words*: a request in plain English ("payment errors slower than 5 seconds in the last 20 days")
read as a search the tab can run, by the agent's model (agent/log_search.py).

- POST /api/lambda_functions/ask-logs: the words, the function, the fields the runs on the page have and how long they
  took, answered by an AskedSearch. It reads no logs: the page then makes the search, which it shows and the user can
  change.

What the model writes is checked before the page gets it: the words and the condition parse, the fields are ones the runs
have, the time is one the tab can show. A search that fails is sent back once with what was wrong. No log line goes to
the model, only the request, the fields' names and the runs' times.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from datetime import date, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .._kit.errors import _Hint
from ..agent.llm import explain_model_error
from ..agent.log_search import LogSearch, LogSearchTry, ask_for_log_search, log_search_prompt, parse_log_search
from ..lambda_functions import BUILTIN_FIELDS, QueryError, parse_query, search_box_query
from ..lambda_functions.analysis.runs import parse_sort
from ..lambda_functions.analysis.word_search import SearchError, word_search
from .agent_chat import AgentChats, CantAsk

log = logging.getLogger("aws_analyzer.server")
REQUEST_MOST = 1_000
FIELDS_TOLD = 60
FIELD_NAME_MOST = 120
TRIES = 2
_STRETCH_RE = re.compile(r"^[1-9]\d{0,4}[mhdw]$")
_FIELD_NAME_RE = re.compile(r"^[\w.$@:\[\]-]+$")


@dataclass(frozen=True)
class RunsSeen:
    """
    What the runs on the page look like, for reading a vague word such as "slow": how many, their median and longest run
    time, the timeout, and the time the page shows.
    """

    runs: int = 0
    median_ms: float | None = None
    slowest_ms: float | None = None
    timeout_s: int = 0
    window: str = ""


@dataclass(frozen=True)
class LogRequest:
    """
    What's asked: the words, the fields the function logs, what its runs on the page look like, and the browser's time
    zone ('Asia/Kolkata'), which the page shows times in.
    """

    words: str
    fields: list[str] = field(default_factory=list)
    seen: RunsSeen = RunsSeen()
    zone: str = ""


@dataclass(frozen=True)
class AskedSearch:
    """
    The search a request came to, as the tab's address holds it: words or a condition alone go in `search`, and a condition
    beside words in `where`.
    """

    asked: str
    search: str
    where: str
    since: str
    until: str
    sort: str
    group: str
    note: str
    is_question: bool


def _zone_of(name: str) -> tzinfo | None:
    """
    A time zone by its name, None for one that isn't known here.
    """
    try:
        return ZoneInfo(name) if name else None
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return None


def _is_day(text: str) -> bool:
    try:
        return date.fromisoformat(text).isoformat() == text
    except ValueError:
        return False


def _time_problem(found: LogSearch) -> str:
    """
    Why the tab can't show the time a search names, '' when it can.
    """
    if not found.since and not found.until:
        return ""
    if _STRETCH_RE.match(found.since):
        return "until goes only beside a since that is a day; hours go in where, with started." if found.until else ""
    if not _is_day(found.since):
        return f"since can't be {found.since!r}: write a stretch such as '20d', or a UTC day such as '2026-10-01'."
    if found.until and not _is_day(found.until):
        return f"until can't be {found.until!r}: write a UTC day such as '2026-10-20'."
    if found.until and found.until < found.since:
        return "until is before since."
    return ""


def _unknown_field(names: list[str], known: set[str]) -> str:
    """
    The first name that's no field of the runs, '' when all are; a short name stands for the field it ends ('size').
    """
    return next((name for name in names
                 if name not in known and not any(each.endswith(f".{name}") for each in known)), "")


def _words_problem(words: str) -> str:
    """
    Why the tab couldn't look for a search's words, '' when it can: they can't be read, or the search box would take them
    for a condition on a field (status=500, failed).
    """
    try:
        word_search(words)
    except SearchError as exc:
        return str(exc)
    query, problem = search_box_query(words)
    if query is None and not problem:
        return ""
    return (f"words {words!r} would be read as a condition on a field: quote text that holds = < > or ~, or look for it "
            'in where with text ~ "...".')


def search_problem(found: LogSearch, known: set[str]) -> str:
    """
    What's wrong with a search the model wrote, in words it can act on; '' when the tab can run it.
    """
    if not (found.words or found.where or found.since or found.sort or found.group):
        return "It has no words, no condition, no time, no order and no grouping."
    names = [name for name, _ in parse_sort(found.sort)] + ([found.group] if found.group else [])
    try:
        names += parse_query(found.where).fields if found.where else []
    except QueryError as exc:
        return str(exc)
    unknown = _unknown_field(names, known)
    if unknown:
        return f"The runs have no field {unknown!r}: use the fields listed, or look for the text in words."
    return _words_problem(found.words) or _time_problem(found)


def _told_fields(logged: list[str]) -> dict[str, str]:
    """
    The fields the model is told of: Lambda's own, then the function's, by name alone.
    """
    names = [name for name in logged if name not in BUILTIN_FIELDS and len(name) <= FIELD_NAME_MOST
             and _FIELD_NAME_RE.match(name)]
    return {**BUILTIN_FIELDS, **{name: "a field the function logs" for name in names[:FIELDS_TOLD]}}


def _seen_words(seen: RunsSeen) -> str:
    lines = []
    if seen.window:
        lines.append(f"The tab now shows {' '.join(seen.window.split())[:FIELD_NAME_MOST]}.")
    if seen.runs and seen.median_ms is not None and seen.slowest_ms is not None:
        lines.append(f"Its {seen.runs:,} runs took {seen.median_ms:,.0f} ms at the median and {seen.slowest_ms:,.0f} "
                     "ms at the longest.")
    if seen.timeout_s:
        lines.append(f"The function's timeout is {seen.timeout_s} s.")
    return " ".join(lines)


def _placed(asked: str, found: LogSearch) -> AskedSearch:
    """
    The search as the address holds it. A lone condition goes in the search box, where it can be changed.
    """
    is_both = bool(found.words and found.where)
    return AskedSearch(asked, found.words or found.where, found.where if is_both else "", found.since, found.until,
                       found.sort, found.group, found.note, found.is_question)


def checked_words(words: str) -> str:
    """
    A request's text, tidied; CantAsk for an empty or overlong one.
    """
    text = words.strip()
    if not text:
        raise CantAsk("Say what to look for first.")
    if len(text) > REQUEST_MOST:
        raise CantAsk(f"That's {len(text):,} characters long: say it in at most {REQUEST_MOST:,}.")
    return text


def ask_for_search(chats: AgentChats, request: LogRequest) -> AskedSearch:
    """
    A request as a search. CantAsk says why there's none: no model set up, a model that couldn't be asked, or a search
    that couldn't be used even the second time.
    """
    words = checked_words(request.words)
    core = chats.view.core
    if not core.provider and core.chat_model is None:
        raise CantAsk("No model is set up to read that. Pick one on the Agent page, then ask again; or type the search "
                      "yourself: KeyError AND refund, or duration > 5s and cold.")
    fields = _told_fields(request.fields)
    prompt = log_search_prompt(fields, context=_seen_words(request.seen))
    failed: LogSearchTry | None = None
    for _ in range(TRIES):
        try:
            reply = ask_for_log_search(core, words, prompt, failed, zone=_zone_of(request.zone))
        except (_Hint, ImportError) as exc:
            raise CantAsk(str(exc)) from exc
        except Exception as exc:  # noqa: BLE001 - each provider's client raises its own errors
            log.warning("the model couldn't be asked for a log search: %s", exc)
            raise CantAsk(explain_model_error(exc, core.provider)) from exc
        found = parse_log_search(reply)
        if found is None:
            failed = LogSearchTry(reply, "It isn't a JSON object.")
            continue
        problem = search_problem(found, set(fields))
        if not problem:
            return _placed(words, found)
        failed = LogSearchTry(reply, problem)
    raise CantAsk("The model couldn't write a search for that. Say it another way, or type the search yourself: "
                  "KeyError AND refund, or duration > 5s and cold.")
