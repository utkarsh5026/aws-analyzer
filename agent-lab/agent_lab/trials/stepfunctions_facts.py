"""
Step Functions' facts for a trial: every state machine in the region with its numbers from CloudWatch, then a closer look
at the few that make the best questions (failing, throttled, waiting for ever, busiest, and one nobody starts): how each
is built, where and why its executions fail, the Lambda run behind the newest failure, what its input lacked, and what's
running now. Read straight from StepFunctionsAnalyzer, not through the agent's tools, so a tool that summarizes something
wrongly shows up as a wrong answer. Of an execution's input only the names of fields are kept, never a value.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from botocore.exceptions import BotoCoreError, ClientError

from aws_analyzer._kit.errors import _error_name, _Hint
from aws_analyzer._kit.fmt import _duration, _plural, human_money
from aws_analyzer.agent.results import hide_secrets, share_pct
from aws_analyzer.agent.toolkits.lambda_tools import code_locations
from aws_analyzer.agent.toolkits.stepfunctions_tools import _sfn_module

from .facts import ABOUT_ALL, NAMES_LISTED, Fact, FactSheet, Subject, Tell, listed, minute, say_nothing

if TYPE_CHECKING:
    from aws_analyzer.stepfunctions import (Execution, FailureGroup, FailureReport, MachineNumbers,
                                            Overview, StateDef, StateMachine, StepFunctionsAnalyzer)

WORKFLOWS = Subject("state machine", "state machines", "the whole region", "region.machines",
                    "Asks why its executions fail, at which state, or what one that's still running is waiting for, the "
                    "way someone who has just noticed it would.")
LOOKED_AT = 8
DAYS = 7
FAILURES_READ = 50
RUNNING_READ = 100
_CAUSES = 4
_WARNINGS = 4
_STATES_SHOWN = 30
_FIELDS_SHOWN = 5
_CAUSE_SHOWN = 200
_COUNTED = f"By CloudWatch, over the last {DAYS} UTC days, today included"
_READS = (ClientError, BotoCoreError, _Hint)


@dataclass
class _Found:
    """
    What was read about one state machine: its facts, the names inside it a question may use (its states, functions,
    errors and executions), and what couldn't be read.
    """

    facts: list[Fact] = field(default_factory=list)
    parts: set[str] = field(default_factory=set)
    problems: list[str] = field(default_factory=list)

    def add(self, machine: StateMachine, reads: Iterable[tuple[str, Callable[[], _Found]]]) -> _Found:
        """
        Adds what each read finds, one that fails becoming a problem, so it never takes the others with it.
        """
        for what, read in reads:
            try:
                found = read()
            except _READS as exc:
                self.problems.append(f"{machine.name}'s {what}: {_why(exc)}")
                continue
            self.facts += found.facts
            self.parts |= found.parts
            self.problems += found.problems
        return self


def _why(exc: Exception) -> str:
    return _error_name(exc) if isinstance(exc, (ClientError, BotoCoreError)) else str(exc)


def _fact(machine: StateMachine, key: str, says: str, *, moves: bool = False) -> Fact:
    return Fact(f"{machine.name}.{key}", machine.name, says, moves)


def _took(seconds: float) -> str:
    """
    A run time, exactly and then as people say it: '10,800 seconds (3h 00m)'.
    """
    exact = f"{seconds:,.2f}".rstrip("0").rstrip(".") + " seconds"
    return exact if seconds < 60 else f"{exact} ({_duration(seconds)})"


# ================================================================ the region


def _failed_words(numbers: MachineNumbers) -> str:
    share = share_pct(numbers.unsuccessful, numbers.succeeded + numbers.unsuccessful) or 0
    return f"{numbers.unsuccessful:,} of {numbers.started:,} executions didn't succeed ({share}%)"


def _region_fact(key: str, rows: list[str], some: str, none: str, *, moves: bool = False) -> Fact:
    """
    A fact that lists the state machines something is so of, or says there are none.
    """
    return Fact(f"region.{key}", ABOUT_ALL, f"{some}: {listed(rows)}." if rows else none, moves)


def _count_facts(overview: Overview, prices: dict[str, float]) -> list[Fact]:
    """
    What CloudWatch counted for the region's state machines, each ranking worked out from all of them.
    """
    counted = [(each, overview.numbers[each.arn]) for each in overview.machines if each.arn in overview.numbers]
    if len(counted) < len(overview.machines):
        return []
    started = sum(numbers.started for _, numbers in counted)
    failed = sum(numbers.unsuccessful for _, numbers in counted)
    failing = sorted((pair for pair in counted if pair[1].unsuccessful), key=lambda pair: -pair[1].unsuccessful)
    by_share = sorted(failing, key=lambda pair: -pair[1].failure_rate)
    ran = sorted((pair for pair in counted if pair[1].started), key=lambda pair: -pair[1].started)
    facts = [
        Fact("region.totals_7d", ABOUT_ALL, f"{_COUNTED}, {started:,} executions started and {failed:,} failed, timed out "
                                            "or were aborted, over all the state machines.", moves=True),
        _region_fact("failed_7d", [f"{each.name}: {_failed_words(numbers)}" for each, numbers in failing],
                     f"{_COUNTED}, executions that failed, timed out or were aborted, most first",
                     f"{_COUNTED}, every execution that finished succeeded.", moves=True),
        _region_fact("busiest_7d", [f"{each.name} ({_plural(numbers.started, 'execution')})" for each, numbers in ran],
                     f"{_COUNTED}, started most often first", f"{_COUNTED}, no state machine was started.", moves=True),
        _region_fact("not_started_7d", [each.name for each, numbers in counted if not numbers.started],
                     f"{_COUNTED}, not started at all", f"{_COUNTED}, every state machine was started at least once.",
                     moves=True),
        _region_fact("throttled_7d", [f"{each.name} ({numbers.throttled:,})" for each, numbers in counted
                                      if numbers.throttled],
                     f"{_COUNTED}, starts turned away by throttling", f"{_COUNTED}, no start was throttled.", moves=True)]
    if len(by_share) > 1:
        rows = [f"{each.name} ({share_pct(numbers.unsuccessful, numbers.succeeded + numbers.unsuccessful)}%)"
                for each, numbers in by_share]
        facts.append(Fact("region.failing_share_7d", ABOUT_ALL, f"{_COUNTED}, the share of finished executions that "
                                                                f"didn't succeed, largest first: {listed(rows)}.", moves=True))
    return [*facts, *_cost_facts(counted, prices)]


def _cost_facts(counted: list[tuple[StateMachine, MachineNumbers]], prices: dict[str, float]) -> list[Fact]:
    """
    What the state machines cost, compared. Nothing when a definition couldn't be read: its states are what's billed.
    """
    if any("describe" in machine.errors for machine, _ in counted):
        return []
    costs = [(each.name, _sfn_module().monthly_cost(each, numbers, prices)) for each, numbers in counted]
    known = sorted(((name, cost) for name, cost in costs if cost), key=lambda pair: -pair[1])
    if not known:
        return []
    rows = [f"{name} ({human_money(cost)})" for name, cost in known]
    return [Fact("region.costs", ABOUT_ALL, f"What each state machine costs a month at this pace, estimated, dearest "
                                            f"first: {listed(rows)}.", moves=True)]


def _definition_comparisons(machines: list[StateMachine]) -> list[Fact]:
    """
    What the region's definitions have in common, compared. Nothing when one couldn't be read: a list that leaves one out
    would mark a right answer wrong.
    """
    if any("describe" in machine.errors for machine in machines):
        return []
    sfn = _sfn_module()
    express = [each.name for each in machines if each.is_express]
    unretried = [each.name for each in machines if sfn.unretried_lambda_states(each)]
    waiting = [each.name for each in machines if sfn.unbounded_waits(each)]
    dark = [each.name for each in machines if not each.has_executions]
    callers: dict[str, list[str]] = {}
    for machine in machines:
        for function in machine.functions:
            callers.setdefault(function, []).append(machine.name)
    shared = [f"{function} (by {' and '.join(names)})" for function, names in sorted(callers.items()) if len(names) > 1]
    return [
        _region_fact("express", express, "Express workflows", "Every state machine is a Standard workflow."),
        _region_fact("no_retry", unretried, "Calling a Lambda function with no Retry for Lambda's own errors",
                     "Every state that calls a Lambda function retries Lambda's own errors."),
        _region_fact("waits_for_ever", waiting, "Waiting for a callback with no timeout or heartbeat",
                     "No state waits for a callback without a timeout or heartbeat."),
        _region_fact("no_record", dark, "Express with logging off, so executions leave no record",
                     "Every state machine's executions leave a record that can be read."),
        _region_fact("shared_functions", shared, "Lambda functions more than one state machine calls",
                     "No Lambda function is called by more than one state machine.")]


def _region_facts(overview: Overview, prices: dict[str, float]) -> list[Fact]:
    names = sorted(machine.name for machine in overview.machines)
    return [Fact("region.machines", ABOUT_ALL, f"{overview.region} has {_plural(len(names), 'state machine')}: "
                                                f"{', '.join(names[:NAMES_LISTED])}."),
            *_count_facts(overview, prices), *_definition_comparisons(overview.machines)]


def _worth_a_look(overview: Overview, most: int) -> list[StateMachine]:
    """
    The state machines that make the best questions: up to half in trouble (the largest share of failures first), one
    that can wait for ever, one nobody starts, then the busiest.
    """
    numbers = overview.numbers
    described = [each for each in overview.machines if "describe" not in each.errors]

    def trouble(machine: StateMachine) -> tuple[float, int]:
        found = numbers.get(machine.arn)
        return (found.failure_rate, found.throttled) if found else (0.0, 0)

    troubled = sorted((each for each in described if any(trouble(each))), key=trouble, reverse=True)
    waiting = [each for each in described if _sfn_module().unbounded_waits(each)]
    idle = [each for each in described if each.arn in numbers and not numbers[each.arn].started]
    busiest = sorted(described, key=lambda each: -(numbers[each.arn].started if each.arn in numbers else 0))
    picked = {each.arn: each for each in [*troubled[:most - most // 2], *waiting[:1], *idle[:1], *busiest]}
    return list(picked.values())[:most]


# ================================================================ how one is built


def _state_words(state: StateDef) -> str:
    """
    A state as the list of them says it: 'ResizeImage (Task, calls the Lambda function resize-image, inside ProcessItems)'.
    """
    does = _sfn_module().resource_label(state)
    said = [state.type]
    if state.function:
        said.append(f"calls the Lambda function {state.function}")
    elif does and does != state.type:
        said.append(f"calls {does}")
    if state.depth:
        said.append(f"inside {state.path.rsplit(' > ', 1)[0]}")
    return f"{state.name} ({', '.join(said)})"


def _logging_words(machine: StateMachine) -> str:
    if machine.log_level == "OFF":
        return f"{machine.name} has logging off."
    data = "with" if machine.log_data else "without"
    return f"{machine.name} logs at level {machine.log_level}, {data} its executions' data."


def _definition_facts(machine: StateMachine) -> list[Fact]:
    """
    What a state machine is made of and what its definition leaves out.
    """
    sfn, name, states = _sfn_module(), machine.name, machine.states
    more = f" and {len(states) - _STATES_SHOWN} more" if len(states) > _STATES_SHOWN else ""
    facts = [_fact(machine, "type", f"{name} is {'an Express' if machine.is_express else 'a Standard'} workflow."),
             _fact(machine, "logging", _logging_words(machine)),
             _fact(machine, "states", f"{name} starts at {machine.start_at} and has {_plural(len(states), 'state')}: "
                                      f"{', '.join(_state_words(state) for state in states[:_STATES_SHOWN])}{more}.")]
    if machine.created:
        facts.append(_fact(machine, "created", f"{name} was made at {minute(machine.created)}."))
    if machine.functions:
        unretried = [state.name for state in sfn.unretried_lambda_states(machine)]
        facts.append(_fact(machine, "no_retry", (
            f"States of {name} that call a Lambda function with no Retry for Lambda's own errors: {listed(unretried)}."
            if unretried else f"Every state of {name} that calls a Lambda function retries Lambda's own errors.")))
    waits = [state.name for state in sfn.unbounded_waits(machine)]
    if waits:
        facts.append(_fact(machine, "waits", f"States of {name} that wait for a callback with no timeout or heartbeat, so an "
                                             f"execution can wait there for up to a year: {listed(waits)}."))
    return facts


def _number_facts(machine: StateMachine, numbers: MachineNumbers, prices: dict[str, float]) -> list[Fact]:
    """
    CloudWatch's counts for one state machine, its average run time and its cost.
    """
    if not numbers.started:
        return [_fact(machine, "runs_7d", f"{_COUNTED}, {machine.name} wasn't started.", moves=True)]
    facts = [_fact(machine, "runs_7d", (
        f"{_COUNTED}, {machine.name}: {numbers.started:,} executions started, {numbers.succeeded:,} succeeded, "
        f"{numbers.failed:,} failed, {numbers.timed_out:,} timed out, {numbers.aborted:,} were aborted; "
        f"{_failed_words(numbers)}."), moves=True)]
    if numbers.avg_ms is not None:
        facts.append(_fact(machine, "run_time", f"{_COUNTED}, an execution of {machine.name} took "
                                                f"{_took(numbers.avg_ms / 1000)} on average.", moves=True))
    cost = _sfn_module().monthly_cost(machine, numbers, prices)
    if cost is not None:
        facts.append(_fact(machine, "cost", f"{machine.name} costs an estimated {human_money(cost)} a month.",
                           moves=True))
    return facts


def _warning_facts(core: StepFunctionsAnalyzer, machine: StateMachine, numbers: MachineNumbers | None) -> _Found:
    """
    What the analyzer warns about, once the limits of what the state machine calls are read too.
    """
    sfn = _sfn_module()
    core.read_connections(machine)
    warnings = [text for level, text in sfn.machine_findings(machine, numbers) if level == "warn"]
    return _Found([_fact(machine, f"warning_{number}", f"A warning about {machine.name}: {hide_secrets(text)}", moves=True)
                   for number, text in enumerate(warnings[:_WARNINGS], 1)],
                  problems=[f"what {machine.name} calls ({section}): {code}" for section, code in machine.errors.items()])


# ================================================================ why its executions fail


def _cause_facts(report: FailureReport, group: FailureGroup, number: int) -> list[Fact]:
    """
    One group of failures: where they stopped, the error, how many, when, what changed just before, and whether a Retry
    would have saved them.
    """
    sfn, machine = _sfn_module(), report.machine
    grouped = sum(each.count for each in report.groups)
    where = f" (the Lambda function {group.function})" if group.function else ""
    said = f", \"{hide_secrets(sfn.short_cause(group.cause, _CAUSE_SHOWN))}\"" if group.cause else ""
    newest = (f"; the newest is {group.newest.name}, started at {minute(group.newest.start)}"
              if group.newest is not None and group.newest.start else "")
    facts = [_fact(machine, f"cause_{number}", (
        f"Cause {number} of {machine.name}'s failures in the last {DAYS} days: {_plural(group.count, 'execution')} "
        f"({share_pct(group.count, grouped)}% of those read) stopped at {group.state}{where} with {group.error}{said}"
        f"{newest}."), moves=True)]
    advice = sfn.retry_advice(machine, group)
    facts.append(_fact(machine, f"cause_{number}_retry", f"Would a Retry have saved the executions of {machine.name} that "
                                                         f"failed at {group.state} with {group.error}? {advice.verdict}."))
    verdict = sfn.change_verdict(report, group)
    if verdict is not None and verdict.before is not None and verdict.exact:
        change = verdict.before
        facts.append(_fact(machine, f"cause_{number}_change", (
            f"The first of {machine.name}'s failures at {group.state} with {group.error} started at "
            f"{minute(verdict.first)}, soon after a change: {sfn.change_text(change, machine.name)} at "
            f"{minute(change.when)}.")))
    return facts


def _lambda_run_facts(core: StepFunctionsAnalyzer, machine: StateMachine, failed: Execution) -> _Found:
    """
    The Lambda run that broke an execution: what it raised, and the line of code its traceback ends at.
    """
    detail = core.execution(failed.arn, started=failed.start)
    run, step = detail.lambda_run, detail.failed_step
    if run is None or step is None or not run.error:
        return _Found()
    frames = code_locations("\n".join(event.message for event in run.events))
    where = f", raised at {frames[-1]['file']} line {frames[-1]['line']}" if frames else ""
    memory = (f"; it used {run.report.max_memory:,} MB of its {run.report.memory:,} MB of memory" if run.report else "")
    return _Found([_fact(machine, "behind_newest", (
        f"{failed.name} of {machine.name} was broken by a run of the Lambda function {step.function} in its state "
        f"{step.name}, whose log says: \"{hide_secrets(run.error[1])}\"{where}{memory}."))])


def _missing_facts(core: StepFunctionsAnalyzer, machine: StateMachine, failed: Execution) -> _Found:
    """
    The fields a failed execution's input lacked beside the newest that succeeded before it, by name. Nothing when none
    did: there's no execution to compare it with.
    """
    try:
        compared = core.compare(failed.arn, machine=machine.arn)
    except _Hint:
        return _Found()
    lacking = [each.path for each in compared.inputs if each.kind == "missing"]
    if not lacking:
        return _Found()
    return _Found([_fact(machine, "input_lacks", (
        f"The input of {failed.name}, an execution of {machine.name} that failed, has no {listed(lacking[:_FIELDS_SHOWN])}, "
        f"which {compared.other.execution.name}'s, that succeeded, had."))], {compared.other.execution.name})


def _failure_facts(core: StepFunctionsAnalyzer, machine: StateMachine, numbers: MachineNumbers | None) -> _Found:
    """
    Why a state machine's executions fail, grouped, then the newest failure of the biggest group from the inside.
    """
    report = core.failures(machine.arn, since=f"{DAYS}d", limit=FAILURES_READ)
    counted = f"; CloudWatch, by UTC day, counts {numbers.unsuccessful:,}" if numbers else ""
    kept = "log" if machine.is_express else "list of executions"
    held = f"at least {report.read:,}" if report.truncated else f"{report.read:,}"
    found = _Found([_fact(machine, "failed_7d", (
        f"{machine.name}'s {kept} for the last {DAYS} days, to the minute, holds {held} that failed, timed out or were "
        f"aborted{counted}."), moves=True)])
    for number, group in enumerate(report.groups[:_CAUSES], 1):
        found.facts += _cause_facts(report, group, number)
        found.parts |= {group.state, group.error, *(each.name for each in group.executions)}
    newest = report.groups[0].newest if report.groups else None
    if newest is None:
        return found
    inside: list[tuple[str, Callable[[], _Found]]] = [
        ("newest failure's Lambda run", lambda: _lambda_run_facts(core, machine, newest))]
    if not machine.is_express:
        inside.append(("newest failure beside a success", lambda: _missing_facts(core, machine, newest)))
    return found.add(machine, inside)


# ================================================================ its executions


def _running_facts(core: StepFunctionsAnalyzer, machine: StateMachine) -> _Found:
    """
    The executions running now, however long ago they started, and where the oldest one is.
    """
    if machine.is_express:
        return _Found()
    page = core.executions(machine.arn, status="running", since=None, limit=RUNNING_READ)
    if not page.executions:
        return _Found([_fact(machine, "running", f"No execution of {machine.name} is running now.", moves=True)])
    if page.truncated:
        return _Found([_fact(machine, "running", f"More than {RUNNING_READ} executions of {machine.name} are running now.",
                             moves=True)])
    oldest = page.executions[-1]
    steps = core.execution(oldest.arn, logs=False).steps
    waiting = [step for step in steps if step.status == "running"] or steps
    at = f", and the state it's at is {waiting[-1].name}" if waiting else ""
    since = f", started at {minute(oldest.start)}" if oldest.start else ""
    says = f"{_plural(len(page.executions), 'execution')} of {machine.name} running now. The oldest is {oldest.name}{since}{at}."
    return _Found([_fact(machine, "running", says, moves=True)], {oldest.name})


def _success_facts(core: StepFunctionsAnalyzer, machine: StateMachine) -> _Found:
    """
    The newest execution that succeeded: how long it took, and the state it spent the longest in.
    """
    if machine.is_express and machine.log_level != "ALL":
        return _Found()
    page = core.executions(machine.arn, status="succeeded", since=f"{DAYS}d", limit=1)
    if not page.executions:
        return _Found()
    newest = page.executions[0]
    detail = core.execution(newest.arn, logs=False, started=newest.start)
    timed = [step for step in detail.steps if step.depth == 0 and step.seconds is not None]
    if newest.seconds is None or newest.start is None or not timed:
        return _Found()
    slowest = max(timed, key=lambda step: step.seconds or 0)
    says = (f"The newest execution of {machine.name} that succeeded is {newest.name}: it started at {minute(newest.start)} and "
            f"took {_took(newest.seconds)}, the longest of it in {slowest.name} ({_took(slowest.seconds or 0)}).")
    return _Found([_fact(machine, "last_success", says, moves=True)], {newest.name})


def _machine_facts(core: StepFunctionsAnalyzer, machine: StateMachine, numbers: MachineNumbers | None) -> _Found:
    """
    Everything looked up about one state machine. An Express workflow with logging off has no executions to read.
    """
    whole = _Found(_definition_facts(machine), {state.name for state in machine.states} | set(machine.functions))
    if numbers is not None:
        whole.facts += _number_facts(machine, numbers, core.prices)
    reads: list[tuple[str, Callable[[], _Found]]] = [("warnings", lambda: _warning_facts(core, machine, numbers))]
    if machine.has_executions:
        reads += [("failures", lambda: _failure_facts(core, machine, numbers)),
                  ("running executions", lambda: _running_facts(core, machine)),
                  ("newest success", lambda: _success_facts(core, machine))]
    else:
        whole.facts.append(_fact(machine, "no_record", f"{machine.name} is an Express workflow with logging off, so its "
                                                       "executions leave no record and why one failed can't be read."))
    return whole.add(machine, reads)


# ================================================================ the sheet


def _unread_words(errors: dict[str, str]) -> Iterable[str]:
    for section, code in errors.items():
        yield (f"CloudWatch's numbers: {code}" if section == "metrics"
               else f"{section}'s definition: {code}, so nothing compares every definition")


def read_stepfunctions_facts(core: StepFunctionsAnalyzer, *, looked_at: int = LOOKED_AT,
                             tell: Tell = say_nothing) -> FactSheet:
    """
    Step Functions' facts in the analyzer's region now. `looked_at` is how many state machines to look at closely, and
    `tell` hears what's being read. A part that can't be read is named in the sheet's problems; the list of state machines
    itself failing raises.
    """
    tell(f"Reading the state machines in {core.region}")
    overview = core.overview(days=DAYS)
    sheet = FactSheet(WORKFLOWS, core.region, datetime.now(timezone.utc).isoformat(timespec="seconds"),
                      names=sorted(machine.name for machine in overview.machines))
    if not overview.machines:
        return sheet
    sheet.facts, sheet.problems = _region_facts(overview, core.prices), list(_unread_words(overview.errors))
    closer = _worth_a_look(overview, looked_at)
    sheet.looked_at = [machine.name for machine in closer]

    def look(machine: StateMachine) -> _Found:
        tell(f"Reading why {machine.name}'s executions fail, and what's running")
        return _machine_facts(core, machine, overview.numbers.get(machine.arn))

    for found in core._map(look, closer):
        sheet.facts += found.facts
        sheet.parts = sorted({*sheet.parts, *filter(None, found.parts)})
        sheet.problems += found.problems
    return sheet
