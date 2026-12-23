"""
What a search, a comparison of search settings and a check of test questions say first, pure: the verdict that opens
each on the web page's Search tab (one sentence, the numbers behind it and its tone) and each setting in plain words.
Reads nothing from AWS.
"""

from __future__ import annotations

from ..._bedrock.helpers import source_name
from ..._bedrock.models import Passage
from ..._kit.fmt import _plural
from ..models import EvalReport, Retrieval, SearchComparison
from .deciding import _setting
from .overview import OverviewVerdict

SEARCH_WORDS = {"SEMANTIC": "By meaning", "HYBRID": "By meaning and keywords"}
DEFAULT_WORDS = "Bedrock's default search"
_FILES_NAMED = 3
_HALF = 0.5


def search_words(search_type: str | None) -> str:
    """
    'HYBRID' -> 'By meaning and keywords'; none named is Bedrock's default search.
    """
    return SEARCH_WORDS.get((search_type or "").upper(), DEFAULT_WORDS)


def file_names(passages: list[Passage]) -> list[str]:
    """
    The files passages come from, by name, in the order they first appear.
    """
    return list(dict.fromkeys(source_name(p.uri) or p.source for p in passages))


def _files_named(files: list[str]) -> str:
    more = len(files) - _FILES_NAMED
    return ", ".join(files[:_FILES_NAMED]) + (f" and {more} more" if more > 0 else "")


def search_verdict(found: Retrieval, warnings: int) -> OverviewVerdict:
    """
    A search's first sentence: which file answers best, or that nothing came back. `warnings` is how many of its
    findings are warnings.
    """
    passages = found.passages
    if not passages:
        return OverviewVerdict("Nothing came back for this question", f"{search_words(found.search_type)}.", "bad")
    best = passages[0]
    page = f", page {best.page}" if best.page is not None else ""
    files = file_names(passages)
    detail = f"{_plural(len(passages), 'passage')} from {_plural(len(files), 'file')}."
    return OverviewVerdict(f"{files[0]}{page} matches best", detail, "warn" if warnings else "ok")


def _largest_runs(compared: SearchComparison) -> dict[str, Retrieval]:
    """
    The run with the most passages asked for, by search type.
    """
    largest: dict[str, Retrieval] = {}
    for label, run in compared.runs.items():
        kind, _ = _setting(label)
        if kind not in largest or run.n > largest[kind].n:
            largest[kind] = run
    return largest


def _more_passages_words(compared: SearchComparison) -> str:
    """
    '10 passages instead of 5 add 4 files: a.md, b.pdf, c.md and 1 more.', '' when one size was asked for.
    """
    runs = [run for label, run in compared.runs.items() if _setting(label)[0] == _setting(next(iter(compared.runs)))[0]]
    fewest, most = min(runs, key=lambda run: run.n), max(runs, key=lambda run: run.n)
    if fewest.n == most.n:
        return ""
    had = set(file_names(fewest.passages))
    added = [name for name in file_names(most.passages) if name not in had]
    asked = f"{most.n} passages instead of {fewest.n}"
    if not added:
        return f"{asked} add no other file."
    return f"{asked} add {_plural(len(added), 'file')}: {_files_named(added)}."


def compare_verdict(compared: SearchComparison) -> OverviewVerdict:
    """
    A comparison's first sentence: whether keywords find what meaning alone misses, and what more passages add.
    """
    if not compared.runs:
        return OverviewVerdict("None of these searches could run", next(iter(compared.errors.values()), ""), "bad")
    more = _more_passages_words(compared)
    largest = _largest_runs(compared)
    meaning, keywords = largest.get("SEMANTIC"), largest.get("HYBRID")
    if meaning is None or keywords is None:
        ran = search_words(next(iter(largest)))
        return OverviewVerdict(f"Only one kind of search runs on this vector store: {ran.lower()}", more, "")
    if not meaning.passages and not keywords.passages:
        return OverviewVerdict("Neither search found anything for this question", "", "bad")
    known = {p.key for p in meaning.passages}
    new = [p for p in keywords.passages if p.key not in known]
    if new:
        headline = f"Adding keywords finds {_plural(len(new), 'passage')} that meaning alone misses"
        return OverviewVerdict(headline, f"From {_files_named(file_names(new))}. {more}".strip(), "")
    if [p.key for p in meaning.passages] != [p.key for p in keywords.passages]:
        return OverviewVerdict("Both searches find the same passages, in a different order", more, "")
    return OverviewVerdict("Both searches find the same passages, so either will do here", more, "ok")


def check_verdict(report: EvalReport) -> OverviewVerdict:
    """
    A check's first sentence: how many test questions found the file that should answer them.
    """
    total, missed = len(report.cases), len(report.missed)
    first = sum(1 for case in report.cases if case.rank == 1)
    detail = f"{first:,} of {total:,} {'has' if first == 1 else 'have'} it as the best match."
    if not missed:
        headline = "The question found its file" if total == 1 else f"All {total:,} questions found their file"
        return OverviewVerdict(headline, detail, "ok")
    tone = "bad" if missed / total >= _HALF else "warn"
    verb = "doesn't" if missed == 1 else "don't"
    headline = f"{missed:,} of {_plural(total, 'question')} {verb} find the right file in the top {report.k}"
    return OverviewVerdict(headline, detail, tone)
