"""
How a Lambda function is watched: its calls, failed calls, turned-away calls and longest run, a minute at a time from
CloudWatch, and, while it's failing, its latest error lines, so the tile names the cause and whether it began with a
deploy.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote

from botocore.exceptions import ClientError

from ..._kit.errors import _error_code
from ..._kit.fmt import _duration, _plural, _utcnow
from ..._kit.text import _clip
from .failing import CLEAN_RUNS, is_failing, since_failure
from .kinds import NotFound, WatchKind
from .model import BAD, CHART_MINUTES, MINUTE, OK, QUIET, WARN, Chart, Found, Link, Metric, Reading, Seen
from .waits import Begun, Checked, WaitKind

RECENT_MINUTES = 10
JUST_NOW_MINUTES = 30
NEAR_TIMEOUT = 0.9
CAUSE_CHARS = 110
DEPLOY_WINDOW = timedelta(minutes=30)
MS = 1000
CALLS_TO_WAIT_FOR = (10, 50)
SETTLED_MINUTES = 2


def function_page(name: str, tab: str = "") -> str:
    """
    The address of a function's page, on one of its tabs.
    """
    return f"#/lambda_functions/@function/{quote(name, safe='')}{f'?tab={tab}' if tab else ''}"


def _find(core: Any, name: str) -> Found:
    try:
        function = core.function(name)
    except ClientError as exc:
        if _error_code(exc) == "ResourceNotFoundException":
            raise NotFound(f"There's no function {name} in that region.") from exc
        raise
    return Found(function.name, function.region or core.region or "", function)


def _metrics(found: Found) -> list[Metric]:
    whose = {"FunctionName": found.name}
    return [Metric("calls", "AWS/Lambda", "Invocations", whose, label="Calls"),
            Metric("failed", "AWS/Lambda", "Errors", whose, label="Failed calls", is_trouble=True),
            Metric("throttled", "AWS/Lambda", "Throttles", whose, label="Turned away", is_trouble=True),
            Metric("longest", "AWS/Lambda", "Duration", whose, "Maximum", label="Longest run", unit="ms")]


def _after_deploy(first: datetime, deployed: datetime | None) -> str:
    """
    ', which began 2 minutes after the last deploy', when the first error came soon after one.
    """
    if deployed is None or not timedelta(0) <= first - deployed <= DEPLOY_WINDOW:
        return ""
    minutes = max(1, round((first - deployed).total_seconds() / 60))
    return f". It began {_plural(minutes, 'minute')} after the last deploy"


def cause_words(causes: list[Any] | None, deployed: datetime | None) -> str:
    """
    The most frequent cause in a line ("KeyError: 'customer_id'. It began 2 minutes after the last deploy"), '' when
    the logs didn't say.
    """
    if not causes:
        return ""
    lead = causes[0]
    message = " ".join(lead.message.split())
    words = message if lead.kind in message else f"{lead.kind}: {message}".rstrip(": ")
    others = f" and {_plural(len(causes) - 1, 'other cause')}" if len(causes) > 1 else ""
    return f"{_clip(words, CAUSE_CHARS)}{others}{_after_deploy(lead.first, deployed)}"


def _failing(seen: Seen, name: str, chart: Chart) -> Reading:
    calls, failed = seen.total("calls", RECENT_MINUTES), seen.total("failed", RECENT_MINUTES)
    says = f"Failing: {failed:,.0f} of the last {_plural(round(calls), 'call')}"
    if failed >= calls:
        says = "Failing: the last call" if failed <= 1 else f"Failing: all of the last {failed:,.0f} calls"
    more = cause_words(seen.cause, seen.found.thing.last_modified) or f"in the last {RECENT_MINUTES} minutes"
    return Reading(BAD, says, more, chart, [Link("See the cause", function_page(name, "errors")),
                                            Link("See its runs", function_page(name, "logs"))])


def _slow(seen: Seen, name: str, chart: Chart) -> Reading | None:
    """
    A warning when a recent run came close to the timeout, where the next one may be stopped.
    """
    timeout = seen.found.thing.timeout
    longest = max(seen.values("longest", RECENT_MINUTES), default=0)
    if not timeout or longest < NEAR_TIMEOUT * timeout * MS:
        return None
    more = f"A run took {_duration(longest / MS)} of the {_duration(timeout)} it's allowed"
    return Reading(WARN, "Close to its timeout", more, chart,
                   [Link("See what's slow", function_page(name, "performance"))])


def judge(seen: Seen, name: str) -> Reading:
    """
    What a function's last minutes mean: failing, turned away, close to its timeout, a few failed, fine or quiet.
    """
    calls, failed = seen.values("calls"), seen.values("failed")
    chart = Chart("bars", seen.series.get("calls", []), "calls a minute, failed ones in red", failed)
    recent, wrong = sum(calls[-RECENT_MINUTES:]), sum(failed[-RECENT_MINUTES:])
    clean = since_failure(calls, failed)
    if is_failing(recent, wrong, clean):
        return _failing(seen, name, chart)
    throttled = seen.total("throttled", RECENT_MINUTES)
    if throttled:
        return Reading(WARN, f"{_plural(round(throttled), 'call')} turned away", "More arrived than it may run at once",
                       chart, [Link("See its limits", function_page(name, "settings"))])
    slow = _slow(seen, name, chart)
    if slow is not None:
        return slow
    if wrong and clean is not None and clean < CLEAN_RUNS:
        return Reading(WARN, f"{wrong:,.0f} of the last {_plural(round(recent), 'call')} failed",
                       "Watching whether it goes on", chart, [Link("See the cause", function_page(name, "errors"))])
    if not sum(calls):
        return Reading(QUIET, "Quiet", f"No calls in the last {CHART_MINUTES} minutes", chart)
    return Reading(OK, "Fine", _fine_words(sum(calls), failed, clean), chart)


def _fine_words(calls: float, failed: list[float], clean: int | None) -> str:
    """
    A calm function's line: that it just recovered while that's news, else its hour in numbers.
    """
    if sum(failed[-JUST_NOW_MINUTES:]):
        return f"Back to normal: the last {_plural(clean, 'call')} worked"
    wrong = f"{sum(failed):,.0f}" if sum(failed) else "none"
    return f"{_plural(round(calls), 'call')} in the last hour, {wrong} failed"


def _dig(core: Any, seen: Seen) -> Any:
    return core.recent_causes(seen.found.thing, minutes=CHART_MINUTES, until=seen.now)


def _begin_counting(_core: Any, _found: Found, _about: str) -> Begun:
    """
    Counts from the next whole minute, so no call from before the asking is among them.
    """
    this_minute = _utcnow().replace(second=0, microsecond=0)
    return Begun({"from": (this_minute + MINUTE).isoformat(), "worked": 0})


def _check_calls(seen: Seen, state: dict[str, Any], wanted: int) -> Checked:
    """
    Whether `wanted` calls in a row worked since it was asked for: over with the first that fails too, which is what
    someone who waits for good calls wants to know. A minute counts once it's SETTLED_MINUTES old, when CloudWatch has
    all of it. Minutes nobody read (the server was off for over an hour) start the count again.
    """
    if seen.series_from is None:
        return Checked(state, "Counting from now")
    start, worked = datetime.fromisoformat(state["from"]), float(state["worked"])
    if start < seen.series_from:
        start, worked = seen.series_from, 0.0
    settled = seen.now - (SETTLED_MINUTES + 1) * MINUTE
    wrong = seen.values("failed") or [0.0] * CHART_MINUTES
    for place, (calls, failed) in enumerate(zip(seen.values("calls"), wrong)):
        minute = seen.series_from + place * MINUTE
        if minute < start or minute > settled:
            continue
        worked += calls - failed
        if failed:
            says = f"{_plural(round(failed), 'call')} failed, {worked:,.0f} worked since you asked"
            return Checked(state, says, is_done=True, is_bad=True)
        start = minute + MINUTE
    now = {"from": start.isoformat(), "worked": worked}
    if worked >= wanted:
        return Checked(now, f"{worked:,.0f} calls in a row worked", is_done=True)
    return Checked(now, f"{worked:,.0f} of {wanted} so far, none failed" if worked else "None counted yet")


def _calls_wait(wanted: int) -> WaitKind:
    return WaitKind(f"worked_{wanted}", f"its next {wanted} calls have worked", _begin_counting,
                    lambda _core, seen, state: _check_calls(seen, state, wanted))


def make_kind() -> WatchKind:
    """
    Lambda functions, as Watch reads them.
    """
    return WatchKind(key="function", service="lambda_functions", title="Lambda function", find=_find,
                     metrics=_metrics, page=function_page, pages=("lambda_functions/@function",
                                                                  "lambda_functions/function_info"),
                     judge=judge, dig=_dig, logs=lambda found: [found.thing.log_group] if found.thing.log_group else [],
                     changed=lambda found: found.thing.last_modified,
                     waits=tuple(_calls_wait(wanted) for wanted in CALLS_TO_WAIT_FOR))
