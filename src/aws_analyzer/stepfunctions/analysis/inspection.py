"""
A state machine's executions and one execution inspected, pure, for the Executions tab of its page in the browser:
how the executions listed went (a verdict, a count per outcome, how long they take), and one execution read as the
page draws it (a verdict, each step it took with its tries, input and output, and the commands to run it again or
redrive it, never run here).
"""

from __future__ import annotations

import json
import shlex
import statistics
from dataclasses import dataclass, field
from datetime import date, datetime

from ..._kit.days import last_days
from ..._kit.fmt import _duration, _plural, human_age
from ..helpers import FAILED_STATUSES, STATUS_WORDS, console_url, loads, short_cause
from ..models import Attempt, Callee, Execution, ExecutionDetail, StepRun
from .callees import execution_callees
from .failures import REDRIVE_DAYS, can_redrive
from .findings import FAILURE_RATE_WARN, execution_findings, redrive_command
from .machine_overview import MachineVerdict

Finding = tuple[str, str]

DATA_MOST_CHARS = 64_000
STEPS_MOST = 400
INLINE_INPUT_MOST = 400
PERCENTILE = 0.95
STATUS_ORDER = ("FAILED", "TIMED_OUT", "ABORTED", "RUNNING", "PENDING_REDRIVE", "SUCCEEDED")


@dataclass
class StatusCount:
    """
    How many of the executions listed ended one way: the status, its words and the count.
    """

    status: str
    words: str
    count: int


@dataclass
class ExecutionsSummary:
    """
    The executions listed, at a glance: how many, a count per outcome (worst first, only the outcomes seen), how many
    didn't succeed, the median, 95th percentile and longest time of the ones that ended, the longest still running,
    and the newest that didn't succeed.
    """

    total: int
    counts: list[StatusCount]
    unsuccessful: int
    running: int
    median: float | None
    p95: float | None
    longest: float | None
    running_longest: float | None
    newest_failure: Execution | None


@dataclass
class StepAttempt:
    """
    One try of a task: its number, how it went ('ok', 'failed', 'timed out', 'running'), when it started (seconds
    after the execution started), how long it took, its error and cause in a line, and the Lambda run's request ID.
    """

    number: int
    outcome: str
    offset: float
    seconds: float | None
    error: str
    cause: str
    request_id: str


@dataclass
class StepDetail:
    """
    One step an execution took, as its panel on the page shows it: its place in the order entered, its state and
    type, how deep it sits (inside a Map or Parallel), how it went, when it was entered (seconds after the execution
    started) and how long it took, its tries, the Lambda function it called, its input and output (pretty JSON when
    they are JSON, cut at DATA_MOST_CHARS, `cut` saying so), the event it sent its Lambda function (`event`, whole, or
    '' when there's none or it's over DATA_MOST_CHARS), its error and cause, a Map's item count, and what it
    called (`calls`), by the names the history recorded.
    """

    index: int
    name: str
    type: str
    depth: int
    status: str
    offset: float
    seconds: float | None
    attempts: list[StepAttempt] = field(default_factory=list)
    function: str = ""
    request_id: str = ""
    input: str = ""
    output: str = ""
    cut: bool = False
    error: str = ""
    cause: str = ""
    items: int | None = None
    calls: list[Callee] = field(default_factory=list)
    event: str = ""


@dataclass
class ExecutionCommand:
    """
    A command to copy about one execution: what it does in a few words, when it's worth running, and the command.
    """

    label: str
    about: str
    command: str


def _ended_seconds(executions: list[Execution]) -> list[float]:
    return sorted(execution.seconds for execution in executions
                  if execution.seconds is not None and execution.status != "RUNNING")


def _percentile(sorted_values: list[float], share: float) -> float | None:
    if not sorted_values:
        return None
    rank = max(0, min(len(sorted_values) - 1, round(share * len(sorted_values)) - 1))
    return sorted_values[rank]


def _running_for(execution: Execution, now: datetime) -> float | None:
    if execution.status != "RUNNING" or execution.start is None:
        return None
    return max(0.0, (now - execution.start).total_seconds())


def executions_summary(executions: list[Execution], now: datetime) -> ExecutionsSummary:
    """
    The executions listed at a glance (see ExecutionsSummary): counts per outcome, and how long they take.
    """
    by_status: dict[str, int] = {}
    for execution in executions:
        by_status[execution.status] = by_status.get(execution.status, 0) + 1
    order = {status: place for place, status in enumerate(STATUS_ORDER)}
    counts = [StatusCount(status, STATUS_WORDS.get(status, status.lower()), count)
              for status, count in sorted(by_status.items(), key=lambda item: order.get(item[0], len(order)))]
    failed = [execution for execution in executions if execution.status in FAILED_STATUSES]
    ended = _ended_seconds(executions)
    running = [seconds for execution in executions if (seconds := _running_for(execution, now)) is not None]
    newest = max(failed, key=lambda execution: execution.start or now, default=None)
    return ExecutionsSummary(
        total=len(executions), counts=counts, unsuccessful=len(failed), running=len(running),
        median=statistics.median(ended) if ended else None, p95=_percentile(ended, PERCENTILE),
        longest=ended[-1] if ended else None, running_longest=max(running, default=None), newest_failure=newest,
    )


def _outcome_words(summary: ExecutionsSummary) -> str:
    failing = [count for count in summary.counts if count.status in FAILED_STATUSES]
    return ", ".join(f"{count.count:,} {count.words}" for count in failing)


def _time_words(summary: ExecutionsSummary) -> str:
    if summary.median is None:
        return ""
    slowest = f", the slowest {_duration(summary.longest)}" if summary.longest is not None else ""
    return f"Typically {_duration(summary.median)}{slowest}."


def executions_verdict(summary: ExecutionsSummary, *, days: int, truncated: bool, now: datetime,
                       until: date | None = None) -> MachineVerdict:
    """
    How the executions listed over `days` days (up to `until`) went, in one sentence, the facts under it and its tone:
    none started, some didn't succeed (bad when as many as FAILURE_RATE_WARN), or all succeeded.
    """
    window = f"in {last_days(days, until)}"
    which = f"the newest {summary.total:,}" if truncated else f"the {summary.total:,}"
    if not summary.total:
        return MachineVerdict(f"No execution started {window}.", "Pick a longer window to see older ones.", "")
    running = f" {_plural(summary.running, 'execution')} still running." if summary.running else ""
    if summary.unsuccessful:
        share = summary.unsuccessful / summary.total
        newest = summary.newest_failure
        when = f", the newest {human_age(newest.start, now)}" if newest is not None and newest.start else ""
        headline = f"{summary.unsuccessful:,} of {which} executions {window} didn't succeed{when}"
        detail = f"{_outcome_words(summary)}. {_time_words(summary)}{running}".replace(". .", ".").strip()
        return MachineVerdict(headline, detail, "bad" if share >= FAILURE_RATE_WARN else "warn")
    if summary.total == summary.running:
        started = f"Its one execution {window} is" if summary.total == 1 else f"All {summary.total:,} executions {window} are"
        return MachineVerdict(f"{started} still running",
                              f"The longest has run {_duration(summary.running_longest or 0)}.", "")
    if summary.total == 1:
        headline = f"Its one execution {window} succeeded"
    elif summary.running:
        headline = f"All {summary.total - summary.running:,} of {which} executions {window} that ended succeeded"
    else:
        headline = f"All of {which} executions {window} succeeded" if truncated else \
            f"All {summary.total:,} executions {window} succeeded"
    return MachineVerdict(headline, f"{_time_words(summary)}{running}".strip(), "ok")


def _at(moment: datetime | None, start: datetime | None) -> float:
    if moment is None or start is None:
        return 0.0
    return max(0.0, (moment - start).total_seconds())


def pretty_data(text: str, most: int = DATA_MOST_CHARS) -> tuple[str, bool]:
    """
    A step's or execution's input or output as it reads best: indented JSON, or the text as it came, cut at `most`
    characters (and whether it was).
    """
    if not text:
        return "", False
    value = loads(text)
    shown = json.dumps(value, indent=2, ensure_ascii=False) if value is not None or text.strip() == "null" else text
    if len(shown) <= most:
        return shown, False
    return shown[:most], True


def _attempt(number: int, attempt: Attempt, start: datetime | None) -> StepAttempt:
    seconds = (attempt.ended - attempt.scheduled).total_seconds() if attempt.ended else None
    return StepAttempt(number, attempt.outcome, _at(attempt.scheduled, start), seconds, attempt.error,
                       short_cause(attempt.cause), attempt.request_id)


def event_sent(step: StepRun) -> str:
    """
    The event a step sent its Lambda function, as indented JSON: the Payload of a lambda:invoke task, which its
    Parameters may have made out of the step's input, or the input itself for a task that names the function's ARN.
    '' when it called no function, or the event is too long to be whole here.
    """
    if not step.function:
        return ""
    if step.parameters:
        sent = loads(step.parameters)
        payload = sent.get("Payload", {}) if isinstance(sent, dict) else {}
        shown, is_cut = pretty_data(json.dumps(payload, ensure_ascii=False))
    else:
        shown, is_cut = pretty_data(step.input)
    return "" if is_cut else shown


def _step_detail(index: int, step: StepRun, detail: ExecutionDetail, start: datetime | None) -> StepDetail:
    shown_input, input_cut = pretty_data(step.input)
    shown_output, output_cut = pretty_data(step.output)
    attempts = [_attempt(number, attempt, start) for number, attempt in enumerate(step.attempts, 1)]
    return StepDetail(
        index=index, name=step.name, type=step.type, depth=step.depth, status=step.status,
        offset=_at(step.entered, start), seconds=step.seconds, attempts=attempts, function=step.function,
        request_id=step.request_id, input=shown_input, output=shown_output, cut=input_cut or output_cut,
        error=step.error, cause=short_cause(step.cause, width=600), items=step.items,
        calls=execution_callees(detail, step), event=event_sent(step),
    )


def step_details(detail: ExecutionDetail, most: int = STEPS_MOST) -> tuple[list[StepDetail], int]:
    """
    Each step the execution took, in the order entered (the first `most`), and how many were left out.
    """
    start = detail.execution.start or (detail.steps[0].entered if detail.steps else None)
    shown = [_step_detail(index, step, detail, start) for index, step in enumerate(detail.steps[:most])]
    return shown, max(0, len(detail.steps) - most)


def _current_step(detail: ExecutionDetail) -> StepRun | None:
    running = [step for step in detail.steps if step.status == "running"]
    return running[-1] if running else None


def _took(execution: Execution, now: datetime) -> str:
    seconds = execution.seconds if execution.seconds is not None else _running_for(execution, now)
    return _duration(seconds) if seconds is not None else "an unknown time"


def _failure_detail(detail: ExecutionDetail, step: StepRun, error: str) -> str:
    """
    The sentence under a failure's headline: the cause, and who raised it. A timeout is the execution's own
    TimeoutSeconds running out, so it says that rather than blame the step it was in.
    """
    execution = detail.execution
    if execution.status == "TIMED_OUT":
        doing = f" while {step.function} was running" if step.function else ""
        return f"The execution ran past its TimeoutSeconds{doing} ({error})."
    tries = f" on the last of {len(step.attempts)} tries" if len(step.attempts) > 1 else ""
    cause = short_cause(step.cause or execution.cause, width=300)
    called = f" {step.function} returned it{tries}." if step.function else (f" It came{tries}." if tries else "")
    return f"{cause or error}.{called}".replace("..", ".").strip()


def _failure_verdict(detail: ExecutionDetail, now: datetime) -> MachineVerdict:
    execution, step = detail.execution, detail.failed_step
    took = _took(execution, now)
    words = STATUS_WORDS.get(execution.status, execution.status.lower())
    if step is None:
        cause = short_cause(execution.cause) or execution.error or "no error was recorded"
        return MachineVerdict(f"{words.capitalize()} after {took}", cause, "bad")
    error = step.error or execution.error or words
    if execution.status == "TIMED_OUT":
        headline = f"Timed out after {took}, still in {step.name}"
    elif execution.status == "ABORTED":
        headline = f"Aborted after {took}, in {step.name}"
    else:
        headline = f"Failed at {step.name} after {took}: {error}"
    detail_words = _failure_detail(detail, step, error)
    return MachineVerdict(headline, detail_words, "warn" if execution.status == "ABORTED" else "bad")


def _slowest_step(detail: ExecutionDetail) -> StepRun | None:
    timed = [step for step in detail.steps if step.seconds is not None and step.depth == 0]
    return max(timed, key=lambda step: step.seconds or 0, default=None)


def execution_verdict(detail: ExecutionDetail, now: datetime) -> MachineVerdict:
    """
    How one execution went in one sentence, the facts under it and its tone: where it failed and why, where it's
    running now, or that it succeeded, with its slowest step and the tries it needed.
    """
    execution = detail.execution
    if execution.status in FAILED_STATUSES:
        return _failure_verdict(detail, now)
    if execution.status in ("RUNNING", "PENDING_REDRIVE"):
        current = _current_step(detail)
        where = f", now in {current.name}" if current is not None else ""
        so_far = f"{_plural(len(detail.steps), 'step')} so far." if detail.steps else "No step has started yet."
        return MachineVerdict(f"Running for {_took(execution, now)}{where}", so_far, "")
    retries = sum(step.retries for step in detail.steps)
    slowest = _slowest_step(detail)
    parts = []
    if slowest is not None and execution.seconds:
        share = (slowest.seconds or 0) / execution.seconds
        parts.append(f"{slowest.name} took most of it ({_duration(slowest.seconds or 0)}, {share:.0%})"
                     if share >= 0.5 else f"The slowest step was {slowest.name}, {_duration(slowest.seconds or 0)}")
    if retries:
        parts.append(f"{retries:,} {'retry' if retries == 1 else 'retries'} along the way")
    headline = f"Succeeded in {_took(execution, now)}, through {_plural(len(detail.steps), 'step')}"
    return MachineVerdict(headline, ". ".join(parts) + ("." if parts else ""), "warn" if retries else "ok")


def _input_argument(execution: Execution) -> tuple[str, str]:
    """
    How a command passes the execution's input: inline when it's short, else as a file saved beside it.
    """
    if not execution.input:
        return "", ""
    compact = execution.input
    value = loads(execution.input)
    if value is not None:
        compact = json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    if len(compact) <= INLINE_INPUT_MOST:
        return f" --input {shlex.quote(compact)}", ""
    return " --input file://input.json", " Save its input as input.json first (the Input tab's Copy)."


def execution_commands(detail: ExecutionDetail, machine_arn: str, now: datetime) -> list[ExecutionCommand]:
    """
    The commands worth copying about one execution, none of them run here: redrive it when it still can be, start it
    again with the same input, and read its history or description with the AWS CLI.
    """
    execution = detail.execution
    express = detail.machine is not None and detail.machine.is_express
    found: list[ExecutionCommand] = []
    if can_redrive(execution, now, express=express):
        found.append(ExecutionCommand(
            "Redrive it", f"Starts it again from the state that failed, keeping the steps that succeeded; possible "
                          f"for {REDRIVE_DAYS} days after it stopped. Fix the cause first.",
            redrive_command(execution.arn)))
    argument, note = _input_argument(execution)
    found.append(ExecutionCommand(
        "Start it again", f"A new execution from the start, with the same input.{note}",
        f"aws stepfunctions start-execution --state-machine-arn {machine_arn}{argument}"))
    if not express:
        found.append(ExecutionCommand(
            "Read its history", "Every event, with each step's input and output.",
            f"aws stepfunctions get-execution-history --execution-arn {execution.arn} --output json"))
        found.append(ExecutionCommand(
            "Describe it", "Its status, input, output, error and cause.",
            f"aws stepfunctions describe-execution --execution-arn {execution.arn}"))
    return found


def execution_console(detail: ExecutionDetail) -> str:
    """
    The execution's page in the Step Functions console.
    """
    return console_url(detail.execution.arn, started=detail.execution.start)


def execution_notes(detail: ExecutionDetail, now: datetime) -> list[Finding]:
    """
    execution_findings without what the verdict already says: for a failed execution whose failing step is known,
    its first finding is that step and its error, which execution_verdict puts first.
    """
    found = execution_findings(detail, now)
    says_the_failure = detail.execution.failed and detail.failed_step is not None and found
    return found[1:] if says_the_failure else found
