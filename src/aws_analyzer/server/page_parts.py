"""
What every thing's page shares when it's served as data rather than as a drawn report: a finding as the page draws it
(its headline and points as parts, and the calls it names), findings put worst first, and a page's dataclass as JSON.
Imports no analyzer, so any service's page module can use it.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Iterable

from .._kit.blockjson import _finding_json, _prose_parts
from .._kit.datasets import json_value


@dataclass
class PageFinding:
    """
    A finding as the page draws it: its level, its headline and points as parts, and the calls it names.
    """

    level: str
    message: str
    headline: list[dict[str, Any]]
    points: list[list[dict[str, Any]]]
    actions: list[dict[str, Any]]


def page_findings(pairs: list[tuple[str, str]]) -> list[PageFinding]:
    """
    Findings worst first, each as the page draws it.
    """
    ordered = sorted(pairs, key=lambda pair: pair[0] != "warn")
    return [PageFinding(**_finding_json(level, message)) for level, message in ordered]


@dataclass
class PageAnswer:
    """
    An answer Nim gives beside a verdict: the question, the sentence that answers it and the facts behind it as parts,
    and the tone of the news. A service's own answers have these four fields, in words.
    """

    question: str
    headline: list[dict[str, Any]]
    points: list[list[dict[str, Any]]]
    tone: str


def page_answers(answers: Iterable[Any]) -> list[PageAnswer]:
    """
    A service's answers as the page draws them; None is a question its facts can't answer, which isn't offered.
    """
    return [PageAnswer(a.question, _prose_parts(a.headline), [_prose_parts(point) for point in a.points], a.tone)
            for a in answers if a is not None]


@dataclass
class LetIn:
    """
    A receiver whose policy keeps senders out: who it keeps out, what it is, the command that lets them in, and what
    else keeps them out (a queue's key).
    """

    senders: str
    receiver: str
    receiver_kind: str
    command: str
    note: str


def let_in_of(blocked: Iterable[Any]) -> list[LetIn]:
    """
    messaging's Blocked senders, each as the page draws it.
    """
    return [LetIn(b.sender, b.receiver, b.receiver_kind, b.command, b.note) for b in blocked]


def page_json(page: Any) -> dict[str, Any]:
    """
    A page as the API answers it: its dataclass as JSON, times ISO UTC.
    """
    return json_value(asdict(page))
