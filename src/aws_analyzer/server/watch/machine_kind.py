"""
How a Step Functions state machine is watched. One that runs often is judged like a Lambda function, by the share of its
executions that failed, a minute at a time from CloudWatch. One that runs a few times a day would look quiet that way
hours after its nightly run failed, so a Standard one is judged by its newest executions (ListExecutions, every look):
it's failing from the execution that failed until one succeeds. While it fails, the end of a few failed executions'
histories says at which state and why. An Express one keeps no history, so it has CloudWatch's numbers, and its log
group for the cause when it logs.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote

from botocore.exceptions import ClientError

from ..._kit.errors import _error_code, _Hint
from ..._kit.fmt import _duration, _plural, _utcnow, human_age
from ..._kit.text import _clip
from ...stepfunctions import Execution, FailureGroup, short_cause
from .failing import CLEAN_RUNS, is_failing, since_failure
from .kinds import NotFound, WatchKind
from .model import BAD, CHART_MINUTES, OK, QUIET, WARN, Began, Chart, Found, Link, Metric, Reading, Seen
from .waits import Begun, Checked, WaitKind

RECENT_MINUTES = 15
BUSY_HOUR = 10
NEWEST_EXECUTIONS = 50
KNOWN_DAYS = 7
SLOW_RATIO = 3
SLOW_LEAST_SECONDS = 300
FEWEST_TIMED = 3
CAUSE_CHARS = 110
WORKED = "SUCCEEDED"
WENT_WRONG = ("FAILED", "TIMED_OUT")
RUNNING = "RUNNING"
ENDED = (WORKED, *WENT_WRONG, "ABORTED")
ENDED_WORDS = {WORKED: "worked", "FAILED": "failed", "TIMED_OUT": "timed out", "ABORTED": "was stopped"}


@dataclass(frozen=True)
class _Newest:
    """
    A Standard state machine's newest executions: the ones running, and the ones that succeeded, failed or timed out,
    the last to end first. One that someone stopped (ABORTED) says nothing about how it works, so it's in neither.
    """

    running: list[Execution] = field(default_factory=list)
    ended: list[Execution] = field(default_factory=list)

    @property
    def failed_in_a_row(self) -> int:
        """
        How many of the last to end failed, up to the last one that worked.
        """
        worked = (place for place, each in enumerate(self.ended) if each.status == WORKED)
        return next(worked, len(self.ended))

    @property
    def began_failing(self) -> Began:
        """
        When the first of those ended: then or before when none of the ones listed worked.
        """
        in_a_row = self.failed_in_a_row
        return Began(self.ended[in_a_row - 1].stop, is_older=in_a_row == len(self.ended))


def machine_page(name: str, tab: str = "") -> str:
    """
    The address of a state machine's page, on one of its tabs.
    """
    return f"#/stepfunctions/@machine/{quote(name, safe='')}{f'?tab={tab}' if tab else ''}"


def _not_there(exc: ClientError) -> bool:
    return _error_code(exc) in ("StateMachineDoesNotExist", "InvalidArn")


def _find(core: Any, name: str) -> Found:
    missing = f"There's no state machine {name} in {core.region}."
    try:
        machine = core.state_machine(name)
    except _Hint as exc:
        raise NotFound(missing) from exc
    except ClientError as exc:
        if _not_there(exc):
            raise NotFound(missing) from exc
        raise
    return Found(machine.name, core.region or "", machine)


def _metrics(found: Found) -> list[Metric]:
    whose = {"StateMachineArn": found.thing.arn}
    return [Metric("worked", "AWS/States", "ExecutionsSucceeded", whose, label="Succeeded"),
            Metric("failed", "AWS/States", "ExecutionsFailed", whose, label="Failed", is_trouble=True),
            Metric("timed_out", "AWS/States", "ExecutionsTimedOut", whose, label="Timed out", is_trouble=True),
            Metric("throttled", "AWS/States", "ExecutionThrottled", whose, label="Steps held back", is_trouble=True)]


def _look(core: Any, found: Found) -> list[Execution]:
    """
    A Standard state machine's newest executions in one request; an Express one has none to list.
    """
    if found.thing.is_express:
        return []
    try:
        return core.executions(found.thing.arn, since=None, limit=NEWEST_EXECUTIONS).executions
    except ClientError as exc:
        if _not_there(exc):
            raise NotFound(f"There's no state machine {found.name} in {found.region}.") from exc
        raise


def _newest(seen: Seen) -> _Newest:
    executions: list[Execution] = seen.looks[-1][1] if seen.looks else []
    ended = [each for each in executions if each.status in (WORKED, *WENT_WRONG) and each.stop is not None]
    return _Newest([each for each in executions if each.status == RUNNING and each.start is not None],
                   sorted(ended, key=lambda each: each.stop, reverse=True))


def _added(*lines: list[float | None]) -> list[float | None]:
    """
    Metrics added up a minute at a time, a minute none of them has staying None.
    """
    return [None if all(value is None for value in minute) else sum(value or 0.0 for value in minute)
            for minute in zip(*lines)]


@dataclass(frozen=True)
class _Hour:
    """
    What CloudWatch counted in the last hour, a minute at a time: executions that ended and the ones of them that
    failed or timed out.
    """

    ended: list[float]
    failed: list[float]
    chart: Chart

    @property
    def is_busy(self) -> bool:
        return sum(self.ended) >= BUSY_HOUR


def _hour(seen: Seen) -> _Hour:
    nothing: list[float | None] = [None] * CHART_MINUTES
    worked, failed, timed_out = (seen.series.get(key) or nothing for key in ("worked", "failed", "timed_out"))
    wrong = [value or 0.0 for value in _added(failed, timed_out)]
    ended = _added(worked, failed, timed_out)
    chart = Chart("bars", ended, "executions ended a minute, failed ones in red", wrong)
    return _Hour([value or 0.0 for value in ended], wrong, chart)


def _is_judged_by_share(seen: Seen, hour: _Hour) -> bool:
    return hour.is_busy or seen.found.thing.is_express


def cause_words(groups: list[FailureGroup] | None) -> str:
    """
    The most frequent cause in a line ("Stopped at LoadOrders: KeyError: 'customer_id'"), '' when it isn't known.
    """
    if not groups:
        return ""
    lead = groups[0]
    why = _clip(short_cause(lead.cause) or lead.error, CAUSE_CHARS)
    others = f" and {_plural(len(groups) - 1, 'other cause')}" if len(groups) > 1 else ""
    words = ": ".join(part for part in (f"Stopped at {lead.state}" if lead.state else "", why) if part)
    return f"{words}{others}"


def _failing(name: str, says: str, more: str, chart: Chart) -> Reading:
    return Reading(BAD, says, more, chart, [Link("See the cause", machine_page(name, "failures")),
                                            Link("See its executions", machine_page(name, "executions"))])


def _share_words(ended: float, wrong: float) -> str:
    """
    'Failing: 4 of the last 20 executions', or that all of them did.
    """
    if wrong < ended:
        return f"Failing: {wrong:,.0f} of the last {_plural(round(ended), 'execution')}"
    return "Failing: the last execution" if ended <= 1 else f"Failing: all of the last {ended:,.0f} executions"


def _judge_often(seen: Seen, name: str, hour: _Hour) -> Reading | None:
    """
    The failures of a state machine that runs often: failing, a few failed, or None when it works.
    """
    ended, wrong = sum(hour.ended[-RECENT_MINUTES:]), sum(hour.failed[-RECENT_MINUTES:])
    clean = since_failure(hour.ended, hour.failed)
    if is_failing(ended, wrong, clean):
        return _failing(name, _share_words(ended, wrong), cause_words(seen.cause) or f"in the last {RECENT_MINUTES} minutes", hour.chart)
    if wrong and clean is not None and clean < CLEAN_RUNS:
        return Reading(WARN, f"{wrong:,.0f} of the last {_plural(round(ended), 'execution')} failed",
                       "Watching whether it goes on", hour.chart,
                       [Link("See the cause", machine_page(name, "failures"))])
    return None


def _is_known(moment: datetime, now: datetime) -> bool:
    return now - moment <= timedelta(days=KNOWN_DAYS)


def _judge_last(seen: Seen, name: str, newest: _Newest, chart: Chart) -> Reading | None:
    """
    The failures of a state machine that runs now and then: failing when the last execution to end failed.
    """
    in_a_row = newest.failed_in_a_row
    if not in_a_row or not _is_known(newest.ended[0].stop, seen.now):
        return None
    says = "Failing: the last execution" if in_a_row == 1 else f"Failing: the last {in_a_row} executions"
    when = f"The last one ended {human_age(newest.ended[0].stop, seen.now)}"
    reading = _failing(name, says, ". ".join(part for part in (cause_words(seen.cause), when) if part), chart)
    return replace(reading, began=newest.began_failing)


def _judge_slow(seen: Seen, name: str, newest: _Newest, chart: Chart) -> Reading | None:
    """
    A warning when an execution has run far longer than any that worked: it may be stuck.
    """
    took = [each.seconds for each in newest.ended if each.status == WORKED]
    if len(took) < FEWEST_TIMED or not newest.running:
        return None
    longest = max(took)
    running = (seen.now - min(each.start for each in newest.running)).total_seconds()
    if running < max(SLOW_LEAST_SECONDS, SLOW_RATIO * longest):
        return None
    return Reading(WARN, "Running longer than usual",
                   f"One has run for {_duration(running)}; the longest that worked took {_duration(longest)}", chart,
                   [Link("See what it's doing", machine_page(name, "executions"))])


def _last_words(newest: _Newest, now: datetime) -> str:
    """
    'The last one worked 5h ago, in 4m 10s', '' when none has ended.
    """
    if not newest.ended:
        return ""
    last = newest.ended[0]
    how = "worked" if last.status == WORKED else "failed"
    return f"The last one {how} {human_age(last.stop, now)}, in {_duration(last.seconds or 0)}"


def _calm(seen: Seen, hour: _Hour, newest: _Newest) -> Reading:
    """
    A state machine with nothing wrong: what's running, and its hour in numbers or its last execution.
    """
    failed = f"{sum(hour.failed):,.0f}" if sum(hour.failed) else "none"
    counted = f"{_plural(round(sum(hour.ended)), 'execution')} in the last hour, {failed} failed"
    more = counted if hour.is_busy or not newest.ended else _last_words(newest, seen.now)
    if newest.running:
        started = f"Started {human_age(min(each.start for each in newest.running), seen.now)}"
        count = len(newest.running)
        return Reading(OK, f"Running {count:,} now", more if newest.ended or hour.is_busy else started, hour.chart)
    if sum(hour.ended) or (newest.ended and _is_known(newest.ended[0].stop, seen.now)):
        return Reading(OK, "Fine", more, hour.chart)
    return Reading(QUIET, "Quiet", _last_words(newest, seen.now) or f"No executions in the last {CHART_MINUTES} minutes",
                   hour.chart)


def judge(seen: Seen, name: str) -> Reading:
    """
    What a state machine's last executions mean: failing, throttled, one running far too long, fine or quiet.
    """
    hour, newest = _hour(seen), _newest(seen)
    trouble = (_judge_often(seen, name, hour) if _is_judged_by_share(seen, hour)
               else _judge_last(seen, name, newest, hour.chart))
    if trouble is not None:
        return trouble
    if seen.total("throttled", RECENT_MINUTES):
        return Reading(WARN, "Held back by Step Functions", "Its steps are throttled, so executions take longer",
                       hour.chart, [Link("See its executions", machine_page(name, "executions"))])
    return _judge_slow(seen, name, newest, hour.chart) or _calm(seen, hour, newest)


def _dig(core: Any, seen: Seen) -> list[FailureGroup]:
    """
    Why it's failing now: the last hour's failures of one judged by its share, else the ones since an execution last
    worked, so a cause it recovered from isn't named.
    """
    machine, newest = seen.found.thing, _newest(seen)
    since = seen.now - timedelta(minutes=CHART_MINUTES)
    if not _is_judged_by_share(seen, _hour(seen)):
        since = min((each.start for each in newest.ended[:newest.failed_in_a_row]), default=since)
    return core.recent_causes(machine, since=since)


def _log_groups(found: Found) -> list[str]:
    """
    The log groups an Express state machine writes its executions to, by name (AWS gives them as ARNs ending in ':*').
    """
    if not found.thing.is_express:
        return []
    return [arn.split(":log-group:")[-1].removesuffix(":*") for arn in found.thing.log_groups]


def _refuse_express(found: Found) -> None:
    if found.thing.is_express:
        raise ValueError(f"{found.name} is an Express workflow: Step Functions doesn't list its executions, so there's "
                         "no telling when one ends.")


def _begin_running(core: Any, found: Found, _about: str) -> Begun:
    _refuse_express(found)
    running = core.executions(found.thing.arn, status=RUNNING, since=None, limit=NEWEST_EXECUTIONS).executions
    if not running:
        raise ValueError(f"Nothing of {found.name} is running now. Wait for its next execution to end instead.")
    return Begun({"waiting": [each.arn for each in running], "ended": []})


def _begin_one(core: Any, found: Found, about: str) -> Begun:
    _refuse_express(found)
    execution = core.execution_status(about)
    if execution.status in ENDED:
        raise ValueError(f"{execution.name} has ended already: it {ENDED_WORDS[execution.status]}.")
    return Begun({"waiting": [execution.arn], "ended": []}, f"{execution.name} finishes")


def _begin_next(_core: Any, found: Found, _about: str) -> Begun:
    _refuse_express(found)
    return Begun({"since": _utcnow().isoformat()})


def _ended_words(execution: Execution) -> str:
    took = "" if execution.seconds is None else f" after {_duration(execution.seconds)}"
    return f"{execution.name} {ENDED_WORDS[execution.status]}{took}"


def _all_ended_words(ended: list[str]) -> str:
    worked = ended.count(WORKED)
    if worked == len(ended):
        return f"All {len(ended)} executions worked"
    return f"{len(ended)} executions ended: {worked} worked, {len(ended) - worked} didn't"


def check_running(core: Any, seen: Seen, state: dict[str, Any]) -> Checked:
    """
    Whether the executions waited for have ended. One no longer among the newest listed is asked for by itself.
    """
    listed = {each.arn: each for each in (seen.looks[-1][1] if seen.looks else [])}
    waiting, ended = [], list(state["ended"])
    last: Execution | None = None
    for arn in state["waiting"]:
        execution = listed.get(arn) or core.execution_status(arn)
        if execution.status in ENDED:
            ended.append(execution.status)
            last = execution
        else:
            waiting.append(arn)
    now = {"waiting": waiting, "ended": ended}
    if waiting:
        return Checked(now, f"{len(waiting)} of {len(waiting) + len(ended)} still running" if len(waiting) + len(ended) > 1
                       else "Still running")
    says = _ended_words(last) if len(ended) == 1 and last else _all_ended_words(ended)
    return Checked(now, says, is_done=True, is_bad=any(status != WORKED for status in ended))


def check_next(_core: Any, seen: Seen, state: dict[str, Any]) -> Checked:
    """
    Whether an execution ended since it was asked for: the first that did.
    """
    since = datetime.fromisoformat(state["since"])
    executions: list[Execution] = seen.looks[-1][1] if seen.looks else []
    ended = [each for each in executions if each.status in ENDED and each.stop is not None and each.stop > since]
    if not ended:
        running = sum(each.status == RUNNING for each in executions)
        return Checked(state, f"{running} running now" if running else "None running now")
    first = min(ended, key=lambda each: each.stop)
    return Checked(state, _ended_words(first), is_done=True, is_bad=first.status != WORKED)


WAITS = (WaitKind("running", "everything running now has finished", _begin_running, check_running),
         WaitKind("next", "the next execution ends", _begin_next, check_next),
         WaitKind("execution", "an execution finishes", _begin_one, check_running, needs_about=True))


def make_kind() -> WatchKind:
    """
    Step Functions state machines, as Watch reads them.
    """
    return WatchKind(key="state machine", service="stepfunctions", title="Step Functions state machine", find=_find,
                     metrics=_metrics, page=machine_page,
                     pages=("stepfunctions/@machine", "stepfunctions/state_machine"), judge=judge, look=_look, dig=_dig,
                     logs=_log_groups, waits=WAITS)
