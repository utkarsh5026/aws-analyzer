"""
The question's words: what counts as one, a snippet of a passage around them, and the passage as HTML
with them marked (or as parts, for the web page).
"""

from __future__ import annotations

import re
from typing import Iterable

from .._kit.text import _esc


_STOPWORDS = frozenset(
    """
a about after all also am an and any are as at be been but by can could did do does doing for from had has have how
i if in into is it its me my no not of on or our she should so than that the their them then there these they this
those to too us was we were what when where which who whom why will with would you your
""".split()
)

_TERM_RE = re.compile(r"[^\W_](?:[\w'’.\-/#]*[^\W_])?")


def question_terms(question: str) -> list[str]:
    """
    The words of a question worth highlighting, lower case, each once: no stopwords, 3+ characters or holding a
    digit. 'How long do refunds take for order E1234?' -> ['long', 'refunds', 'take', 'order', 'e1234'].
    """
    terms: list[str] = []
    for match in _TERM_RE.finditer(question or ""):
        word = match.group(0).lower()
        if (
            word in _STOPWORDS
            or (len(word) < 3 and not any(c.isdigit() for c in word))
            or word in terms
        ):
            continue
        terms.append(word)
    return terms


def _terms_regex(terms: Iterable[str]) -> re.Pattern[str] | None:
    """
    One regex (with a single group) matching any of `terms` as whole words, plus simple plural / verb endings:
    'refunds' also matches 'refund' and 'refunded'.
    """
    stems = set()
    for term in terms:
        term = term.lower()
        if len(term) > 3 and term.endswith("s") and not term.endswith("ss"):
            term = term[:-1]
        if term:
            stems.add(term)
    if not stems:
        return None
    words = "|".join(re.escape(t) for t in sorted(stems, key=len, reverse=True))
    return re.compile(rf"(?<!\w)((?:{words})(?:s|es|ed|ing|'s)?)(?!\w)", re.IGNORECASE)


def best_snippet(text: str, terms: Iterable[str], width: int = 320) -> str:
    """
    The `width`-character window of `text` holding the most question words, cut at spaces, with … where the text
    was cut. Whitespace is collapsed. Text without any of the words gives its start.
    """
    flat = " ".join((text or "").split())
    if len(flat) <= width:
        return flat
    regex = _terms_regex(terms)
    hits = [m.start() for m in regex.finditer(flat)] if regex else []
    start, best = 0, -1
    for pos in hits:
        begin = max(0, min(pos - width // 5, len(flat) - width))
        count = sum(1 for h in hits if begin <= h < begin + width - 10)
        if count > best:
            start, best = begin, count
    end = min(len(flat), start + width)
    if start > 0:
        space = flat.find(" ", start, start + 30)
        start = space + 1 if space != -1 else start
    if end < len(flat):
        space = flat.rfind(" ", start + width // 2, end)
        end = space if space != -1 else end
    return (
        ("…" if start > 0 else "") + flat[start:end] + ("…" if end < len(flat) else "")
    )


def _highlight_parts(text: str, terms: Iterable[str]) -> list[dict[str, object]]:
    """
    `text` split on the question's words, as the web page draws it: [{"text": "Refunds", "hit": True}, {"text": " are
    issued", "hit": False}], the same words _highlight marks. Empty pieces are left out.
    """
    regex = _terms_regex(terms)
    pieces = regex.split(text) if regex is not None else [text]
    return [{"text": piece, "hit": bool(i % 2)} for i, piece in enumerate(pieces) if piece]


def _highlight(text: str, terms: Iterable[str]) -> str:
    """
    HTML for `text` with the question's words in <mark>. The text is split on the words and each piece escaped
    before it's wrapped, so markup inside a passage (knowledge base content is untrusted) stays text.
    """
    regex = _terms_regex(terms)
    if regex is None:
        return _esc(text)
    return "".join(
        f"<mark>{_esc(piece)}</mark>" if i % 2 else _esc(piece)
        for i, piece in enumerate(regex.split(text))
    )
