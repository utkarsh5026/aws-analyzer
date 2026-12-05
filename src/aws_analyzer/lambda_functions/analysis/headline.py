"""
What a function's Overview says first, pure: the verdict (its one sentence, the numbers behind it and its tone) and
the checks it passed, which the page shows as a row of short labels so the good news is said too. Both come from what
describe() read and the judgements health_marks makes; nothing here reads AWS.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime

from ..._kit.fmt import _count, _fmt_dt, human_age, human_money
from ..helpers import _pct, human_ms
from ..models import ChangeEffect, FunctionDetail, RuntimeStatus
from .causes import Verdict
from .cost import CostWorking
from .findings import change_effect, failing_since_change
from .health import MS_PER_SECOND, HealthMarks
from .limits import ConnectionLimit

SUPPORTED_RUNTIMES = ("supported", "image")
UNREAD_CALLERS = ("policy", "triggers")
TIMES_WORSE_SHOWN = 2


def _times_worse(effect: ChangeEffect) -> str:
    """
    '7× more often' when the share failing since the change is a clear multiple of the share before, else ''.
    """
    if not effect.rate_before:
        return ""
    ratio = effect.rate_after / effect.rate_before
    return f" {round(ratio)}× more often" if ratio >= TIMES_WORSE_SHOWN else ""


def _timeout_sentence(detail: FunctionDetail) -> str:
    metrics, fn = detail.metrics, detail.function
    if metrics is None or not metrics.duration_max or not fn.timeout:
        return ""
    left_ms = fn.timeout * MS_PER_SECOND - metrics.duration_max
    return f" Its longest run left {human_ms(max(left_ms, 0))} of its {fn.timeout} s timeout."


def _change_verdict(effect: ChangeEffect, detail: FunctionDetail, marks: HealthMarks, now: datetime) -> Verdict:
    when = _fmt_dt(effect.changed, zone=True)
    headline = f"Failing{_times_worse(effect)} since it was changed {human_age(effect.changed, now)}"
    numbers = (f"{_pct(effect.rate_after)} of calls failed since {when} ({_count(round(effect.errors_after))} of "
               f"{_count(round(effect.calls_after))}), against {_pct(effect.rate_before)} in the "
               f"{effect.days_before} days before.")
    timeout = _timeout_sentence(detail) if marks.near_timeout else ""
    return Verdict(headline, numbers + timeout, "bad")


def _usage_verdict(detail: FunctionDetail, marks: HealthMarks, window: str) -> Verdict | None:
    metrics = detail.metrics
    if metrics is None:
        return None
    if not metrics.invocations:
        return Verdict(f"Not called in the last {window}", "CloudWatch counted no calls.", "")
    failed, calls = round(metrics.errors), round(metrics.invocations)
    if marks.errors_level == "warn":
        headline = f"{_count(failed)} of {_count(calls)} calls failed in the last {window}"
        detail_text = f"That's {_pct(metrics.errors / metrics.invocations)} of them.{_timeout_sentence(detail)}"
        return Verdict(headline, detail_text.strip(), "bad")
    if marks.near_timeout:
        longest = human_ms(metrics.duration_max or 0)
        headline = f"Its longest run took {longest} of its {detail.function.timeout} s timeout"
        return Verdict(headline, "Runs that need longer are cut off and fail.", "warn")
    return None


def overview_verdict(detail: FunctionDetail, marks: HealthMarks, warnings: int, now: datetime, *,
                     window: str = "30 days") -> Verdict:
    """
    The Overview's first sentence: failing since its last change, else failed calls worth acting on, else a run near
    the timeout, else how many warnings its settings have, else that it's healthy. `warnings` is how many findings
    are warnings.
    """
    effect = change_effect(detail.metrics, detail.function.last_modified, now)
    if effect is not None and failing_since_change(effect):
        return _change_verdict(effect, detail, marks, now)
    usage = _usage_verdict(detail, marks, window)
    if usage is not None:
        return usage
    if warnings:
        noun = "warning" if warnings == 1 else "warnings"
        return Verdict(f"Its calls work, with {_count(warnings)} {noun} about its setup",
                       "The fixes below are about its settings, what calls it and what it costs.", "warn")
    metrics = detail.metrics
    calls = f"{_count(round(metrics.invocations))} calls in the last {window}, " if metrics is not None else ""
    return Verdict("Healthy", f"{calls}nothing in its settings to fix.".capitalize(), "ok")


def _metric_checks(detail: FunctionDetail, marks: HealthMarks) -> list[str]:
    metrics = detail.metrics
    if metrics is None or not metrics.invocations:
        return []
    checks = []
    if not metrics.errors:
        checks.append("No failed calls")
    elif not marks.errors_level:
        checks.append("Failed calls too few to act on")
    if not metrics.throttles:
        checks.append("No throttles")
    if not marks.near_timeout and metrics.duration_max:
        checks.append("Room under the timeout")
    return checks


def passing_checks(detail: FunctionDetail, marks: HealthMarks, runtime: RuntimeStatus,
                   limits: Iterable[ConnectionLimit]) -> list[str]:
    """
    The checks the function passed, each a few words ('No throttles', 'Runtime supported'), only for what was read.
    """
    checks = _metric_checks(detail, marks)
    if runtime.state in SUPPORTED_RUNTIMES:
        checks.append("Runtime supported")
    callers_read = not set(UNREAD_CALLERS) & set(detail.errors)
    if callers_read and not marks.is_public:
        checks.append("Not open to anyone")
    clashing = [limit for limit in limits if limit.tone == "warn"]
    if detail.triggers and callers_read and not clashing:
        checks.append("Callers fit its settings")
    log_group = detail.log_group
    if log_group is not None and log_group.retention_days is not None:
        checks.append(f"Logs kept {log_group.retention_days} days")
    return checks


CENT = 0.01
COST_WORDS = {
    "requests": "its requests",
    "compute": "running it",
    "storage": "its extra /tmp",
    "logs": "writing logs",
    "log_storage": "keeping old logs",
    "provisioned": "keeping copies ready",
}
COST_ADVICE = {
    "requests": "Each call costs the same whatever it does: fewer, larger batches cost less.",
    "compute": "Memory is the lever: it sets the price of every second, and the what-if below tries other sizes.",
    "storage": "/tmp past 512 MB is billed for every second it runs: give it back if it isn't used.",
    "logs": "Logging less (no debug lines, no whole events) saves more than any memory size can.",
    "log_storage": "Its log group keeps everything: a retention of 30 days stops it growing.",
    "provisioned": "Ready copies are billed whether or not they're used: match them to what runs at once.",
}
LEADING_SHARE = 0.5
WORTH_A_TONE = 1.0
TONED_PARTS = ("logs", "log_storage", "provisioned", "storage")


def cost_verdict(workings: list[CostWorking]) -> Verdict | None:
    """
    The Cost tab's first sentence: what it costs a month and, when one part is half of it or more, which part and
    what to do about it ('$18.52 a month, and 83% of it is writing logs'). Toned 'warn' when that part is one nobody
    needs to pay for (logs, old logs, ready copies, extra /tmp) and it's worth a dollar a month; None with nothing
    worked out.
    """
    if not workings:
        return None
    total = sum(working.cost for working in workings)
    if total < CENT:
        return Verdict("Less than a cent a month", "It runs too little to cost anything worth counting.", "ok")
    largest = max(workings, key=lambda working: working.cost)
    share = largest.cost / total
    if share < LEADING_SHARE:
        return Verdict(f"{human_money(total)} a month, spread over its parts", "No one part is most of it.", "")
    headline = f"{human_money(total)} a month, and {share:.0%} of it is {COST_WORDS.get(largest.part, largest.part)}"
    is_avoidable = largest.part in TONED_PARTS and largest.cost >= WORTH_A_TONE
    return Verdict(headline, COST_ADVICE.get(largest.part, ""), "warn" if is_avoidable else "")
