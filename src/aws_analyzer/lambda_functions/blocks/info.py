"""
The pictures function_info() and the explorer's Overview tab share: how a function is wired, its calls and run time
a day, and where its monthly cost goes.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from ..._kit.blocks import _Table, _Tone
from ..._kit.charts import _Part, _Split
from ..._kit.fmt import _count, _total, human_money

from ..helpers import _midnight, _pct, human_ms
from ..models import FunctionDetail
from ..prices import DAYS_PER_MONTH
from ..analysis.cost import CostWorking
from ..analysis.limits import ConnectionLimit
from ..analysis.wiring import WireNode, function_wiring
from .logs import _short_day
from .wiring import _Columns, _Wiring

_ONE_DAY = 86400


def _node_tuple(node: WireNode) -> tuple[str, str, str, str]:
    return node.kind, node.name, node.detail, node.tone


def wiring_block(detail: FunctionDetail) -> _Wiring:
    """
    What calls the function, and where its results, failed events and logs go, as a diagram.
    """
    wiring = function_wiring(detail)
    return _Wiring([_node_tuple(node) for node in wiring.inputs], (wiring.name, wiring.runs),
                   [_node_tuple(node) for node in wiring.outputs],
                   title="How it's wired: what calls it, and where its results and logs go", empty=wiring.empty)


_TOGETHER = {"warn": _Tone("clash", "warn"), "ok": _Tone("fits", "ok"), "": "worth knowing"}


def limits_table(limits: list[ConnectionLimit]) -> _Table | None:
    """
    How what's connected to the function limits it, a line per pair: the caller's rule, the function's setting it
    meets, whether they clash, and what happens, with the command that lines them up. Nothing when no caller has a
    rule that meets one of its settings.
    """
    if not limits:
        return None
    rows = [[limit.caller, limit.limit, limit.setting, _TOGETHER.get(limit.tone, ""),
             f"{limit.effect} {limit.fix}".strip()] for limit in limits]
    return _Table(["Connected", "Its rule", "Meets this function's", "Together", "What happens"], rows, max_rows=0,
                  sortable=False, prose_cols=(4,),
                  title="How what's connected limits it: each caller's own rules against the function's settings")


def _day_columns(detail: FunctionDetail, days: list[datetime]) -> tuple[list, list]:
    """
    For each day, its calls (the failed part second) and its run time (the average under the longest), with a
    tooltip saying the day's numbers; a day without calls is an empty column.
    """
    by_day = {d.start.astimezone(timezone.utc).date(): d for d in detail.metrics.daily}
    calls, times = [], []
    for day in days:
        usage = by_day.get(day.date())
        label = _short_day(day)
        if usage is None or not usage.invocations:
            calls.append((label, 0.0, 0.0, f"{day:%a} {label}: no calls"))
            times.append((label, 0.0, 0.0, f"{day:%a} {label}: no calls"))
            continue
        failed = f", {_count(round(usage.errors))} failed ({_pct(usage.errors / usage.invocations)})" if (
            usage.errors) else ""
        throttled = f", {_count(round(usage.throttles))} throttled" if usage.throttles else ""
        calls.append((label, usage.invocations, usage.errors,
                      f"{day:%a} {label}: {_count(round(usage.invocations))} calls{failed}{throttled}"))
        times.append((label, usage.duration_max or usage.avg_duration or 0.0, usage.avg_duration or 0.0,
                      f"{day:%a} {label}: average {human_ms(usage.avg_duration)}, longest "
                      f"{human_ms(usage.duration_max)}"))
    return calls, times


def day_charts(detail: FunctionDetail, *, days: int = 30, now: datetime) -> list[_Columns]:
    """
    Calls a day (the failed part in red), failed calls a day on their own scale (when some failed) and run time a day (the average under the longest, against the timeout),
    a dashed line through the day it was last changed (its code or settings) when that's one of them. Nothing when
    CloudWatch counted no calls or the numbers aren't by day.
    """
    m, fn = detail.metrics, detail.function
    if m is None or not m.invocations or m.period < _ONE_DAY:
        return []
    today = _midnight(now)
    shown_days = [today - timedelta(days=days - 1 - i) for i in range(days)]
    calls, times = _day_columns(detail, shown_days)
    changed = fn.last_modified
    mark = shown_days.index(_midnight(changed)) if changed is not None and _midnight(changed) in shown_days else None
    label = f"changed {_short_day(changed)}" if mark is not None else ""
    charts = [_Columns(calls, title=f"Calls a day, the failed part in red (CloudWatch, the last {days} days, UTC "
                                    "days)", mark=mark, mark_label=label)]
    if m.errors:
        failed = [(day_label, part, part, tip) for day_label, _, part, tip in calls]
        charts.append(_Columns(failed, title="Failed calls a day, on their own scale, so a rise shows even when "
                                             "they're a small share of the calls", mark=mark, mark_label=label))
    return charts + [
        _Columns(times, title=f"Run time a day: the average (dark) under the longest (light), against its "
                              f"{fn.timeout} s timeout", part="dim", limit=fn.timeout * 1000,
                 limit_label=f"timeout {fn.timeout} s", unit="ms", mark=mark, mark_label=label),
    ]


def cost_split(cost: dict[str, float | None], names: dict[str, str], *, basis: str) -> _Split:
    """
    The estimated monthly cost as one bar of its parts, largest first, so "logs are most of it" is seen at once. A
    part whose price isn't known is left out of the bar and named in the note.
    """
    known = {part: value for part, value in cost.items() if value is not None}
    parts = [_Part(names.get(part, part), value, human_money(value))
             for part, value in sorted(known.items(), key=lambda item: -item[1])]
    total = human_money(_total(known) or 0.0)
    unknown = [names.get(part, part) for part, value in cost.items() if value is None]
    left_out = f" Not priced, so left out: {', '.join(unknown)}." if unknown else ""
    return _Split(parts, total, title=f"Estimated monthly cost: {total}",
                  note=f"From {basis}, before the free tier.{left_out}")


def cost_workings_table(workings: list[CostWorking], names: dict[str, str]) -> _Table:
    """
    How each part of the estimate was worked out, under its bar and in the same order: what CloudWatch measured, scaled to a month, the
    price it was multiplied by and the sum, so a reader can check every number (or redo it with their own prices).
    """
    largest_first = sorted(workings, key=lambda working: -working.cost)
    rows = [[names.get(w.part, w.part), w.measured, w.price, w.sum, human_money(w.cost)] for w in largest_first]
    return _Table(["Part", "Measured", "Price", "Worked out", "Cost"], rows, max_rows=0, sortable=False,
                  title=f"How it's worked out: what was measured, times its price (a month is "
                        f"{DAYS_PER_MONTH:.1f} days)")
