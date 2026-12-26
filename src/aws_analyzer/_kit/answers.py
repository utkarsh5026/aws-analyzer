"""
What a page's mascot says when it's asked something, pure: an answer in a sentence, the facts it rests on and the tone
of the news. Each service works its own out in its analysis/answers.py, from what its page has read already.
"""

from __future__ import annotations

from dataclasses import dataclass, field

WHY = "Why is it failing?"
SERIOUS = "Is it serious?"
COST = "Why does it cost this?"


@dataclass
class QuickAnswer:
    """
    One answer: the question, the sentence that answers it (`headline`), the facts behind it (`points`, a sentence or
    two each, with the calls and commands worth running) and the tone of the news ('bad', 'warn', 'ok' or '').
    """

    question: str
    headline: str
    points: list[str] = field(default_factory=list)
    tone: str = ""
