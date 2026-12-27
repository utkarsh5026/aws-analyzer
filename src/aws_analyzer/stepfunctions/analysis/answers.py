"""
Answers to what someone asks next once a state machine's page says its executions don't succeed, pure: why (from its
first failure case) and whether that's serious (what becomes of an execution that stopped part-way). A sentence that
answers the question, then the facts it rests on. Step Functions never starts a failed execution again by itself: a
Standard one can be redriven from the state it stopped at for REDRIVE_DAYS, an Express one only started over.
"""

from __future__ import annotations

from datetime import date

from ..._kit.answers import SERIOUS, WHY, QuickAnswer
from ..._kit.days import last_days
from ..._kit.fmt import _plural
from ..._kit.text import _clip
from ..models import FailureReport, StateMachine
from .failure_cases import FailureCase, unsuccessful_of
from .failures import REDRIVE_DAYS

_ABORTED = "aborted"
_LONGEST_CAUSE = 200
_STEPS_SHOWN = 2


def _nothing_read(report: FailureReport, window: str) -> QuickAnswer:
    counted = unsuccessful_of(report)
    if not counted:
        return QuickAnswer(WHY, f"Nothing failed in {window}.",
                           ["Whatever failed before that has stopped."], "ok")
    return QuickAnswer(WHY, "Nothing says why.",
                       [f"CloudWatch counted {_plural(counted, 'execution')} that didn't succeed in {window}, but none "
                        "of them left a record of where it stopped."], "warn")


def _share_point(case: FailureCase, read: int) -> str:
    newest = "the last one within a day" if case.is_recent else "none of them in the last day"
    if case.count < read:
        return f"{case.count:,} of the {read:,} failures read are this, {newest}."
    return f"All {read:,} failures read are this, {newest}." if read > 1 else "It's the only failure read."


def why_answer(report: FailureReport, cases: list[FailureCase], *, days: int,
               until: date | None = None) -> QuickAnswer:
    """
    Why a state machine's executions fail, from its first case (failure_cases: the last day's first, then the most
    common): the state and error, what the error said, how many of the failures it is and what to do first; or that
    nothing failed, or that nothing says why.
    """
    if not cases:
        return _nothing_read(report, last_days(days, until))
    case, read = cases[0], sum(each.count for each in cases)
    points = [_share_point(case, read)]
    if case.cause:
        points.insert(0, f"The error says: {_clip(case.cause, _LONGEST_CAUSE)}")
    points += case.steps[:_STEPS_SHOWN]
    if len(cases) > 1:
        points.append(f"It also fails in {_plural(len(cases) - 1, 'other way')}: failures('{report.machine.name}') has "
                      "each of them.")
    tone = "bad" if case.is_recent and case.error != _ABORTED else "warn"
    return QuickAnswer(WHY, f"{case.title}.", points, tone)


def serious_answer(machine: StateMachine) -> QuickAnswer:
    """
    Whether a failed execution is serious, from the state machine's type alone.
    """
    kept = "What ran before the state that failed is done and stays done; what comes after it never ran."
    if machine.is_express:
        return QuickAnswer(SERIOUS, "It can be: the work stops part-way, and it can't be picked up again.",
                           [kept, "An Express execution can't be redriven. It has to be started over from its first "
                                  "state, which does the finished steps a second time."], "bad")
    return QuickAnswer(SERIOUS, "It can be: the work stops part-way, and nothing starts it again.",
                       [kept, f"Nothing is lost yet: for {REDRIVE_DAYS} days after it fails, an execution can be "
                              "redriven from the state it stopped at. Fix the cause first, or it stops there again."],
                       "warn")


def failed_answer(report: FailureReport, cases: list[FailureCase]) -> QuickAnswer | None:
    """
    Whether the failures read were serious: how many can still be redriven, with the command for the newest. None when
    none was read.
    """
    executions = [execution for case in cases for execution in case.executions]
    if not executions:
        return None
    if all(case.error == _ABORTED for case in cases):
        return QuickAnswer(SERIOUS, "Probably not: someone stopped them on purpose.",
                           ["Nothing in the state machine broke. StopExecution ended them, from the console, the CLI "
                            "or a program."], "ok")
    answer = serious_answer(report.machine)
    if report.machine.is_express:
        return answer
    waiting = [execution for execution in executions if execution.redrive]
    if not waiting:
        return QuickAnswer(SERIOUS, "Yes: their work stopped part-way, and it's too late to pick it up.",
                           [answer.points[0], "None of them can be redriven any more, so each has to be started over "
                                              "with the same input."], "bad")
    which = f"{len(waiting):,} of the {len(executions):,} read"
    if len(waiting) == len(executions):
        which = "It" if len(executions) == 1 else f"All {len(executions):,} read"
    return QuickAnswer(SERIOUS, answer.headline,
                       [answer.points[0], f"{which} can still be redriven, starting again from the failed state, up to "
                                          f"{REDRIVE_DAYS} days after failing. Fix the cause, then: "
                                          f"{waiting[0].redrive}."], "warn")
