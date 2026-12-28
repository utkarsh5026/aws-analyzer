"""
What the model reads of a search through a function's code (pure): search_code()'s answer (summarize_search), like grep
with the function each match is in, as lines or as the files alone, and find_symbol()'s (summarize_symbol). page_size
is how many matches fit one answer, by how much is shown around each.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..._kit.text import _clip
from ..results import _LINE_CHARACTERS, _numbered, hide_secrets

if TYPE_CHECKING:
    from ...lambda_functions import CodeSearch, SymbolReport

SEARCH_SHOWS = ("lines", "files")
AUTO_CONTEXT = -1

_USUAL_CONTEXT = 2
_MOST_MATCHES = 100
_FEWEST_MATCHES = 10
_LINES_AN_ANSWER = 300
_MATCHES_WITH_CONTEXT = 12
_LISTED_FILES = 60
_OUTSIDE = "(module)"


def lines_around(context: int) -> int:
    """
    How many lines to read around each match: the number asked for, or the usual ones for AUTO_CONTEXT.
    """
    return _USUAL_CONTEXT if context < 0 else context


def page_size(context: int) -> int:
    """
    How many matches one answer holds: fewer when each comes with many lines around it.
    """
    if context <= 0:
        return _MOST_MATCHES
    return max(_FEWEST_MATCHES, min(_MOST_MATCHES, _LINES_AN_ANSWER // (2 * context + 1)))


def _excerpts(matches: list[Any], *, with_context: bool) -> list[dict[str, Any]]:
    """
    Matches as the model reads them: one entry per file, in order, its matching lines marked (every line of a match
    that runs over several), the lines around them when `with_context` (overlapping ones shown once), and which
    function each match is in, as {function: [line, ...]}.
    """
    by_file: dict[str, list[Any]] = {}
    for match in matches:
        by_file.setdefault(match.file, []).append(match)
    return [_excerpt(path, found, with_context=with_context) for path, found in by_file.items()]


def _excerpt(path: str, matches: list[Any], *, with_context: bool) -> dict[str, Any]:
    texts: dict[int, str] = {}
    marked: set[int] = set()
    within: dict[str, list[int]] = {}
    for match in matches:
        spanned = range(match.line, max(match.line, match.end_line) + 1)
        marked.update(spanned)
        texts.update((number, text) for number, text in match.context if with_context or number in spanned)
        within.setdefault(match.within or _OUTSIDE, []).append(match.line)
    numbers = sorted(texts)
    lines = [""] * numbers[-1]
    for number, text in texts.items():
        lines[number - 1] = text
    return {"file": path, "matches": len(matches), "in": within, "lines": _numbered(lines, numbers, marked)}


def summarize_search(search: CodeSearch, *, show: str = "lines", context: int = AUTO_CONTEXT) -> dict[str, Any]:
    """
    search_code()'s answer: how many matches there are in how many of the files it read, then each file's matching
    lines (marked, secrets hidden) and the function each is in, or with show='files' each file with its count alone.
    With AUTO_CONTEXT, a few matches come with the lines around them and many without. next_start is where the next
    page begins, did_you_mean the code's own words closest to a search that found nothing.
    """
    fn = search.function
    out: dict[str, Any] = {"function": fn.name, "region": fn.region, "search": search.pattern, "regex": search.regex,
                           "files": search.files or "its own source files"}
    if search.match_case:
        out["match_case"] = True
    if search.note:
        out["note"] = search.note
        return out
    out.update(files_searched=search.files_searched, matches_found=search.total, files_matched=search.files_matched)
    if show == "files":
        out["matches"] = [{"file": path, "matches": count}
                          for path, count in list(search.by_file.items())[:_LISTED_FILES]]
        if search.files_matched > _LISTED_FILES:
            out.update(more_files=search.files_matched - _LISTED_FILES, cut_short=True)
    else:
        few = len(search.matches) <= _MATCHES_WITH_CONTEXT
        out["matches"] = _excerpts(search.matches, with_context=few if context < 0 else context > 0)
        if search.next_start:
            more = search.total - search.next_start + 1
            out.update(next_start=search.next_start, cut_short=True, more_matches=more,
                       stopped_at=f"{more:,} more {'match' if more == 1 else 'matches'} not shown")
    if search.skipped:
        out["not_read"] = search.skipped[:10]
    if not search.total:
        out.update(_nothing_found(search))
    return out


def _nothing_found(search: CodeSearch) -> dict[str, Any]:
    """
    What to try after a search that matched nothing: the closest words in the code, and where else to look.
    """
    out: dict[str, Any] = {}
    if search.did_you_mean:
        out["did_you_mean"] = search.did_you_mean
    tries = ["one of did_you_mean, words that are in the code"] if search.did_you_mean else []
    if search.match_case:
        tries.append("match_case=False")
    if not search.files:
        tries.append("files='*', which searches the libraries packed with it too")
    tries.append("a shorter word")
    out["hint"] = f"Nothing matched. Try {'; or '.join(tries)}."
    return out


def summarize_symbol(report: SymbolReport) -> dict[str, Any]:
    """
    find_symbol()'s answer, like a language server: where a Python name is defined (file, lines, signature,
    decorators and the first line of its docstring) and the lines that call, import or refer to it, each with the
    function it's in (secrets hidden).
    """
    fn = report.function
    out: dict[str, Any] = {"function": fn.name, "region": fn.region, "name": report.name}
    if report.note:
        out["note"] = report.note
        return out
    out["definitions"] = []
    for symbol in report.definitions:
        entry: dict[str, Any] = {"name": symbol.name, "kind": symbol.kind, "file": symbol.file, "line": symbol.line,
                                 "end_line": symbol.end_line, "signature": hide_secrets(symbol.signature)}
        if symbol.decorators:
            entry["decorators"] = symbol.decorators
        if symbol.doc:
            entry["doc"] = hide_secrets(_clip(symbol.doc, 200))
        out["definitions"].append(entry)
    out["uses"] = [{"file": use.file, "line": use.line, "kind": use.kind, "within": use.within,
                    "text": hide_secrets(_clip(use.text, _LINE_CHARACTERS))} for use in report.uses]
    out["total_uses"] = report.total_uses
    if report.total_uses > len(report.uses):
        out["more_uses"] = report.total_uses - len(report.uses)
    out["python_files_read"] = report.files_read
    if report.skipped:
        out["not_read"] = report.skipped[:10]
    if report.did_you_mean:
        out["did_you_mean"] = report.did_you_mean
    if not report.definitions:
        out["hint"] = ("No definition in its own Python files: it may come from a library or Python itself, or be "
                       "spelled differently. search_code finds every line that mentions it.")
    return out
