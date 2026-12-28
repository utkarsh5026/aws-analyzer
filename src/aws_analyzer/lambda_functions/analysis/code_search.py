"""
Searching a deployment package's source the way coding tools do (search_package): the lines that hold a text, in any
case, or match a regular expression, which may run over several lines, each with the function it's in and the lines
around it. When nothing matches, the code's own words spelled like the ones searched for. It reads the .zip as code()
downloads it through SourceIndex, makes no AWS calls and runs nothing in the package.
"""

from __future__ import annotations

import re
import time
from typing import Callable, Iterable

from ..._kit.names import name_words, near_words

from ..models import CodeMatch, CodeSearch, Function
from .package import read_package
from .scopes import Scopes
from .source import SourceIndex, _chosen_files, _package_bytes, _read_texts, source_index

CONTEXT_LINES = 2
MOST_CONTEXT_LINES = 20

_PATTERN_CHARACTERS = 500
_REGEX_LINE_CHARACTERS = 1000
_KEPT_MATCHES = 5000
_NESTED_REPEAT_RE = re.compile(r"\([^()]*[*+}][^()]*\)[*+{]")

_CROSSES_LINES_RE = re.compile(r"\\[snrDW]|\[\^|\(\?[a-zA-Z]*s")
_SPAN_LINES = 20
_SPAN_SECONDS = 5.0

Span = tuple[int, int]


def _several_lines(text: str) -> str:
    """
    A text pasted over several lines as a regular expression that takes any indentation and line ends between them.
    """
    return r"\s*\n\s*".join(re.escape(line.strip()) for line in text.strip().splitlines())


def _compiled(pattern: str, *, regex: bool, match_case: bool) -> re.Pattern[str]:
    """
    What's searched for as a compiled pattern, in any case unless match_case. A regular expression that repeats a
    repeated group ('(a+)+') is refused: on a long line it can take longer than the kernel will wait.
    """
    if not pattern.strip():
        raise ValueError("Give a text to look for")
    if len(pattern) > _PATTERN_CHARACTERS:
        raise ValueError(f"The text to look for is {len(pattern):,} characters; keep it under {_PATTERN_CHARACTERS}")
    if regex and _NESTED_REPEAT_RE.search(pattern):
        raise ValueError(f"{pattern!r} repeats a group that repeats itself, which can run for hours on a long line: "
                         "write it without the nested repeat")
    source = pattern if regex else _several_lines(pattern) if "\n" in pattern.strip() else re.escape(pattern)
    try:
        return re.compile(source, re.MULTILINE | (re.NOFLAG if match_case else re.IGNORECASE))
    except re.error as exc:
        raise ValueError(f"{pattern!r} isn't a regular expression Python reads: {exc}") from None


def check_pattern(pattern: str, *, regex: bool = False, match_case: bool = False) -> None:
    """
    Raises the ValueError a search would for a text or regular expression it can't take, before any code is read.
    """
    _compiled(pattern, regex=regex, match_case=match_case)


def _spans_over_lines(compiled: re.Pattern[str], lines: list[str], taken: set[int], give_up: float) -> list[Span]:
    """
    The matches that run over more than one line, as (first, last) line numbers, leaving out those that hold a line
    in `taken`. Lines are read in overlapping windows of _SPAN_LINES, so a match is at most about half of one long
    and a greedy pattern can't run through a whole file; past `give_up` (a monotonic time) it stops.
    """
    found: dict[int, int] = {}
    step = _SPAN_LINES // 2
    for start in range(0, len(lines), step):
        if time.monotonic() > give_up:
            break
        window = "\n".join(lines[start:start + _SPAN_LINES])
        for match in compiled.finditer(window):
            text = match.group()
            first = start + window.count("\n", 0, match.start()) + 1 + _leading_line_ends(text)
            last = first + text.strip().count("\n")
            if last > first and first not in found and not taken.intersection(range(first, last + 1)):
                found[first] = last
    return sorted(found.items())


def _leading_line_ends(text: str) -> int:
    return text[: len(text) - len(text.lstrip())].count("\n")


def _finder(pattern: str, *, regex: bool, match_case: bool) -> Callable[[str], list[Span]]:
    """
    A function that gives a file's matches as (first, last) line numbers, in order. A line is matched on its first
    _REGEX_LINE_CHARACTERS when `pattern` is a regular expression, whole when it's a text.
    """
    compiled = _compiled(pattern, regex=regex, match_case=match_case)
    may_cross = bool(_CROSSES_LINES_RE.search(compiled.pattern)) if regex else "\n" in pattern.strip()
    give_up = time.monotonic() + _SPAN_SECONDS

    def spans(text: str) -> list[Span]:
        if not regex and not may_cross and not compiled.search(text):
            return []
        lines = [line[:_REGEX_LINE_CHARACTERS] for line in text.splitlines()] if regex else text.splitlines()
        alone = [number for number, line in enumerate(lines, 1) if compiled.search(line)]
        found = [(number, number) for number in alone]
        if may_cross:
            found += _spans_over_lines(compiled, lines, set(alone), max(give_up, time.monotonic()))
        return sorted(found)

    return spans


def _with_context(path: str, lines: list[str], spans: Iterable[Span], context: int, scopes: Scopes) -> list[CodeMatch]:
    """
    A file's matches, each with the function it's in and `context` lines on either side.
    """
    found = []
    for first, last in spans:
        around = range(max(1, first - context), min(len(lines), last + context) + 1)
        found.append(CodeMatch(path, first, lines[first - 1], [(number, lines[number - 1]) for number in around],
                               end_line=last, within=scopes.name_at(first)))
    return found


def search_package(fn: Function, data: bytes | SourceIndex | None, pattern: str, *,  # noqa: PLR0913
                   regex: bool = False, files: str | None = None, match_case: bool = False,
                   context: int = CONTEXT_LINES) -> CodeSearch:
    """
    The lines of a deployment package that contain `pattern`, or match it as a Python regular expression with
    regex=True, like grep -rn: each with `context` lines around it and the function it's in, in file order, the
    handler's file first. Upper and lower case are the same unless match_case=True. A regular expression may run over
    a few lines (r'except Exception:\\s+pass'), and so may a text pasted with line breaks. It searches the package's
    own source files, or with files= (a glob such as '*.py', a folder or a path, several separated by commas) every
    file that matches, the libraries packed with it too. Secrets files (.env, keys) are never read, and nothing is
    run. It keeps the first _KEPT_MATCHES matches and counts the rest; when there are none, did_you_mean holds the
    code's words spelled like the ones searched for. `data` is the package's bytes or their SourceIndex.
    """
    search, words = search_words(fn, data, pattern, regex=regex, files=files, match_case=match_case, context=context)
    if not search.total:
        search.did_you_mean = near_words(pattern, words)
    return search


def search_words(fn: Function, data: bytes | SourceIndex | None, pattern: str, *,  # noqa: PLR0913
                 regex: bool = False, files: str | None = None, match_case: bool = False,
                 context: int = CONTEXT_LINES, most: int = _KEPT_MATCHES) -> tuple[CodeSearch, list[str]]:
    """
    search_package() without its did_you_mean, and when nothing matched the words of the code it read, so a search
    through many functions' code can look for the closest ones once, over them all. It keeps the first `most` matches
    and counts the rest.
    """
    spans_in = _finder(pattern, regex=regex, match_case=match_case)
    pkg = read_package(fn, _package_bytes(data))
    search = CodeSearch(fn, pattern, regex=regex, files=files, match_case=match_case)
    if data is None or not pkg.files:
        search.note = pkg.note or "The package holds no files."
        return search, []
    index = source_index(data)
    texts, search.skipped = _read_texts(index, _chosen_files(pkg, files))
    search.files_searched = len(texts)
    context = max(0, min(int(context), MOST_CONTEXT_LINES))
    for path, text in texts.items():
        spans = spans_in(text)
        if not spans:
            continue
        search.by_file[path] = len(spans)
        kept = spans[: max(0, most - len(search.matches))]
        if kept:
            search.matches += _with_context(path, text.splitlines(), kept, context, Scopes(path, text, index))
    search.files_matched, search.total = len(search.by_file), sum(search.by_file.values())
    return search, [] if search.total else name_words(texts.values())
