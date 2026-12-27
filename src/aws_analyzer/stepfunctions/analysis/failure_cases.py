"""
Why a state machine's executions fail, pure, for the Failures tab of its page in the browser: each kind of failure as
a case to work through (where it stopped, the error, when it happened, what changed just before, what to do first,
the Retry rule to paste when one would help, the executions behind it and the commands that redrive them, never run
here), what was deployed over the window, and a verdict that names the case to start with.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from ..._kit.days import last_days
from ..._kit.fmt import _plural, human_age
from ..models import Execution, FailureGroup, FailureReport
from .express import logging_gaps
from .failures import can_redrive
from .findings import redrive_command
from .machine_overview import MachineVerdict
from .retries import RetryAdvice, retry_advice
from .suspects import ChangeVerdict, change_text, change_verdict, gap_text

RECENT = timedelta(hours=24)
_TIMEOUT = "States.Timeout"
_ABORTED = "aborted"
_UNKNOWN_STATE = "(unknown state)"
_INPUT_MATTERS = ("permanent", "unknown")


@dataclass
class FailedExecution:
    """
    One execution behind a case: its name and ARN, how it ended, when it started, how long it took, and the command
    that redrives it ('' when it can't be any more).
    """

    name: str
    arn: str
    status: str
    start: datetime | None
    seconds: float | None
    redrive: str


@dataclass
class ChangeMark:
    """
    Something that changed over the window, to mark on the chart: when, what in a few words, 'function' or
    'definition', its name, and the key of the case that began just after it ('' when none did).
    """

    when: datetime
    words: str
    kind: str
    name: str
    suspect_of: str = ""


@dataclass
class FailureCase:
    """
    One kind of failure as the tab lists it: its key, the state and error, a title, the error's cause, how many
    executions and their share of the failures read, when each started (newest first), whether one failed in the last
    day, what to do step by step, the Retry rule to paste, the
    Lambda function it stopped in with the newest run's request ID, and the executions behind it, newest first.
    """

    key: str
    state: str
    error: str
    title: str
    cause: str
    count: int
    share: float
    times: list[datetime]
    is_recent: bool
    steps: list[str] = field(default_factory=list)
    retry_rule: str = ""
    function: str = ""
    request_id: str = ""
    executions: list[FailedExecution] = field(default_factory=list)


def case_key(group: FailureGroup) -> str:
    """
    What names a kind of failure in an address: 'LoadOrders|KeyError'.
    """
    return f"{group.state}|{group.error}"


def _title(group: FailureGroup) -> str:
    is_placed = group.state != _UNKNOWN_STATE
    if group.error == _ABORTED:
        return f"Aborted at {group.state}" if is_placed else "Aborted"
    if not is_placed:
        return f"Fails with {group.error}, at a state its history doesn't name"
    if group.error == _TIMEOUT:
        return f"{group.state} was still running when time ran out"
    return f"{group.state} fails with {group.error}"


def _retry_steps(advice: RetryAdvice) -> list[str]:
    """
    What to do about the error itself, by its kind.
    """
    group, has_rule = advice.group, advice.rule is not None
    if group.error == _ABORTED:
        return ["Nothing broke: a person or another program stopped it (StopExecution). Open the newest to see how "
                "far it got."]
    if advice.kind == "transient":
        first = (f"Give {group.state}'s Retry more tries, further apart: it ran out while the service was still busy."
                 if has_rule else
                 f"Add a Retry to {group.state}: throttles and service errors pass in seconds, and it has none for this.")
        return [first, "If it keeps happening, raise the limit it's throttled on."]
    if advice.kind == "permanent":
        steps = ["Fix the cause: it fails the same way every time it's given the same input, so a Retry won't help."]
        if has_rule:
            steps.append(f"Take this error out of {group.state}'s Retry: repeating it only costs time and transitions.")
        return steps
    if advice.kind == "memory":
        return [f"Give {group.function or group.state} more memory, or have it read less at a time: it runs out the "
                "same way on every try."]
    if advice.kind == "timeout":
        limit = f" ({advice.state.timeout:,} s now)" if advice.state is not None and advice.state.timeout else ""
        return [f"Find why it's slow before you retry it: a Retry runs it again for as long. If the time is needed, "
                f"raise its TimeoutSeconds{limit}."]
    return ["Open the newest execution to see what the state was given: the error's name doesn't say what went wrong."]


def _change_step(verdict: ChangeVerdict | None, machine: str, kind: str) -> list[str]:
    """
    What changed around the failures, when it says where to look.
    """
    if verdict is None:
        return []
    if verdict.before is not None:
        gap = gap_text(verdict.first - verdict.before.when)
        earlier = "" if verdict.exact else " They may have begun earlier than the window shows."
        return [f"Check the change first: {change_text(verdict.before, machine)} {gap} before the first of these "
                f"failures. That's timing, not proof.{earlier}"]
    if verdict.after is not None:
        return [f"{change_text(verdict.after, machine)} after they began, and it went on failing: that change didn't "
                "fix it."]
    if verdict.exact and verdict.known and kind in _INPUT_MATTERS:
        return ["Look at what it was given, or a service it calls: nothing it depends on changed in the 2 days "
                "before it began."]
    return []


def _failed_execution(execution: Execution, now: datetime, *, express: bool) -> FailedExecution:
    redrive = redrive_command(execution.arn) if can_redrive(execution, now, express=express) else ""
    return FailedExecution(execution.name, execution.arn, execution.status, execution.start, execution.seconds, redrive)


def _redrive_step(executions: list[FailedExecution]) -> list[str]:
    count = sum(1 for execution in executions if execution.redrive)
    if not count:
        return []
    which = "it: it starts again" if count == 1 == len(executions) else \
        f"the {_plural(count, 'execution')} that still can be: each starts again"
    return [f"Once that's sorted out, redrive {which} from the state it stopped at."]


def _case(report: FailureReport, group: FailureGroup, total: int, now: datetime) -> FailureCase:
    machine = report.machine
    advice = retry_advice(machine, group)
    executions = [_failed_execution(execution, now, express=machine.is_express) for execution in group.executions]
    times = [execution.start for execution in group.executions if execution.start is not None]
    is_aborted = group.error == _ABORTED
    changed = [] if is_aborted else _change_step(change_verdict(report, group), machine.name, advice.kind)
    steps = changed + _retry_steps(advice) + _redrive_step(executions)
    return FailureCase(
        key=case_key(group), state=group.state, error=group.error, title=_title(group), cause=group.cause,
        count=group.count, share=group.count / total if total else 0.0, times=times,
        is_recent=bool(times) and now - max(times) < RECENT, steps=steps,
        retry_rule=json.dumps(advice.suggested, indent=2) if advice.suggested is not None else "",
        function=group.function, request_id=group.request_id, executions=executions,
    )


def failure_cases(report: FailureReport, now: datetime) -> list[FailureCase]:
    """
    Each kind of failure as a case: the ones that happened in the last day first, then the most common.
    """
    total = sum(group.count for group in report.groups)
    cases = [_case(report, group, total, now) for group in report.groups]
    return sorted(cases, key=lambda case: (not case.is_recent, -case.count))


def window_changes(report: FailureReport) -> list[ChangeMark]:
    """
    What was deployed or updated over the window, oldest first, each with the case that began just after it.
    """
    suspects: dict[tuple[datetime, str], str] = {}
    for group in report.groups:
        verdict = change_verdict(report, group)
        if verdict is not None and verdict.before is not None:
            suspects.setdefault((verdict.before.when, verdict.before.name), case_key(group))
    return [ChangeMark(change.when, change_text(change, report.machine.name), change.kind, change.name,
                       suspects.get((change.when, change.name), ""))
            for change in report.changes if change.when >= report.since
            and (report.until is None or change.when < report.until)]


def unsuccessful_of(report: FailureReport) -> int:
    """
    How many executions didn't succeed over the window: CloudWatch's count (whole UTC days), or the ones read when it
    counts fewer or couldn't be read.
    """
    counted = report.numbers.unsuccessful if report.numbers is not None else 0
    return max(counted, len(report.failed))


def _no_cases_verdict(report: FailureReport, window: str) -> MachineVerdict:
    numbers = report.numbers
    if numbers is None:
        return MachineVerdict(f"No execution failed in {window}", "", "ok")
    if not numbers.started:
        return MachineVerdict(f"No execution failed in {window}", "None started either.", "")
    if numbers.unsuccessful:
        return MachineVerdict(f"{_plural(numbers.unsuccessful, 'execution')} didn't succeed in {window}, but none left "
                              "a record", "CloudWatch counts them, and nothing says where they stopped.", "warn")
    return MachineVerdict(f"No execution failed in {window}",
                          f"CloudWatch counts {_plural(numbers.started, 'execution')} started.", "ok")


def _share_words(count: int, read: int, unsuccessful: int) -> str:
    which = " read" if unsuccessful > read else ""
    if read == 1:
        return f"the only failure{which}"
    if count == read:
        return f"all {read:,} failures{which}"
    return f"{count:,} of the {read:,} failures{which}" if which else f"{count:,} of {read:,} failures"


def _count_words(cases: list[FailureCase], read: int, unsuccessful: int, window: str, now: datetime) -> str:
    newest = max((time for case in cases for time in case.times), default=None)
    ago = f", the newest {human_age(newest, now)}" if newest is not None else ""
    said = f"{_plural(unsuccessful, 'execution')} didn't succeed in {window}"
    causes = _plural(len(cases), "cause")
    if unsuccessful > read:
        return f"{said}. The {read:,} read had {causes}{ago}."
    return f"{said}, from {causes}{ago}." if len(cases) > 1 else f"{said}{ago}."


def failures_verdict(report: FailureReport, cases: list[FailureCase], *, days: int, now: datetime,
                     until: date | None = None) -> MachineVerdict:
    """
    The case to start with over `days` days (up to `until`) in one sentence, how many causes and failures there are
    under it, and its tone: 'bad' when something failed in the last day, 'warn' when the failures are older, 'ok' when
    nothing failed.
    """
    window = last_days(days, until)
    if not cases:
        return _no_cases_verdict(report, window)
    first, read = cases[0], sum(case.count for case in cases)
    unsuccessful = unsuccessful_of(report)
    where = f" in {first.function}" if first.function else ""
    return MachineVerdict(f"{first.title}{where}: {_share_words(first.count, read, unsuccessful)}",
                          _count_words(cases, read, unsuccessful, window, now),
                          "bad" if any(case.is_recent for case in cases) else "warn")


def reading_notes(report: FailureReport) -> list[str]:
    """
    What the tab couldn't read or left out, each in a sentence.
    """
    notes = []
    if report.truncated:
        notes.append(f"Only the newest {_plural(report.read, 'failed execution')} were read, so older ones aren't "
                     "counted here. Pick fewer days to see every one in them.")
    if report.source == "logs":
        gaps = logging_gaps(report.machine)
        notes += [gaps] if gaps else []
    if report.change_errors:
        missing = ", ".join(f"{part} ({code})" for part, code in sorted(report.change_errors.items()))
        notes.append(f"What changed before these failures couldn't all be read: {missing}. Deploys need "
                     "lambda:GetFunction and lambda:ListVersionsByFunction; the definition's updates, "
                     "states:DescribeStateMachineForExecution.")
    return notes
