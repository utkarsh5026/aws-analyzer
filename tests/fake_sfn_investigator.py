"""
The scripted investigations of acme's state machines and their executions (tests/fake_stepfunctions.py), for
fake_investigator.py: orders that come without a field the code began to need, a function out of memory, one that's
throttled, one a Map runs more of than it may, a missing Retry, an answer nobody may send and a state machine nothing
starts. Its reads are real, and every name and number it gives comes from them. AcmeWorkflows is the toolkit it reads
with.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Callable

from fake_case_parts import CaseMove, Told, chain, show_case, step

from aws_analyzer._kit.fmt import _plural
from aws_analyzer.agent.toolkits import StepFunctionsToolkit
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer

EXECUTION = "Step Functions execution"
_FAILING = re.compile(r"didn't succeed|fails with|Failures jumped|still running when|failed and ended|It returned ")
_OVER_LIMIT = re.compile(r"runs more of (?P<function>\S+) at once than it may run: up to (?P<most>\d+) items against its "
                         r"reserved concurrency of (?P<limit>\d+)")
_CAP = re.compile(r'(?P<rule>\{"MaxConcurrency": \d+\}) on (?P<map>\S+?)\.')
_NO_RETRY = re.compile(r"(?P<states>.+?) calls? Lambda with no Retry")
_NO_END = re.compile(r"(?P<state>\S+) waits for a callback with no TimeoutSeconds")
_TRIES = re.compile(r"(?P<state>\S+) took \d+ tries")
_IDLE = re.compile(r"wasn't started in the last")
_REDRIVE = re.compile(r"aws stepfunctions redrive-execution --execution-arn \S+")
_RULE = re.compile(r'\{"ErrorEquals".*?\}')
_RETRY = re.compile(r'\{"Retry": \[\{.*?\}\]\}')
_FILE_SIZE = re.compile(r"(?P<file>\S+) \((?P<size>\d+ MB)\)")

Reads = list[tuple[str, dict[str, Any]]]


class AcmeWorkflows(StepFunctionsToolkit):
    """
    The Step Functions tools on `core`'s fake clients. Each session's copy of the agent makes an analyzer of its own, so
    what to make it from stays on the toolkit.
    """

    def __init__(self, core: StepFunctionsAnalyzer):
        super().__init__()
        self._core = core

    def make_analyzer(self, session: Any) -> StepFunctionsAnalyzer:
        core = self._core
        return StepFunctionsAnalyzer(session, region=core.region, clients=core._clients, lambda_core=core._lambda_core)


@dataclass(frozen=True)
class Failure:
    """
    The failure looked into: where it stopped, its error, the function behind it and an execution that shows it.
    """

    state: str
    error: str
    function: str
    execution: str


def _group_failure(told: Told) -> Failure | None:
    """
    The group of failures the problem names by its state and error, or by its state, else the biggest.
    """
    groups = told.results.get("state_machine_failures", {}).get("groups") or []
    named = sorted((group for group in groups if group["state"] in told.subject),
                   key=lambda group: group["error"] not in told.subject)
    for group in named or groups:
        return Failure(group["state"], group["error"], (group.get("lambda_run") or {}).get("function", ""),
                       group["newest"]["execution"])
    return None


def _failure(told: Told) -> Failure | None:
    if told.kind != EXECUTION:
        return _group_failure(told)
    failed = told.results["execution_details"].get("failed_step")
    if failed is None:
        return None
    error = failed.get("error") or told.results["execution_details"].get("error") or ""
    return Failure(failed["state"], error, (failed.get("lambda_run") or {}).get("function", ""), told.name)


def _machine(told: Told) -> str:
    return told.results["execution_details"]["state_machine"] if told.kind == EXECUTION else told.name


def _finding(told: Told, tool: str, pattern: re.Pattern[str]) -> re.Match[str] | None:
    """
    The first of a tool's findings that matches.
    """
    found = (pattern.search(finding["message"]) for finding in told.results.get(tool, {}).get("findings") or [])
    return next((match for match in found if match), None)


def _redrive(told: Told, state: str) -> list[dict[str, Any]]:
    """
    The last thing to do about a failure that can still be redriven.
    """
    command = _finding(told, "execution_details", _REDRIVE)
    if command is None:
        return []
    return [{"title": "Then redrive what failed", "why": f"It starts again at {state} with the same input and keeps what "
             "went before, so no step before it runs twice. Do it only after the fix: it would fail again.",
             "command": command.group(0), "evidence": [told.ref("execution_details")]}]


def _not_covered(told: Told, failure: Failure) -> list[dict[str, Any]]:
    """
    What a case about one kind of failure leaves open: the other kinds, and the failures whose histories weren't read.
    """
    report = told.results.get("state_machine_failures")
    if told.kind == EXECUTION or report is None:
        return []
    ref = [told.ref("state_machine_failures")]
    others = [group for group in report["groups"] if (group["state"], group["error"]) != (failure.state, failure.error)]
    notes = [{"text": f"The failure at {group['state']}: it's a {group['error']}, which has another cause.",
              "evidence": ref} for group in others]
    counted, read = (report["cloudwatch"] or {}).get("unsuccessful") or 0, report["histories_read"]
    if counted > read:
        notes.append({"text": f"Whether the rest failed the same way: CloudWatch counts {counted}, and {read} could be read.",
                      "evidence": ref})
    return notes


def _missing_reads(told: Told, failure: Failure) -> Reads:
    return [("execution_details", {"execution": failure.execution}),
            ("compare_with_success", {"execution": failure.execution}), ("diff_versions", {"function": failure.function})]


def _charged_before(told: Told, failure: Failure) -> dict[str, Any] | None:
    """
    The step that took the customer's money before the execution failed.
    """
    steps = told.results["execution_details"]["steps"]
    reached = [each["state"] for each in steps].index(failure.state)
    return next((each for each in steps[:reached] if "Charge" in each["state"] and each["status"] == "ok"), None)


def _missing_case(told: Told, failure: Failure) -> dict[str, Any]:
    """
    Code that began to need a field some orders come without.
    """
    compared, change = told.results["compare_with_success"], told.results["diff_versions"]
    ran, beside, diff = told.ref("execution_details"), told.ref("compare_with_success"), told.ref("diff_versions")
    field = next(each["field"] for each in compared["input_fields_that_differ"] if each["difference"] == "missing")
    added = change["aws_calls_added"][0]
    here, other = compared["execution"]["name"], compared["compared_with"]["name"]
    steps = [
        step("change", f"{failure.function} began to need {field}", f"Its last change added `{added['where']}`, which writes "
             f"each row under its {field}.", "cause", diff, kind="change",
             when=f"{str(change['new_changed'])[:16].replace('T', ' ')} UTC"),
        step("input", "This order came without one", f"{other} had a {field} in its input and went through. {here} has none.",
             "step", beside, kind="data"),
        step("error", f"{failure.state} fails with {failure.error}", "Its Catch sends the order to a state that ends the "
             "execution as failed.", "step", ran, kind="error")]
    links = [*chain("change", "error"), *chain("input", "error")]
    charged = _charged_before(told, failure)
    if charged:
        steps.append(step("charged", "The customer has paid by then", f"{charged['state']} runs first and succeeded, so the "
                          "card is charged for an order that was never loaded.", "effect", ran, kind="impact"))
        links += chain("error", "charged")
    return {
        "status": "found", "headline": f"Orders without a {field} break it since {failure.function} last changed",
        "detail": "The card is charged before the step that fails, so these customers paid for orders that weren't loaded."
                  if charged else f"{failure.state} can't handle an input without it.",
        "steps": steps, "links": links,
        "fixes": [{"title": f"Let {failure.function} load an order that has no {field}",
                   "why": "The new write can be skipped: the order itself doesn't need it.", "file": added["where"].split(":")[0],
                   "before": 'table.put_item(Item={"pk": row["customer_id"], "sk": row["order_id"]})',
                   "after": 'if "customer_id" in row:\n    table.put_item(Item={"pk": row["customer_id"], '
                            '"sk": row["order_id"]})', "evidence": [diff]},
                  {"title": f"Find what sends orders without a {field}", "why": "A check on the input in the first state would "
                   "stop such an order before its card is charged.", "evidence": [beside, ran]},
                  *_redrive(told, failure.state)],
        "ruled_out": [{"text": f"Something wrong with the steps before it: each one of {here} succeeded.", "evidence": [ran]},
                      {"text": f"A setting of {failure.function} changed with the code: none did.", "evidence": [diff]}],
        "unexplained": _not_covered(told, failure),
        "explains": told.explained(rf"didn't succeed|Failures jumped|fails with {failure.error}|failed and ended|"
                                   "Catch on|has no customer_id")}


def _run_reads(told: Told, failure: Failure) -> Reads:
    return [("execution_details", {"execution": failure.execution})]


def _memory_case(told: Told, failure: Failure) -> dict[str, Any]:
    """
    A function that runs out of memory on what it was given.
    """
    ran, details = told.ref("execution_details"), told.results["execution_details"]
    run = details.get("lambda_run") or {}
    memory, function = run.get("memory_mb"), failure.function
    if not memory:
        return _unknown_case(told)
    given = _FILE_SIZE.search(" ".join(run.get("lines") or []))
    steps = [step("limit", f"{function} has {memory:,} MB of memory", "Lambda stops a run that needs more.", "cause", ran,
                  kind="setting"),
             step("full", "This run used all of it", f"{run['memory_used_mb']:,} of {memory:,} MB, "
                  f"{run['duration_ms'] / 1000:.1f} s in.", "step", ran, kind="resource"),
             step("stop", f"{failure.state} fails, and the execution with it", "Trying again ends the same way: the same file "
                  "needs the same memory.", "effect", ran, kind="impact")]
    links = chain("limit", "full", "stop")
    if given:
        steps.append(step("file", f"It was given a file of {given['size']}", f"`{given['file']}`, which takes more room opened "
                          "than it does as a file.", "step", ran, kind="data"))
        links += chain("file", "full")
    return {"status": "found", "headline": f"{function} runs out of memory" + (" on big files" if given else ""),
            "detail": f"It has {memory:,} MB and used all of it.", "steps": steps, "links": links,
            "fixes": [{"title": f"Give {function} twice the memory, and try the same file again",
                       "why": "Lambda bills memory by the second, but more memory also comes with more CPU, so runs end sooner.",
                       "command": f"aws lambda update-function-configuration --function-name {function} --memory-size "
                                  f"{memory * 2}", "evidence": [ran]},
                      {"title": "Turn away files too big for it", "why": "Whatever the memory, some file won't fit: a Choice on "
                       "the size sends those somewhere else.", "evidence": [ran]}, *_redrive(told, failure.state)],
            "ruled_out": [{"text": "Too little time: the run stopped for memory, not at its timeout.", "evidence": [ran]}],
            "unexplained": _not_covered(told, failure), "explains": told.explained(_FAILING.pattern)}


def _throttle_reads(told: Told, failure: Failure) -> Reads:
    return [*_run_reads(told, failure), ("state_machine_failures", {"state_machine": _machine(told), "since": "7d"})]


def _throttled_case(told: Told, failure: Failure) -> dict[str, Any]:
    """
    A function that turned the call away more times than the state tries.
    """
    ran, failures = told.ref("execution_details"), told.ref("state_machine_failures")
    failed = told.results["execution_details"]["failed_step"]
    tries, rule = (failed.get("retries") or 0) + 1, _finding(told, "state_machine_failures", _RULE)
    fixes = [{"title": f"Give {failure.state} more tries, further apart", "why": "Waits that double and vary let a busy "
              "minute pass.", "file": f"{failure.state}'s Retry", "after": rule.group(0), "evidence": [failures]}] if rule else []
    return {"status": "found", "headline": f"{failure.function} was too busy, and {failure.state} gave up too soon",
            "detail": f"It tried {tries} times in {failed['seconds']:.0f} seconds.",
            "steps": [step("busy", f"Lambda turned the call to {failure.function} away", "It answers so when as many runs are "
                           "going as may.", "cause", ran, kind="traffic"),
                      step("tries", f"{tries} tries, all within {failed['seconds']:.0f} seconds",
                           "Each met the same busy moment.", "step", ran, kind="setting"),
                      step("stop", "The execution ends there", "Nothing after it runs.", "effect", ran, kind="impact")],
            "links": chain("busy", "tries", "stop"), "fixes": [*fixes, *_redrive(told, failure.state)],
            "ruled_out": [{"text": "Its code: no run of it began, so none could fail.", "evidence": [ran]}],
            "unexplained": [{"text": f"What kept {failure.function} so busy then: a limit of its own, or the whole account's."},
                            *_not_covered(told, failure)],
            "explains": told.explained(r"TooManyRequests")}


def _limit_reads(told: Told, failure: Failure) -> Reads:
    return [*_run_reads(told, failure), ("state_machine_details", {"state_machine": _machine(told)})]


def _limit_case(told: Told, failure: Failure) -> dict[str, Any]:
    """
    A Map that runs more of a function at once than it may, and an execution whose step never got to run.
    """
    over, cap = _finding(told, "state_machine_details", _OVER_LIMIT), _finding(told, "state_machine_details", _CAP)
    if over is None or cap is None:
        return _unknown_case(told)
    details, ran = told.ref("state_machine_details"), told.ref("execution_details")
    execution, function = told.results["execution_details"], over["function"]
    minutes = execution["seconds"] / 60
    return {"status": "likely", "headline": f"{cap['map']} asks for more runs of {function} than may go at once",
            "detail": f"It's the likely reason {execution['name']} ran out of time: its {failure.state} never got a run.",
            "steps": [step("limit", f"Up to {over['most']} at once, against a limit of {over['limit']}",
                           f"{cap['map']} doesn't say how many items it may take on together, and {function} may run "
                           f"{over['limit']} times at once.", "cause", details, kind="setting"),
                      step("turned", "The calls over it are turned away", "They wait and try again, behind the others.", "step",
                           kind="traffic", guess=True),
                      step("wait", f"{failure.state} waited, and no run of {function} began",
                           "Its logs have none from while the step was going.", "step", ran, kind="resource"),
                      step("late", f"{execution['name']} ran out of time after {minutes:.0f} minutes",
                           "Everything before it had succeeded.", "effect", ran, kind="impact")],
            "links": chain("limit", "turned", "wait", "late"),
            "fixes": [{"title": f"Cap {cap['map']} at what {function} may run", "why": "The items then wait their turn in the Map "
                       "and spend no tries.", "file": f"{cap['map']} in the definition", "after": cap["rule"],
                       "evidence": [details]}, *_redrive(told, failure.state)],
            "ruled_out": [{"text": f"Slow code in {function}: it never started.", "evidence": [ran]}],
            "unexplained": [{"text": f"Whether Lambda did turn it away: {function}'s throttles in those minutes would say."}],
            "explains": told.explained(rf"{_OVER_LIMIT.pattern}|still running when|States\.Timeout")}


def _retry_case(told: Told) -> dict[str, Any]:
    """
    A state that calls Lambda with no Retry: worth adding, whether or not it's behind the failures.
    """
    missing, rule = _finding(told, "state_machine_details", _NO_RETRY), _finding(told, "state_machine_details", _RETRY)
    assert missing is not None and rule is not None
    details, failures, states = told.ref("state_machine_details"), told.ref("state_machine_failures"), missing["states"]
    there = [group for group in told.results["state_machine_failures"]["groups"] if group["state"] in states]
    ruled_out = [{"text": f"That it caused the {group['count']} failures at {group['state']}: they're a {group['error']}, which "
                          "fails the same way on every try.", "evidence": [failures]} for group in there]
    return {"status": "found", "headline": "It's worth adding, but it isn't why executions fail" if there
            else "It hasn't cost an execution yet, and one line keeps it so",
            "detail": "One brief Lambda error would end a whole execution.",
            "steps": [step("once", f"{states} calls Lambda once" if " and " not in states else f"{states} call Lambda once",
                           "There's no Retry for Lambda's own errors.", "cause", details, kind="setting"),
                      step("end", "So a throttle or a short outage ends the execution", "It would have passed on a second try.",
                           "effect", details, kind="impact")],
            "links": chain("once", "end"),
            "fixes": [{"title": "Add AWS's rule for Lambda's own errors", "why": "Check first that running the function twice does "
                       "no harm: a try can fail after its work is done.", "file": f"{states} in the definition",
                       "after": rule.group(0), "evidence": [details]}],
            "ruled_out": ruled_out or [{"text": "That it's behind a failure: none of the last 7 days stopped there.",
                                        "evidence": [failures]}],
            "explains": told.explained(_NO_RETRY.pattern)}


def _waiting_case(told: Told) -> dict[str, Any]:
    """
    A state that waits for an answer, however long it takes.
    """
    found = _finding(told, "state_machine_details", _NO_END)
    assert found is not None
    state, details, listed = found["state"], told.ref("state_machine_details"), told.ref("list_executions")
    waiting = told.results["list_executions"]["executions"]
    usual = told.results["state_machine_details"]["numbers"]["avg_seconds"] / 3600
    steps = [step("open", f"{state} waits with no end", "It has no TimeoutSeconds, so it waits up to a year.", "cause", details,
                  kind="setting")]
    fixes = [{"title": f"Give {state} a week to be answered", "why": f"Those that ended took {usual:.0f} hours on average, so a "
              "week is ample. A HeartbeatSeconds would end it sooner unless something keeps sending heartbeats.",
              "file": f"{state} in the definition", "after": '"TimeoutSeconds": 604800', "evidence": [details]}]
    for each in waiting[:1]:
        since = str(each["start"])[:16].replace("T", " ")
        steps.append(step("now", f"{each['name']} is waiting now", f"It started {since} UTC and has had no answer.", "effect",
                          listed, kind="impact", when=f"{since} UTC"))
        fixes.insert(0, {"title": f"Look at {each['name']} first", "why": "A timeout added now doesn't end one that's already "
                         "waiting. See what it was asked, then answer it or stop it.",
                         "command": f"aws stepfunctions describe-execution --execution-arn {each['arn']}", "evidence": [listed]})
    return {"status": "found", "headline": f"{waiting[0]['name']} may be waiting for an answer that never comes" if waiting
            else f"{state} would wait up to a year for a lost answer",
            "detail": "Nothing fails, so nothing says so.", "steps": steps, "links": chain("open", "now") if waiting else [],
            "fixes": fixes, "ruled_out": [{"text": "Failures: no execution of the last 7 days failed.",
                                           "evidence": [told.ref("state_machine_failures")]}],
            "unexplained": [{"text": "Whether the question ever reached anyone: the queue it goes to isn't read here."}],
            "explains": told.explained(_NO_END.pattern)}


def _idle_case(told: Told) -> dict[str, Any]:
    """
    A state machine CloudWatch counts no execution of.
    """
    ref, found = told.ref("list_executions"), told.results["list_executions"]["found"]
    if found:
        return {"status": "harmless", "headline": f"{told.name} is in use: {found} executions started lately",
                "detail": "CloudWatch's daily numbers hadn't counted them, so keep it.",
                "ruled_out": [{"text": "That nothing uses it: its own list of executions says otherwise.", "evidence": [ref]}],
                "explains": told.explained(_IDLE.pattern)}
    return {"status": "harmless", "headline": f"Nothing has started {told.name} in 90 days",
            "detail": "It costs nothing while idle. Before you delete it, ask who meant it to run.",
            "ruled_out": [{"text": "Failures that hide it: no execution started, so none failed.", "evidence": [ref]}],
            "unexplained": [{"text": "Whether something was meant to start it: a schedule or a rule that's off isn't read here."}],
            "explains": told.explained(_IDLE.pattern)}


def _calm_case(told: Told) -> dict[str, Any]:
    """
    An execution that didn't fail.
    """
    ref, details = told.ref("execution_details"), told.results["execution_details"]
    if details["status"] == "RUNNING":
        return {"status": "harmless", "headline": "It's still running, and nothing has failed so far",
                "detail": f"It has entered {_plural(details['steps_total'], 'step')}.",
                "ruled_out": [{"text": "A step that failed: none has.", "evidence": [ref]}]}
    return {"status": "harmless", "headline": f"Nothing needs doing: it went through in {details['seconds']:.0f} seconds",
            "detail": f"It took {details['steps_total']} steps.",
            "ruled_out": [{"text": "A step that failed and was hidden: none did.", "evidence": [ref]}]}


def _retried_case(told: Told) -> dict[str, Any]:
    """
    A state that went through once its Retry had tried again.
    """
    tried = _TRIES.search(told.subject)
    assert tried is not None
    return {"status": "harmless", "headline": f"Its Retry did its job: {tried['state']} went through in the end",
            "detail": "Nothing needs doing unless it happens often, since each try adds a wait.",
            "ruled_out": [{"text": f"That it ended the execution: {tried['state']} succeeded after its tries.",
                           "evidence": [told.ref("execution_details")]}],
            "explains": told.explained(_TRIES.pattern)}


def _unknown_case(told: Told) -> dict[str, Any]:
    """
    A problem this script has no story for.
    """
    return {"status": "not_found", "headline": "It couldn't find what's behind this",
            "detail": "This demo's agent is a script, not a model, and it doesn't know this problem.",
            "unexplained": [{"text": "All of it: a real model would go on from here."}]}


@dataclass(frozen=True)
class SfnStory:
    """
    One it knows: what it says it suspects, what it reads after the first look, and the case it ends with.
    """

    suspects: str
    reads: Callable[[Told], Reads]
    case: Callable[[Told], dict[str, Any]]


@dataclass(frozen=True)
class FailureStory:
    """
    One about a failure, told by its error.
    """

    error: str
    suspects: str
    reads: Callable[[Told, Failure], Reads]
    case: Callable[[Told, Failure], dict[str, Any]]


_FAILURE_STORIES = (
    FailureStory(r"KeyError", "Some orders may lack something the code needs", _missing_reads, _missing_case),
    FailureStory(r"OutOfMemory|ExitError", "It may be running out of memory", _run_reads, _memory_case),
    FailureStory(r"TooManyRequests", "The function may have been too busy to take the call", _throttle_reads,
                 _throttled_case),
    FailureStory(r"Timeout", "The step may never have got its turn", _limit_reads, _limit_case))


def _nothing(_told: Told) -> Reads:
    return []


def _running_ones(told: Told) -> Reads:
    return [("list_executions", {"state_machine": told.name, "status": "running", "since": "90d"})]


def _any_ones(told: Told) -> Reads:
    return [("list_executions", {"state_machine": told.name, "since": "90d"})]


_UNKNOWN = SfnStory("It isn't clear yet what this comes from", _nothing, _unknown_case)
_RETRIED = SfnStory("The Retry may simply have worked", _nothing, _retried_case)
_CALM = SfnStory("Nothing looks wrong so far", _nothing, _calm_case)
_STORIES = (
    (_NO_RETRY, SfnStory("It may not be behind the failures at all", _nothing, _retry_case)),
    (_NO_END, SfnStory("Something may be waiting right now", _running_ones, _waiting_case)),
    (_IDLE, SfnStory("Something may have stopped starting it", _any_ones, _idle_case)))


def _failure_story(told: Told, failure: Failure | None) -> SfnStory:
    if failure is None:
        return _UNKNOWN
    known = next((each for each in _FAILURE_STORIES if re.search(each.error, failure.error)), None)
    if known is None:
        return _UNKNOWN
    return SfnStory(known.suspects, lambda now: known.reads(now, failure), lambda now: known.case(now, failure))


def _late_failure(told: Told) -> Failure | None:
    """
    The execution that ran out of time, for a Map over a function's limit.
    """
    groups = told.results["state_machine_failures"]["groups"]
    late = next((group for group in groups if "Timeout" in group["error"]), None)
    return Failure(late["state"], late["error"], late["lambda_run"]["function"], late["newest"]["execution"]) if late else None


def _story(told: Told) -> SfnStory:
    if told.kind == EXECUTION:
        failure, tried = _failure(told), _TRIES.search(told.subject)
        if told.clicked and tried and (failure is None or tried["state"] != failure.state):
            return _RETRIED
        return _CALM if failure is None else _failure_story(told, failure)
    if _FAILING.search(told.subject):
        return _failure_story(told, _failure(told))
    if _OVER_LIMIT.search(told.subject):
        return _failure_story(told, _late_failure(told))
    return next((story for pattern, story in _STORIES if pattern.search(told.subject)), _UNKNOWN)


def _first_look(told: Told) -> CaseMove | None:
    if told.kind == EXECUTION:
        reads: Reads = [("execution_details", {"execution": told.name})]
        words = "I'll start with what this execution did, step by step."
    else:
        reads = [("state_machine_details", {"state_machine": told.name}),
                 ("state_machine_failures", {"state_machine": told.name, "since": "7d"})]
        words = "I'll start with how it's defined and where its executions stop."
    return None if reads[0][0] in told.results else CaseMove(words, reads)


def next_sfn_step(told: Told) -> CaseMove:
    """
    What the model does next about a state machine or one of its executions.
    """
    first = _first_look(told)
    if first is not None:
        return first
    story = _story(told)
    last = told.results.get("show_case")
    if last is None:
        reads = [(tool, arguments) for tool, arguments in story.reads(told) if tool not in told.results]
        return CaseMove("", [show_case(headline=story.suspects, status="looking"), *reads])
    case = story.case(told)
    if last["status"] == "looking":
        return CaseMove("", [show_case(**case)])
    return CaseMove(answer=f"{case['headline']}. {case['detail']}")
