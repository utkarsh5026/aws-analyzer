"""
The questions the agent offers to ask next, after each answer (follow_ups=True, the default), so a conversation keeps
going without the user having to think up the next question.

The model writes them in its reply: final_answer's `follow_ups` (reply_schema() adds the field to REPLY_SCHEMA, and
FOLLOW_UPS_PROMPT says how to write them), from the whole conversation, so they name the function, bucket or request
ID it was about. parse_follow_ups() reads what it sent forgivingly, and next_questions() keeps the ones worth showing:
none already asked in the conversation, no two the same, at most MOST_FOLLOW_UPS. A model that answered in a message
(one that can't be made to call a tool) writes none, and its answer's findings give them instead (from_findings).
"""

from __future__ import annotations

import re
from typing import Any, Iterable

from .._kit.text import _clip
from .answers import REPLY_SCHEMA, AgentAnswer, AgentFinding

MOST_FOLLOW_UPS = 3
_QUESTION_CHARACTERS = 160
_LIST_MARK = re.compile(r"^\s*(?:[-*•>]|\d+[.)])\s*")
_NOT_A_WORD = re.compile(r"[^a-z0-9]+")

FOLLOW_UPS_FIELD: dict[str, Any] = {
    "type": "array",
    "items": {"type": "string"},
    "maxItems": MOST_FOLLOW_UPS,
    "description": "Two or three questions the user is likely to ask you next, in their words, as 'How to answer' "
                   "says. Empty when the conversation has nowhere obvious to go.",
}

FOLLOW_UPS_PROMPT = """
- In `follow_ups`, write two or three questions the user is likely to want to ask you next, in their words, each
  under 15 words ("Which events were lost, and can they be replayed?"). The first is the next step you offered at
  the end of the answer, when you offered one; then one that digs deeper into what you found, and one that looks
  around it (what else it touches, or how to fix it). Name the function, bucket, request ID or time from the
  conversation, so each reads on its own. Each must be one your tools can answer, not one already asked in this
  conversation, and never one that asks you to change anything."""


def reply_schema(follow_ups: bool = True) -> dict[str, Any]:
    """
    The shape the model's reply takes (final_answer's arguments): REPLY_SCHEMA, with `follow_ups` (FOLLOW_UPS_FIELD)
    when the agent offers questions to ask next.
    """
    if not follow_ups:
        return REPLY_SCHEMA
    properties = {**REPLY_SCHEMA["properties"], "follow_ups": FOLLOW_UPS_FIELD}
    return {**REPLY_SCHEMA, "properties": properties, "required": [*REPLY_SCHEMA["required"], "follow_ups"]}


def _question_of(item: Any) -> str:
    """
    One of a reply's follow-ups as plain text on one line, without a list mark ("1. ", "- "); '' when it says nothing.
    A dict's 'question' (or 'text') is read, since a model sometimes sends objects.
    """
    if isinstance(item, dict):
        item = item.get("question") or item.get("text") or ""
    if not isinstance(item, str):
        return ""
    text = _LIST_MARK.sub("", " ".join(item.split())).strip().strip('"').strip()
    return _clip(text, _QUESTION_CHARACTERS)


def parse_follow_ups(reply: Any) -> list[str]:
    """
    The questions to ask next in the model's reply (final_answer's `follow_ups`), forgiving about how it sends them:
    a list of strings or of {'question': ...}, or one string with a question per line. Empty when it sent none.
    """
    if not isinstance(reply, dict):
        return []
    items = reply.get("follow_ups")
    if isinstance(items, str):
        items = items.splitlines()
    if not isinstance(items, (list, tuple)):
        return []
    questions = [_question_of(item) for item in items]
    return [question for question in questions if question]


def _same_words(text: str) -> str:
    """
    A question reduced to its words, lower case, so 'Which events were lost?' and 'which events were lost' match.
    """
    return _NOT_A_WORD.sub(" ", text.lower()).strip()


def kept_questions(questions: Iterable[str], asked: Iterable[str]) -> list[str]:
    """
    The questions worth offering, in order: none that was already asked (`asked`, the conversation's questions so
    far), no two with the same words, at most MOST_FOLLOW_UPS.
    """
    seen = {_same_words(question) for question in asked}
    kept: list[str] = []
    for question in questions:
        words = _same_words(question)
        if not words or words in seen:
            continue
        seen.add(words)
        kept.append(question)
    return kept[:MOST_FOLLOW_UPS]


def from_findings(findings: Iterable[AgentFinding]) -> list[str]:
    """
    Questions to ask next made from an answer's findings, for a model that wrote none: each finding whose call shows
    more becomes "Show me <what it shows>" ('Show me its errors, by cause').
    """
    return [f"Show me {finding.shows}" for finding in findings if finding.call and finding.shows]


def next_questions(answer: AgentAnswer, asked: Iterable[str]) -> list[str]:
    """
    The questions an answer offers to ask next: the model's own (answer.follow_ups), else ones made from its findings,
    kept by kept_questions(). None for an answer that went wrong, was stopped by the user or is waiting for the
    user's choice.
    """
    if answer.error is not None or answer.waiting or answer.stopped == "stopped" or not answer.text:
        return []
    questions = answer.follow_ups or from_findings(answer.findings)
    return kept_questions(questions, [*asked, answer.question])
