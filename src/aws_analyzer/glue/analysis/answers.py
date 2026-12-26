"""
Answers to what someone asks next once a job's page says its runs fail, pure: why (Glue's own error, explained) and
whether that's serious (what hasn't been written since, and what happens next). Only while it's failing now: a job
whose newest run worked is asked nothing.
"""

from __future__ import annotations

from datetime import datetime

from ..._kit.answers import SERIOUS, WHY, QuickAnswer
from ..._kit.fmt import _plural, human_age, human_money
from ..._kit.text import _clip
from ..models import CONDITIONAL, GlueRun, GlueTrigger, JobFacts
from .cost import runs_cost
from .failures import error_text, explain_failure
from .history import failing_streak, last_good, what_changed
from .listing import trigger_words

_LONGEST_ERROR = 200


def _sentence(text: str) -> str:
    return text if text.endswith((".", "!", "?")) else f"{text}."


def _change_point(facts: JobFacts, good: GlueRun | None, first_failed: GlueRun) -> str:
    """
    What was different about the first run that failed, beside the last that worked; '' when there's none to compare.
    """
    if good is None:
        return ""
    changes = what_changed(facts, good, first_failed)
    if changes:
        return f"Between the last run that worked and the first that failed, {' and '.join(changes)}. Look there first."
    return ("Its version, workers and arguments are the same as when it last worked, so look at what it reads, or at the "
            "script in S3: an edit there doesn't show here.")


def why_answer(facts: JobFacts) -> QuickAnswer | None:
    """
    Why a job fails: its newest failure's meaning, the script's line, what Glue wrote, what changed since it last worked
    and what to do. None when its newest run worked.
    """
    streak = failing_streak(facts)
    if not streak:
        return None
    failure = explain_failure(streak[0])
    said = error_text(streak[0].error)
    points = [_sentence(failure.means) if failure.means else ""]
    points.append(f"Glue says: {_clip(said, _LONGEST_ERROR)}" if said else "")
    if failure.line is not None:
        points.append(f"It stops at line {failure.line} of its script.")
    points.append(_change_point(facts, last_good(facts), streak[-1]))
    points.append(_sentence(failure.fix) if failure.fix else "")
    return QuickAnswer(WHY, _sentence(failure.title), [point for point in points if point], "bad")


def _next_start(triggers: list[GlueTrigger]) -> str:
    """
    What happens by itself: the triggers still switched on start it again.
    """
    switched_on = [trigger for trigger in triggers if trigger.is_on]
    if not switched_on:
        return "No trigger in Glue starts it again, so it stays this way until something else does."
    if switched_on[0].kind == CONDITIONAL:
        return f"Its trigger still starts it {trigger_words(switched_on[0])}, and it will fail until this is fixed."
    return f"It still starts {trigger_words(switched_on[0])}, and will fail each time until this is fixed."


def serious_answer(facts: JobFacts, prices: dict[str, float], now: datetime) -> QuickAnswer | None:
    """
    Whether a failing job is serious: since when nothing was finished, whether it starts again by itself, and what the
    failed runs cost. None when its newest run worked.
    """
    streak = failing_streak(facts)
    if not streak:
        return None
    good = last_good(facts)
    headline = ("Yes: none of the runs read worked." if good is None else
                f"Yes: what it writes is out of date. It last worked {human_age(good.started, now)}.")
    points = [f"{_plural(len(streak), 'run')} failed in a row. A failed run may have written part of its output, so check for half-written "
              "data before anything reads it.", _next_start(facts.triggers)]
    cost = runs_cost(facts, streak, prices)
    if cost:
        points.append(f"Glue bills failed runs too: these cost {human_money(cost)}.")
    return QuickAnswer(SERIOUS, headline, points, "bad")
