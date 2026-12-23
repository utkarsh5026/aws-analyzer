"""
A Bedrock knowledge base's Search tab as data, its three ways to ask (GET /api/bedrock_kb/kbs/<kb>/...):

    search?question=            the passages a question finds, best first, their text split on the question's words, and
                                the files they come from
    compare?question=           the same question by meaning and by meaning with keywords, 5 and 10 passages each: every
                                passage any of them found, with its rank under each
    check?cases=[[q, file]]     test questions, and where the file that should answer each one came up

Each opens with a verdict (bedrock_kb/analysis/search_story.py), and only Bedrock's Retrieve runs: no model writes an
answer. Text from a knowledge base is untrusted: it goes out as JSON, which the page draws as text.
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from .._kit.text import _clip
from ..bedrock_kb import query_cost, question_terms, source_name
from ..bedrock_kb.analysis.deciding import _setting
from ..bedrock_kb.analysis.findings import eval_findings, passage_findings
from ..bedrock_kb.analysis.overview import OverviewVerdict
from ..bedrock_kb.analysis.search_story import (
    check_verdict, compare_verdict, file_names, search_verdict, search_words,
)
from ..bedrock_kb.blocks import _highlight_parts
from ..bedrock_kb.explorer.frame import _window_text
from .kb_pages import PASSAGE_CHARS, QUESTION_MOST, KbPages
from .page_parts import PageFinding, page_findings

CASES_MOST = 50
PASSAGES_MOST = 50


@dataclass
class How:
    """
    How to search: how many passages, SEMANTIC, HYBRID or '' for Bedrock's choice, one data source or '' for all, a
    metadata filter as text, and whether a reranking model orders the passages again.
    """

    n: int = 5
    search_type: str = ""
    source: str = ""
    where: str = ""
    rerank: bool = False

    def filters(self) -> dict[str, Any]:
        return {"where": self.where.strip() or None, "data_source": self.source or None}


@dataclass
class FoundPassage:
    """
    A passage a search found: its rank, its score and that score's share of the best one's, the file it's from, its
    page and metadata, and its text as parts, the question's words marked.
    """

    rank: int
    score: float | None
    share: float | None
    uri: str
    name: str
    page: int | None
    metadata: dict[str, Any]
    parts: list[dict[str, Any]]


@dataclass
class FoundFile:
    """
    A file passages came from: how many, and the rank of its best one.
    """

    uri: str
    name: str
    passages: int
    best: int


@dataclass
class SearchPage:
    """
    What a question found (see the module's docstring), how it was searched in words, and its estimated cost.
    """

    question: str
    verdict: OverviewVerdict
    passages: list[FoundPassage]
    files: list[FoundFile]
    asked: int
    searched: str
    reranked: str
    findings: list[PageFinding]
    seconds: float
    cost: float


@dataclass
class ComparedSetting:
    """
    One setting of a comparison: its search in words, how many passages it asked for, how many it found, from how many
    files, how many of them no other setting found, and why it couldn't run ('' when it did).
    """

    search: str
    search_type: str
    n: int
    found: int
    files: int
    only_here: int
    seconds: float
    error: str = ""


@dataclass
class ComparedPassage:
    """
    A passage some setting found, with its rank under each setting, in their order (None: not found).
    """

    uri: str
    name: str
    page: int | None
    parts: list[dict[str, Any]]
    ranks: list[int | None]


@dataclass
class ComparePage:
    """
    The same question under several settings (see the module's docstring), and the estimated cost of asking them all.
    """

    question: str
    verdict: OverviewVerdict
    settings: list[ComparedSetting]
    passages: list[ComparedPassage]
    cost: float


@dataclass
class CheckedCase:
    """
    A test question: the file that should answer it, where that came up (None: not in the top) and what came first.
    """

    question: str
    expected: str
    rank: int | None
    first: list[str] = field(default_factory=list)


@dataclass
class CheckPage:
    """
    Test questions checked (see the module's docstring): the share that found their file in the top `asked`, the mean
    reciprocal rank, each question with the missed ones first, and what to try.
    """

    verdict: OverviewVerdict
    cases: list[CheckedCase]
    asked: int
    searched: str
    hit_rate: float
    mrr: float
    findings: list[PageFinding]
    seconds: float
    cost: float


def _question(text: str) -> str:
    question = " ".join(str(text or "").split())
    if not question:
        raise ValueError("Type a question first.")
    if len(question) > QUESTION_MOST:
        raise ValueError(f"A question can be at most {QUESTION_MOST:,} characters; this one is {len(question):,}.")
    return question


def _passage_count(n: int) -> int:
    if not 1 <= n <= PASSAGES_MOST:
        raise ValueError(f"Ask for 1 to {PASSAGES_MOST} passages.")
    return n


def _cases(text: str) -> list[tuple[str, str]]:
    """
    The address's [[question, file], ...] as pairs; anything else is a ValueError in words.
    """
    try:
        rows = json.loads(text or "[]")
    except json.JSONDecodeError as exc:
        raise ValueError("The test questions couldn't be read.") from exc
    is_pairs = isinstance(rows, list) and all(isinstance(row, list) and len(row) == 2 for row in rows)
    if not is_pairs or not rows:
        raise ValueError("Write a question per line, then |, then the file that should answer it.")
    if len(rows) > CASES_MOST:
        raise ValueError(f"At most {CASES_MOST} test questions at once; these are {len(rows)}.")
    return [(_question(question), str(expected).strip()) for question, expected in rows]


def _page_words(pairs: list[tuple[str, str]]) -> list[PageFinding]:
    """
    Findings as the page draws them, the arguments they name said as what the form calls them.
    """
    return page_findings([(level, _window_text(message)) for level, message in pairs])


def _files(passages: list[Any]) -> list[FoundFile]:
    counts = Counter(p.uri for p in passages)
    best: dict[str, Any] = {}
    for passage in passages:
        best.setdefault(passage.uri, passage)
    return [FoundFile(uri, source_name(uri) or p.source, counts[uri], p.rank) for uri, p in best.items()]


def search_page(pages: KbPages, kb: str, question: str, how: How) -> SearchPage:
    """
    The passages a question finds, and the files they come from.
    """
    question, core = _question(question), pages._core()
    found = core.retrieve(pages._kb_id(kb), question, _passage_count(how.n), search_type=how.search_type or None,
                          rerank_model=how.rerank or None, **how.filters())
    top = max((p.score for p in found.passages if p.score is not None), default=None)
    terms = question_terms(question)
    pairs = passage_findings(found)
    passages = [
        FoundPassage(p.rank, p.score, p.score / top if top and p.score is not None else None, p.uri,
                     source_name(p.uri) or p.source, p.page, dict(p.metadata),
                     _highlight_parts(_clip(p.text, PASSAGE_CHARS), terms))
        for p in found.passages]
    return SearchPage(
        question=question, verdict=search_verdict(found, sum(1 for level, _ in pairs if level == "warn")),
        passages=passages, files=_files(found.passages), asked=found.n, searched=search_words(found.search_type),
        reranked=found.reranked or "", findings=_page_words(pairs), seconds=found.seconds,
        cost=query_cost(1, found.reranked or False, core.prices),
    )


def compare_page(pages: KbPages, kb: str, question: str, how: How) -> ComparePage:
    """
    The same question by meaning and by meaning with keywords, 5 and 10 passages each.
    """
    question, core = _question(question), pages._core()
    compared = core.compare(pages._kb_id(kb), question, **how.filters())
    settings = []
    for label, run in compared.runs.items():
        kind, n = _setting(label)
        settings.append(ComparedSetting(search_words(kind), kind, int(n), len(run.passages),
                                        len(file_names(run.passages)), len(compared.unique[label]), run.seconds))
    for label, error in compared.errors.items():
        kind, n = _setting(label)
        settings.append(ComparedSetting(search_words(kind), kind, int(n), 0, 0, 0, 0.0, error))
    terms = question_terms(question)
    passages = [
        ComparedPassage(p.uri, source_name(p.uri) or p.source, p.page,
                        _highlight_parts(_clip(p.text, PASSAGE_CHARS), terms), [ranks[label] for label in compared.runs])
        for p, ranks in compared.ranks()]
    return ComparePage(question=question, verdict=compare_verdict(compared), settings=settings, passages=passages,
                       cost=query_cost(len(compared.runs), False, core.prices))


def check_page(pages: KbPages, kb: str, cases: str, how: How) -> CheckPage:
    """
    Test questions checked against the file that should answer each one, the missed ones first.
    """
    pairs, core = _cases(cases), pages._core()
    report = core.evaluate(pages._kb_id(kb), pairs, n=_passage_count(how.n), search_type=how.search_type or None,
                           **how.filters())
    checked = [CheckedCase(case.question, str(case.expected), case.rank, list(case.top_sources))
               for case in report.cases]
    checked.sort(key=lambda case: (case.rank is not None, -(case.rank or 0)))
    return CheckPage(
        verdict=check_verdict(report), cases=checked, asked=report.k, searched=search_words(how.search_type),
        hit_rate=report.hit_rate, mrr=report.mrr, findings=_page_words(eval_findings(report)),
        seconds=report.seconds, cost=query_cost(len(pairs), False, core.prices),
    )
