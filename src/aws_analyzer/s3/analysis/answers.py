"""
Answers to what someone asks next about a folder's space, pure: what the money goes on, and whether its old files can be
moved safely. A sentence that answers the question, then the facts it rests on. A folder with nothing to save has none.
"""

from __future__ import annotations

from ..._kit.answers import COST, QuickAnswer
from ..._kit.fmt import _plural, human_money, human_size
from ..helpers import GB
from ..models import PrefixSummary
from .space import MOSTLY, WORTH_WARNING_USD, cold_saving, leading_part
from .summary import COLD_DAYS

MOVING = "Is it safe to move the old files?"
_SHOWN = 3


def _is_worth_moving(summary: PrefixSummary, prices: dict[str, float] | None) -> bool:
    return summary.cold_standard.size >= GB and cold_saving(summary, prices) >= WORTH_WARNING_USD


def cost_answer(summary: PrefixSummary, prices: dict[str, float] | None = None) -> QuickAnswer | None:
    """
    Which storage class and which folder most of the bill is for. None for a folder with nothing worth saving.
    """
    costs = {name: cost for name, cost in summary.cost_by_storage_class.items() if cost}
    total = sum(costs.values())
    if not costs or not _is_worth_moving(summary, prices):
        return None
    dearest = sorted(costs, key=lambda name: costs[name], reverse=True)
    top, share = dearest[0], costs[dearest[0]] / total
    points = [f"{name}: {human_size(summary.by_storage_class[name].size)}, {human_money(costs[name])}/month."
              for name in dearest[:_SHOWN]]
    lead = leading_part(summary)
    if lead is not None:
        points.append(f"{lead[0]} holds {human_size(lead[1].size)} of it, so start there.")
    points.append("This is storage only. Requests and data sent out of AWS are billed apart, and a listing can't see "
                  "them.")
    headline = (f"{share:.0%} of it is files in {top}, billed by the GB whether anyone opens them or not."
                if share >= MOSTLY else f"No class makes most of it: {top} is the largest, {share:.0%}.")
    return QuickAnswer(COST, headline, points, "")


def moving_answer(summary: PrefixSummary, prices: dict[str, float] | None = None) -> QuickAnswer | None:
    """
    What moving files nobody changed lately to Standard-IA does, and the one thing a listing can't say: who reads them.
    """
    if not _is_worth_moving(summary, prices):
        return None
    cold = summary.cold_standard
    points = [f"{_plural(cold.count, 'file')}, {human_size(cold.size)}, unchanged for {COLD_DAYS} days: moving them saves "
              f"about {human_money(cold_saving(summary, prices))} a month.",
              "Unchanged isn't unread. S3 only lists when a file changed, so ask who reads them: Standard-IA bills each "
              "GB read back, and files read every month cost more there.",
              "It also bills at least 30 days and 128 KB for each file, so leave small or short-lived ones where they "
              "are.",
              "The Try a rule tab shows what it would move before you set anything."]
    return QuickAnswer(MOVING, "Yes: they keep their names and open just as fast.", points, "ok")


def space_answers(summary: PrefixSummary, prices: dict[str, float] | None = None) -> list[QuickAnswer | None]:
    """
    Everything Nim can say about a folder's space, None where its facts don't answer the question.
    """
    return [cost_answer(summary, prices), moving_answer(summary, prices)]
