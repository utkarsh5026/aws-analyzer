"""
Lambda's facts for a trial: every function in the region with its numbers from CloudWatch, then a closer look at the
few that make the best questions (failing, throttled, close to their timeout, busiest, and one nobody calls): their
settings, errors by cause, run times, triggers, cost and warnings. Read straight from LambdaAnalyzer, not through the
agent's tools, so a tool that summarizes something wrongly shows up as a wrong answer.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any

from botocore.exceptions import BotoCoreError, ClientError

from aws_analyzer._kit.errors import _error_name
from aws_analyzer._kit.fmt import _plural, human_money
from aws_analyzer._kit.text import _clip
from aws_analyzer.agent.results import hide_secrets, share_pct
from aws_analyzer.agent.toolkits.lambda_tools import _lambda_module, code_locations
from .facts import REGION_WIDE, Fact, FactSheet

if TYPE_CHECKING:
    from aws_analyzer.lambda_functions import (ErrorReport, Function, FunctionDetail, FunctionMetrics, LambdaAnalyzer,
                                     Performance)

LOOKED_AT = 8
_NAMES_LISTED = 150
_WORST_LISTED = 8
_CAUSES = 4
_WARNINGS = 4
_NEAR_TIMEOUT = 0.9
_MESSAGE_SHOWN = 200
_READS = (ClientError, BotoCoreError)

Tell = Callable[[str], None]


@dataclass
class _Region:
    """
    Every function, and each one's CloudWatch numbers by ARN, for the last day and the last week.
    """

    functions: list[Function]
    day: dict[str, FunctionMetrics] = field(default_factory=dict)
    week: dict[str, FunctionMetrics] = field(default_factory=dict)


def _minute(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def _ms(value: float) -> str:
    """
    A run time both ways a person writes it: '812 ms' or '12,400 ms (12.4 s)'.
    """
    return f"{value:,.0f} ms" if value < 1000 else f"{value:,.0f} ms ({value / 1000:.1f} s)"


def _joined(rows: list[str]) -> str:
    more = len(rows) - _WORST_LISTED
    return ", ".join(rows[:_WORST_LISTED]) + (f" and {more} more" if more > 0 else "")


def _failed_words(m: FunctionMetrics) -> str:
    return f"{m.errors:,.0f} of {_plural(int(m.invocations), 'call')} failed ({share_pct(m.errors, m.invocations)}%)"


def _failing(functions: list[Function], numbers: dict[str, FunctionMetrics]) -> list[tuple[Function, FunctionMetrics]]:
    found = [(fn, numbers[fn.arn]) for fn in functions if fn.arn in numbers and numbers[fn.arn].errors]
    return sorted(found, key=lambda pair: -pair[1].errors)


def _is_near_timeout(fn: Function, m: FunctionMetrics | None) -> bool:
    return bool(m and m.duration_max and m.duration_max >= _NEAR_TIMEOUT * fn.timeout * 1000)


def _failing_fact(region: _Region, key: str, numbers: dict[str, FunctionMetrics], window: str) -> Fact:
    failing = [f"{fn.name}: {_failed_words(m)}" for fn, m in _failing(region.functions, numbers)]
    says = (f"In {window}, {_plural(len(failing), 'function')} had failed calls: {_joined(failing)}." if failing
            else f"In {window}, no function had a failed call.")
    return Fact(key, REGION_WIDE, says, moves=True)


def _region_facts(region: _Region, where: str) -> list[Fact]:
    """
    What's true of the region as a whole, worked out from every function's numbers.
    """
    lf = _lambda_module()
    functions, day, week = region.functions, region.day, region.week
    names = sorted(fn.name for fn in functions)
    facts = [Fact("region.functions", REGION_WIDE, f"{where} has {_plural(len(names), 'Lambda function')}: "
                                                   f"{', '.join(names[:_NAMES_LISTED])}.")]
    old = [f"{fn.name} ({lf.runtime_status(fn.runtime, package_type=fn.package_type).label})" for fn in functions
           if lf.runtime_status(fn.runtime, package_type=fn.package_type).state in ("deprecated", "blocked", "ending")]
    facts.append(Fact("region.old_runtimes", REGION_WIDE,
                      f"Functions on a runtime AWS has stopped supporting, or soon will: {_joined(old)}." if old
                      else "Every function is on a runtime AWS supports."))
    most_memory = max(functions, key=lambda fn: fn.memory)
    facts.append(Fact("region.most_memory", REGION_WIDE,
                      f"The most memory any function has is {most_memory.memory:,} MB: "
                      f"{_joined([fn.name for fn in functions if fn.memory == most_memory.memory])}."))
    if day:
        facts += _day_facts(functions, day)
        facts.append(_failing_fact(region, "region.failed_24h", day, "the last 24 hours"))
    if week:
        facts.append(_failing_fact(region, "region.failed_7d", week, "the last 7 days"))
        idle = [fn.name for fn in functions if fn.arn in week and not week[fn.arn].invocations]
        facts.append(Fact("region.not_called_7d", REGION_WIDE,
                          f"Not called at all in the last 7 days: {_joined(idle)}." if idle
                          else "Every function was called at least once in the last 7 days.", moves=True))
    return facts


def _day_facts(functions: list[Function], day: dict[str, FunctionMetrics]) -> list[Fact]:
    """
    The last 24 hours over every function: the totals, the busiest, the throttled and the ones near their timeout.
    """
    calls, errors = sum(m.invocations for m in day.values()), sum(m.errors for m in day.values())
    facts = [Fact("region.totals_24h", REGION_WIDE,
                  f"In the last 24 hours all functions together had {calls:,.0f} calls, of which {errors:,.0f} "
                  f"failed ({share_pct(errors, calls) or 0}%).", moves=True)]
    busiest = sorted((fn for fn in functions if fn.arn in day and day[fn.arn].invocations),
                     key=lambda fn: -day[fn.arn].invocations)
    if busiest:
        rows = [f"{fn.name} ({_plural(int(day[fn.arn].invocations), 'call')})" for fn in busiest]
        facts.append(Fact("region.busiest_24h", REGION_WIDE,
                          f"Most called in the last 24 hours, busiest first: {_joined(rows)}.", moves=True))
    throttled = [f"{fn.name} ({day[fn.arn].throttles:,.0f})" for fn in functions
                 if fn.arn in day and day[fn.arn].throttles]
    facts.append(Fact("region.throttled_24h", REGION_WIDE,
                      f"Throttled in the last 24 hours, with how many calls: {_joined(throttled)}." if throttled
                      else "No function was throttled in the last 24 hours.", moves=True))
    near = [f"{fn.name} ({_ms(day[fn.arn].duration_max or 0)} of {fn.timeout} s)" for fn in functions
            if _is_near_timeout(fn, day.get(fn.arn))]
    facts.append(Fact("region.near_timeout_24h", REGION_WIDE,
                      f"Longest run within 10% of the timeout, or at it, in the last 24 hours: {_joined(near)}." if near
                      else "No function's longest run came within 10% of its timeout in the last 24 hours.", moves=True))
    return facts


def _worth_a_look(region: _Region, most: int) -> list[Function]:
    """
    The functions that make the best questions: up to half with trouble (failing, throttled, near their timeout), one
    nobody calls, then the busiest.
    """
    day, week = region.day, region.week

    def trouble(fn: Function) -> tuple[float, float, bool]:
        m = day.get(fn.arn) or week.get(fn.arn)
        return (m.errors, m.throttles, _is_near_timeout(fn, m)) if m else (0, 0, False)

    troubled = sorted((fn for fn in region.functions if any(trouble(fn))), key=trouble, reverse=True)
    idle = [fn for fn in region.functions if fn.arn in week and not week[fn.arn].invocations]
    busiest = sorted(region.functions, key=lambda fn: -(week[fn.arn].invocations if fn.arn in week else 0))
    picked = {fn.arn: fn for fn in [*troubled[:most - most // 2], *idle[:1], *busiest]}
    return list(picked.values())[:most]


def _setting_facts(fn: Function) -> list[Fact]:
    lf = _lambda_module()
    status = lf.runtime_status(fn.runtime, package_type=fn.package_type)
    facts = [Fact(f"{fn.name}.runtime", fn.name, f"{fn.name} runs on {status.label}."),
             Fact(f"{fn.name}.memory", fn.name, f"{fn.name} has {fn.memory:,} MB of memory."),
             Fact(f"{fn.name}.timeout", fn.name, f"{fn.name}'s timeout is {fn.timeout:,} seconds.")]
    if fn.last_modified:
        facts.append(Fact(f"{fn.name}.changed", fn.name,
                          f"{fn.name}'s code or settings were last changed at {_minute(fn.last_modified)}."))
    if fn.env_names:
        facts.append(Fact(f"{fn.name}.variables", fn.name, f"{fn.name}'s environment variables are named "
                                                           f"{', '.join(sorted(fn.env_names))} (values hidden)."))
    return facts


def _count_fact(fn: Function, m: FunctionMetrics, key: str, window: str) -> Fact:
    if not m.invocations:
        return Fact(f"{fn.name}.{key}", fn.name, f"{fn.name} was not called in {window}.", moves=True)
    longest = f"; its longest run took {_ms(m.duration_max)}" if m.duration_max else ""
    return Fact(f"{fn.name}.{key}", fn.name, f"In {window}, {fn.name}: {_failed_words(m)}, "
                                             f"{_plural(int(m.throttles), 'throttle')}{longest}.", moves=True)


def _error_facts(report: ErrorReport) -> list[Fact]:
    """
    Each cause of a function's errors in the last 24 hours, from its logs, the commonest first.
    """
    name = report.function.name
    grouped = sum(group.count for group in report.groups)
    cut = " (the logs were read only in part)" if report.truncated else ""
    if not report.groups:
        return [Fact(f"{name}.causes_24h", name, f"{name}'s logs hold no error line for the last 24 hours{cut}.",
                     moves=True)]
    facts = [Fact(f"{name}.causes_24h", name, f"{name}'s logs for the last 24 hours hold {_plural(grouped, 'error')} "
                                              f"with {_plural(len(report.groups), 'cause')}{cut}.", moves=True)]
    for number, group in enumerate(report.groups[:_CAUSES], 1):
        frames = code_locations(group.example)
        where = f", raised at {frames[-1]['file']} line {frames[-1]['line']}" if frames else ""
        facts.append(Fact(f"{name}.cause_{number}", name,
                          f"Cause {number} of {name}'s errors in the last 24 hours: {group.kind}, "
                          f"\"{hide_secrets(_clip(group.message, _MESSAGE_SHOWN))}\", {_plural(group.count, 'time')} "
                          f"({share_pct(group.count, grouped)}% of its errors){where}, last at {_minute(group.last)}.",
                          moves=True))
    return facts


def _speed_facts(perf: Performance) -> list[Fact]:
    """
    A function's run times, cold starts and memory in the last 24 hours, from its REPORT lines.
    """
    runs, name = perf.invocations, perf.function.name
    if not runs:
        return []
    lf = _lambda_module()
    times = [run.duration for run in runs]
    used = max(run.max_memory for run in runs)
    suggested = lf.suggest_memory(used, perf.function.memory)
    advice = f"; {suggested:,} MB would do" if suggested and suggested != perf.function.memory else ""
    return [Fact(f"{name}.speed_24h", name,
                 f"{name}'s run times in the last 24 hours: median {_ms(lf.percentile(times, 50))}, p95 "
                 f"{_ms(lf.percentile(times, 95))}, longest {_ms(max(times))}, over {_plural(len(runs), 'run')}, "
                 f"{len(perf.cold_starts):,} of them cold starts.", moves=True),
            Fact(f"{name}.memory_used_24h", name,
                 f"The most memory a run of {name} used in the last 24 hours is {used:,} MB of its "
                 f"{perf.function.memory:,} MB{advice}.", moves=True)]


def _detail_facts(detail: FunctionDetail, prices: dict[str, float]) -> list[Fact]:
    """
    What calls a function, how long its logs are kept, what it costs, and what the analyzer warns about.
    """
    lf = _lambda_module()
    fn, name = detail.function, detail.function.name
    callers = [f"{trigger.kind} {trigger.source}".strip() for trigger in detail.triggers]
    facts = [Fact(f"{name}.callers", name, f"{name} is set up to be called by: {', '.join(callers)}." if callers
                  else f"Nothing is set up on {name} to call it.")]
    if detail.log_group is not None:
        days = detail.log_group.retention_days
        facts.append(Fact(f"{name}.logs_kept", name, f"{name}'s logs are kept "
                                                     + (f"for {_plural(days, 'day')}." if days else "forever.")))
    costs = [cost for cost in lf.function_monthly_cost(fn, detail.metrics, detail.provisioned, detail.log_group,
                                                       prices=prices).values() if cost is not None]
    if costs:
        facts.append(Fact(f"{name}.cost", name, f"{name} costs about {human_money(sum(costs))} a month (an estimate).",
                          moves=True))
    warnings = [text for level, text in lf.function_findings(fn, detail.metrics, detail, prices=prices)
                if level == "warn"]
    facts += [Fact(f"{name}.warning_{number}", name, f"A warning about {name}: {hide_secrets(text)}", moves=True)
              for number, text in enumerate(warnings[:_WARNINGS], 1)]
    return facts


def _function_facts(core: LambdaAnalyzer, fn: Function, region: _Region) -> tuple[list[Fact], list[str]]:
    """
    Everything looked up about one function, and what couldn't be read.
    """
    facts, problems = _setting_facts(fn), []
    day, week = region.day.get(fn.arn), region.week.get(fn.arn)
    if day is not None:
        facts.append(_count_fact(fn, day, "calls_24h", "the last 24 hours"))
    if week is not None:
        facts.append(_count_fact(fn, week, "calls_7d", "the last 7 days"))
    ran_today = day is None or bool(day.invocations)
    reads: list[tuple[str, Callable[[], list[Fact]]]] = [
        ("details", lambda: _detail_facts(core.describe(fn.name, region=fn.region), core.prices))]
    if ran_today:
        reads += [("errors", lambda: _error_facts(core.errors(fn.name, region=fn.region, fates=False))),
                  ("run times", lambda: _speed_facts(core.performance(fn.name, region=fn.region)))]
    for what, read in reads:
        try:
            facts += read()
        except _READS as exc:
            problems.append(f"{fn.name}'s {what}: {_error_name(exc)}")
    return facts, problems


def _numbers(core: LambdaAnalyzer, functions: list[Function], since: str,
             problems: list[str]) -> dict[str, FunctionMetrics]:
    start, end = core.time_range(since)
    found, _, _, errors = core.overview_numbers(functions, since=start, until=end)
    problems += [f"CloudWatch's numbers for {since}: {code}" for code in errors.values()]
    return found


def _quiet(_: str) -> None:
    return None


def read_lambda_facts(core: LambdaAnalyzer, *, looked_at: int = LOOKED_AT, tell: Tell = _quiet) -> FactSheet:
    """
    Lambda's facts in the analyzer's region now. `looked_at` is how many functions to look at closely, and `tell` hears
    what's being read. A part that can't be read is named in the sheet's problems; the list itself failing raises.
    """
    where = core.region
    tell(f"Listing the functions in {where}")
    functions = core.list_functions(where)
    sheet = FactSheet("lambda", where, datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      names=sorted(fn.name for fn in functions))
    if not functions:
        return sheet
    tell(f"Counting the calls and failures of {_plural(len(functions), 'function')}")
    region = _Region(functions, _numbers(core, functions, "24h", sheet.problems),
                     _numbers(core, functions, "7d", sheet.problems))
    sheet.facts = _region_facts(region, where)
    closer = _worth_a_look(region, looked_at)
    sheet.looked_at = [fn.name for fn in closer]

    def look(fn: Function) -> tuple[list[Fact], list[str]]:
        tell(f"Reading {fn.name}'s errors, run times and settings")
        return _function_facts(core, fn, region)

    found: list[Any] = core._map(look, closer)
    for facts, problems in found:
        sheet.facts += facts
        sheet.problems += problems
    return sheet
