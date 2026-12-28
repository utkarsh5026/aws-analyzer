"""
What the model reads of a search through many functions' code (pure): search_code('*')'s answer (summarize_fleet_search)
and find_symbol('*')'s (summarize_fleet_symbol), the functions something was found in, the most matches or the
definitions first, and which functions couldn't be read. names_many() tells such a search from one about a function.
"""

from __future__ import annotations

from collections import Counter
from typing import TYPE_CHECKING, Any

from ..._kit.fmt import _plural
from ..results import _with_permissions
from .lambda_search import AUTO_CONTEXT, _excerpts, summarize_symbol

if TYPE_CHECKING:
    from ...lambda_functions import FleetSearch, FleetSymbol, FoundCode, FoundSymbol, UnreadCode

FUNCTIONS_AN_ANSWER = 20
MATCHES_SHOWN = 5
USES_SHOWN = 5

_FILES_SHOWN = 20
_FUNCTIONS_IN_FILES_ANSWER = 60
_FEW_MATCHES = 12
_NAMES_SHOWN = 30
_REASONS_SAID = 3
_MANY = ("*", "?", "[", ",")
_PERMISSIONS = {"list": "lambda:ListFunctions"}
_NOT_PERMITTED = "AccessDeniedException"


def names_many(function: str) -> bool:
    """
    Whether a tool's function= means several: '*', a pattern ('orders-*'), names separated by commas, or nothing.
    """
    return not function.strip() or any(mark in function for mark in _MANY)


def _unread(unread: list[UnreadCode]) -> dict[str, Any]:
    """
    The functions that weren't read, by why, with how many there are of each.
    """
    reasons: dict[str, list[str]] = {}
    for each in unread:
        why = f"{each.why}; needs lambda:GetFunction" if each.why == _NOT_PERMITTED else each.why
        reasons.setdefault(why, []).append(each.name)
    return {why: {"functions": len(names), "names": names[:_NAMES_SHOWN]} for why, names in reasons.items()}


def _covered(sweep: FleetSearch | FleetSymbol, match: str) -> dict[str, Any]:
    """
    What a search covered: the functions asked for, in which regions, how many were read, and what wasn't.
    """
    out: dict[str, Any] = {"functions": match.strip() or "*", "regions": sweep.regions,
                           "functions_there": sweep.functions, "functions_searched": sweep.searched}
    if sweep.missing:
        out["no_such_function"] = {name: {"close_names": close} for name, close in sweep.missing.items()}
    if sweep.unread:
        out["not_searched"] = _unread(sweep.unread)
    if sweep.errors:
        out["errors"] = _with_permissions(sweep.errors, _PERMISSIONS)
    if not sweep.is_complete:
        out.update(cut_short=True, stopped_at=_not_covered(sweep))
    return out


def _not_covered(sweep: FleetSearch | FleetSymbol) -> str:
    """
    What a search missed, for the note under the answer: how many functions' code wasn't read and why, and the
    regions whose functions couldn't be listed.
    """
    reasons = Counter(each.why for each in sweep.unread)
    parts = [f"{_plural(count, 'function')} not read ({why.rstrip('.')})" for why, count in reasons.most_common(_REASONS_SAID)]
    if len(reasons) > _REASONS_SAID:
        parts.append(f"{_plural(len(reasons) - _REASONS_SAID, 'other reason')}, in not_searched")
    parts += [f"the functions in {section.partition(':')[0]} couldn't be listed" for section in sweep.errors]
    return "; ".join(parts)


def _named(found: FoundCode | FoundSymbol, function: Any, regions: list[str]) -> dict[str, Any]:
    """
    The function something was found in, its region when several were searched, and those that run the same code.
    """
    out: dict[str, Any] = {"function": function.name}
    if len(regions) > 1:
        out["region"] = function.region
    if found.same_code:
        out["same_code_in"] = found.same_code[:_NAMES_SHOWN]
        if len(found.same_code) > _NAMES_SHOWN:
            out["same_code_in_more"] = len(found.same_code) - _NAMES_SHOWN
    return out


def _functions_page(found: list[Any], start: int, size: int) -> tuple[list[Any], dict[str, Any]]:
    """
    One answer's functions, from number `start` on, and what says where the next answer goes on from.
    """
    first = max(1, int(start)) - 1
    left = len(found) - first - size
    return found[first:first + size], {"next_start": first + size + 1, "more_functions": left} if left > 0 else {}


def _with_more(out: dict[str, Any], more: dict[str, Any]) -> str:
    """
    What an answer left out, with the functions on its next page.
    """
    rest = f"{_plural(more['more_functions'], 'more function')} with matches not shown"
    return "; ".join(filter(None, (out.get("stopped_at"), rest)))


def _nothing(sweep: FleetSearch | FleetSymbol, tries: str) -> dict[str, Any]:
    out: dict[str, Any] = {"did_you_mean": sweep.did_you_mean} if sweep.did_you_mean else {}
    if not sweep.functions:
        out["hint"] = "No function has such a name: use one of close_names, or find_functions, which lists them."
    elif sweep.did_you_mean:
        out["hint"] = f"Nothing matched. Try one of did_you_mean, words that are in the code; or {tries}."
    else:
        out["hint"] = f"Nothing matched. Try {tries}."
    return out


def summarize_fleet_search(sweep: FleetSearch, *, match: str = "*", show: str = "lines", context: int = AUTO_CONTEXT,
                           start: int = 1) -> dict[str, Any]:
    """
    A text's matches through many functions' code: how many there are in how many functions, then each function with
    its first few matches by file (marked, secrets hidden) and the functions that run the same code, or with
    show='files' each file with its count alone. next_start is the function the next answer goes on from.
    """
    out = _covered(sweep, match)
    out.update(search=sweep.pattern, regex=sweep.regex, files=sweep.files or "their own source files",
               matches_found=sweep.total, functions_matched=sweep.functions_found)
    if sweep.match_case:
        out["match_case"] = True
    page, more = _functions_page(sweep.found, start, _FUNCTIONS_IN_FILES_ANSWER if show == "files" else FUNCTIONS_AN_ANSWER)
    with_context = sweep.total <= _FEW_MATCHES if context < 0 else context > 0
    out["matches"] = [_function_matches(found, sweep.regions, show=show, with_context=with_context) for found in page]
    if more:
        out.update(more, cut_short=True, stopped_at=_with_more(out, more))
    if not sweep.found:
        out.update(_nothing(sweep, "a shorter word" if sweep.files else
                            "files='*', which searches the libraries packed with them too; or a shorter word"))
    return out


def _function_matches(found: FoundCode, regions: list[str], *, show: str, with_context: bool) -> dict[str, Any]:
    search = found.search
    out = {**_named(found, search.function, regions), "matches": search.total}
    if show == "files":
        out["files"] = dict(list(search.by_file.items())[:_FILES_SHOWN])
        if search.files_matched > _FILES_SHOWN:
            out["more_files"] = search.files_matched - _FILES_SHOWN
        return out
    out["files"] = _excerpts(search.matches[:MATCHES_SHOWN], with_context=with_context)
    if search.total > MATCHES_SHOWN:
        out["more_matches"] = search.total - MATCHES_SHOWN
    return out


def summarize_fleet_symbol(sweep: FleetSymbol, *, match: str = "*", start: int = 1) -> dict[str, Any]:
    """
    A Python name through many functions' code: the functions that define it, then those that only use it, each with
    its definitions and first few uses, and the functions that run the same code.
    """
    out = _covered(sweep, match)
    out.update(name=sweep.name, functions_matched=sweep.functions_found)
    if sweep.other_runtimes:
        out["not_python"] = (f"{_plural(sweep.other_runtimes, 'function')} on other runtimes weren't looked in: "
                             "search_code reads every runtime")
    page, more = _functions_page(sweep.found, start, FUNCTIONS_AN_ANSWER)
    out["matches"] = [_function_symbol(found, sweep.regions) for found in page]
    if more:
        out.update(more, cut_short=True, stopped_at=_with_more(out, more))
    if not sweep.found:
        out.update(_nothing(sweep, "search_code, which finds every line that mentions it"))
    return out


def _function_symbol(found: FoundSymbol, regions: list[str]) -> dict[str, Any]:
    whole = summarize_symbol(found.report)
    out = {**_named(found, found.report.function, regions), "name": whole["name"],
           "definitions": whole["definitions"], "uses": whole["uses"][:USES_SHOWN], "total_uses": whole["total_uses"]}
    if whole["total_uses"] > len(out["uses"]):
        out["more_uses"] = whole["total_uses"] - len(out["uses"])
    return out


def fleet_summary(sweep: FleetSearch | FleetSymbol) -> str:
    """
    The report's one line on a search through many functions.
    """
    line = f"in {sweep.functions_found:,} of {_plural(sweep.functions, 'function')}"
    return line if sweep.is_complete else f"{line} ({sweep.searched:,} read)"
