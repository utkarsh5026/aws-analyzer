"""
Your own questions as cases (--ask, --questions): asked over every service's demo data, with every tool, and graded on
what holds for any answer (no error, nothing made up) plus the facts you say it should state.
"""

from __future__ import annotations

import re
from pathlib import Path

from bank.case import EvalCase
from world import SERVICES

_MOST_CALLS = 25


def read_question(line: str, number: int) -> EvalCase:
    """
    'Which Lambda failed last night? | orders-etl, KeyError' as a case: the question, then after the first | the facts
    a right answer states, comma-separated, each a regex in any case. ValueError for a fact that isn't one.
    """
    question, _, facts = line.partition("|")
    if not question.strip():
        raise ValueError(f"No question in {line!r}: write it before the |")
    must = tuple(fact.strip() for fact in facts.split(",") if fact.strip())
    case = EvalCase(f"ask-{number}", question.strip(), "A question of your own.", must=must, max_calls=_MOST_CALLS,
                    services=SERVICES)
    try:
        case.patterns()
    except re.error as error:
        raise ValueError(f"A fact in {line!r} isn't a regex Python can read: {error}") from error
    return case


def own_questions(asked: list[str], path: Path | None = None) -> list[EvalCase]:
    """
    The questions given, then the file's, one per line; blank lines and lines starting with # are left out.
    """
    lines = list(asked)
    if path:
        lines += path.read_text(encoding="utf-8").splitlines()
    kept = [line for line in lines if line.strip() and not line.lstrip().startswith("#")]
    return [read_question(line, number) for number, line in enumerate(kept, 1)]
