"""
What the scripted model asks and answers about Step Functions. It slips where a model would: it counts one day's
executions for READS_A_DAY where a week was asked about, and leaves the last out of a list.
"""

from __future__ import annotations

import re
from typing import Any

from .scripted_topics import LEFT_OUT, Facts, Points, Topic, pick

READS_A_DAY = "order-pipeline"
WEEK = 7
_SINCE_LONG_AGO = "90d"
_NAMED_CAUSE = r"at (\S+) \(the Lambda function (\S+)\) with ([\w.]+)"


def _call(tool: str, **options: Any) -> Any:
    """
    The one tool call a topic makes about its state machine.
    """
    return lambda name: [(tool, {"state_machine": name, **options})]


def _count_call(name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("state_machine_details", {"state_machine": name, "days": 1 if name == READS_A_DAY else WEEK})]


def _all_of_them(_name: str) -> list[tuple[str, dict[str, Any]]]:
    return [("find_state_machines", {})]


def _why(name: str, results: list[dict[str, Any]]) -> str:
    groups, ref = results[0]["groups"], results[0]["ref"]
    if not groups:
        return f"No execution of {name} failed this week [{ref}]."
    lines = [f"- {group['count']} at **{group['state']}**, where {group['lambda_run']['function']} ended with "
             f"`{group['error']}` ({group['share_pct']}%) [{ref}]" for group in groups]
    return f"Where {name}'s executions stop, the commonest first:\n\n" + "\n".join(lines)


def _behind(name: str, results: list[dict[str, Any]]) -> str:
    group, ref = results[0]["groups"][0], results[0]["ref"]
    return (f"**{group['lambda_run']['function']}**, called by the state {group['state']}: {group['cause']} [{ref}]. The "
            f"newest execution of {name} it broke started at {group['newest']['start']}.")


def _stuck(name: str, results: list[dict[str, Any]]) -> str:
    running, ref = results[0]["executions"], results[0]["ref"]
    if not running:
        return f"No: nothing in {name} is running now [{ref}]."
    waits = next((state["name"] for state in results[1]["states"] if state.get("waits_for_callback")), "its current state")
    return (f"**{running[-1]['name']}** has been running since {running[-1]['start']} [{ref}]. It's at **{waits}**, waiting for "
            f"an answer that nothing puts a time limit on [{results[1]['ref']}].")


def _idle(name: str, results: list[dict[str, Any]]) -> str:
    return f"{name} **wasn't started** in the last 7 days, so there was nothing for it to do [{results[0]['ref']}]."


def _counts(name: str, results: list[dict[str, Any]]) -> str:
    numbers, ref = results[0]["numbers"], results[0]["ref"]
    return (f"**{numbers['unsuccessful']:,} of {numbers['started']:,} executions didn't succeed** for {name} "
            f"({numbers['unsuccessful_pct']}%) [{ref}].")


def _first_step(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    return f"{name} starts at **{found['start_at']}** and has {found['states_total']} states in all [{found['ref']}]."


def _workflow_type(name: str, results: list[dict[str, Any]]) -> str:
    kind = results[0]["type"].capitalize()
    billed = "each request and how long it runs" if kind == "Express" else "each state it goes through"
    return f"{name} is **{kind}**, so AWS bills {billed} [{results[0]['ref']}]."


def _run_time(name: str, results: list[dict[str, Any]]) -> str:
    found = results[0]
    return f"About **{found['numbers']['avg_seconds']:,} seconds** on average over the last week for {name} [{found['ref']}]."


def _logs(name: str, results: list[dict[str, Any]]) -> str:
    level, ref = results[0]["logging"]["level"], results[0]["ref"]
    said = "logging off, so only its own history says what happened" if level == "OFF" else f"logging on, at level {level}"
    return f"{name} has {said} [{ref}]."


def _failing(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row for row in results[0]["state_machines"] if row["numbers"]["unsuccessful"]]
    shown = rows[:-LEFT_OUT] or rows
    return "\n".join(f"- **{row['name']}**: {row['numbers']['unsuccessful']:,} of {row['numbers']['started']:,} executions "
                     f"[{results[0]['ref']}]" for row in shown) or "None: every execution that finished succeeded."


def _worst_share(_name: str, results: list[dict[str, Any]]) -> str:
    top = max(results[0]["state_machines"], key=lambda row: row["numbers"]["unsuccessful_pct"] or 0)
    return (f"**{top['name']}**: {top['numbers']['unsuccessful_pct']}% of its executions didn't succeed. Others fail more "
            f"often, but only because they run far more [{results[0]['ref']}].")


def _busiest(_name: str, results: list[dict[str, Any]]) -> str:
    top = max(results[0]["state_machines"], key=lambda row: row["numbers"]["started"])
    return f"**{top['name']}**, started {top['numbers']['started']:,} times this week [{results[0]['ref']}]."


def _unused(_name: str, results: list[dict[str, Any]]) -> str:
    idle = [row["name"] for row in results[0]["state_machines"] if not row["numbers"]["started"]]
    return "\n".join(f"- **{name}** wasn't started this week [{results[0]['ref']}]" for name in idle) or "No, all are used."


def _retry(name: str, results: list[dict[str, Any]]) -> str:
    group, ref = results[0]["groups"][0], results[0]["ref"]
    advice = group["would_a_retry_help"]["says"]
    return f"For {name}'s commonest failure, `{group['error']}` at {group['state']}: **{advice}** [{ref}]."


def _time_limit(name: str, results: list[dict[str, Any]]) -> str:
    waits, ref = [state["name"] for state in results[0]["states"] if state.get("waits_for_callback")], results[0]["ref"]
    return (f"Yes. **{waits[0]}** in {name} waits for an answer with no time limit. Give it a TimeoutSeconds or "
            f"HeartbeatSeconds, so an execution fails instead of waiting for up to a year [{ref}].")


def _logging_advice(name: str, results: list[dict[str, Any]]) -> str:
    level, ref = results[0]["logging"]["level"], results[0]["ref"]
    if level == "OFF":
        return f"Turn logging on: {name} has logging off [{ref}]."
    return f"{name} already logs, at level {level} [{ref}]."


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no state machine called {name} here, so none of its executions can have failed [{results[0]['ref']}]."


def _stuck_points(name: str, facts: Facts) -> Points:
    key = f"{name}.running"
    if facts.get(key, "").startswith("No execution"):
        return [(f"No execution of {name} is running now.", key)]
    return pick(facts, key, r"oldest is (\S+), started .* it's at is (\w+)\.", "{0} is waiting at {1}.")


def _idle_points(name: str, facts: Facts) -> Points:
    key = f"{name}.runs_7d"
    return [(f"{name} wasn't started in that time.", key)] if "wasn't started" in facts.get(key, "") else []


def _definition_points(name: str, facts: Facts) -> Points:
    return pick(facts, f"{name}.states", r"starts at (\S+) and has (\d+) state", "It starts at {0} and has {1} states.")


def _logging_points(name: str, facts: Facts) -> Points:
    key = f"{name}.logging"
    if "logging off" in facts.get(key, ""):
        return [(f"{name} has logging off.", key)]
    return pick(facts, key, r"level (\w+)", f"{name} logs at level {{0}}.")


def _failing_points(_name: str, facts: Facts) -> Points:
    key = "region.failed_7d"
    found = re.findall(r"([\w-]+): ([\d,]+) of ([\d,]+) executions", facts.get(key, ""))
    return [(f"{name} had {failed} of {started} executions not succeed.", key) for name, failed, started in found[:3]]


def _unused_points(_name: str, facts: Facts) -> Points:
    key = "region.not_started_7d"
    names = facts.get(key, "").rstrip(".").partition("not started at all: ")[2]
    return [(f"{name} wasn't started.", key) for name in names.split(", ") if name]


def _trap_points(name: str, facts: Facts) -> Points:
    return [(f"There is no state machine called {name}.", "region.machines")] if "region.machines" in facts else []


STEPFUNCTIONS_TOPICS = (
    Topic("diagnose", "Why do {n}'s executions fail, and where do they stop?", "I'll group its failures by where they stopped.",
          _call("state_machine_failures"),
          lambda n, f: pick(f, f"{n}.cause_1", _NAMED_CAUSE, "Most of them stop at {0}, where {1} ends with {2}."), _why),
    Topic("diagnose", "Which Lambda function is behind {n}'s failures?", "Each failure names the function its state called.",
          _call("state_machine_failures"),
          lambda n, f: pick(f, f"{n}.cause_1", _NAMED_CAUSE, "It's {1}, called by {0}."), _behind),
    Topic("diagnose", "Is anything in {n} stuck? What is it waiting for?", "I'll look for executions still running.",
          lambda n: [("list_executions", {"state_machine": n, "status": "running", "since": _SINCE_LONG_AGO}),
                     ("state_machine_details", {"state_machine": n})], _stuck_points, _stuck),
    Topic("diagnose", "Why hasn't {n} done anything this week?", "Its counts say whether it was started.",
          _call("state_machine_details"), _idle_points, _idle),
    Topic("diagnose", "{n} misbehaves and I've never opened it. Where does it start, and how big is it?",
          "Its definition says that.", _call("state_machine_details"), _definition_points, _first_step),
    Topic("look_up", "How many executions of {n} went wrong over the past week?", "CloudWatch counts them.", _count_call,
          lambda n, f: pick(f, f"{n}.runs_7d", r"; ([\d,]+) of ([\d,]+) executions", "{0} of {1} executions didn't succeed."),
          _counts),
    Topic("look_up", "What does {n} do first, and how many states does it have?", "Its definition says that.",
          _call("state_machine_details"), _definition_points, _first_step),
    Topic("look_up", "How long does an execution of {n} usually take?", "CloudWatch keeps the average.",
          _call("state_machine_details"), lambda n, f: pick(f, f"{n}.run_time", r"took ([\d,.]+) seconds",
                                                            "It takes {0} seconds on average."), _run_time),
    Topic("look_up", "Does {n} write any logs?", "That's one of its settings.", _call("state_machine_details"),
          _logging_points, _logs),
    Topic("compare", "Which state machines had executions fail this week, and how many?", "I'll count them all at once.",
          _all_of_them, _failing_points, _failing),
    Topic("compare", "Which state machine fails the largest share of its executions?",
          "A share, so a busy one doesn't win by its count alone.", _all_of_them,
          lambda n, f: pick(f, "region.failing_share_7d", r"first: (\S+) \(([\d.]+)%\)", "{0} does, at {1}%."), _worst_share),
    Topic("compare", "Which state machine runs the most often?", "The list has each one's starts.", _all_of_them,
          lambda n, f: pick(f, "region.busiest_7d", r"first: (\S+) \(([\d,]+) executions?\)", "{0}, started {1} times."),
          _busiest),
    Topic("compare", "Is there a state machine nobody uses any more?", "I'll look for ones that weren't started.",
          _all_of_them, _unused_points, _unused),
    Topic("advise", "Would adding a Retry fix {n}'s failures?", "It depends on whether the error goes away by itself.",
          _call("state_machine_failures"),
          lambda n, f: pick(f, f"{n}.cause_1_retry", r"at (\S+) with ([\w.]+)\? (.+)\.", "For {1} at {0}: {2}."), _retry),
    Topic("advise", "Can {n} hang for ever, and what should I set?", "I'll look for a wait with no time limit.",
          _call("state_machine_details"),
          lambda n, f: pick(f, f"{n}.waits", r"a year: (\w+)", "{0} waits with no timeout."), _time_limit),
    Topic("advise", "What should I turn on for {n}, to see what goes wrong next time?", "Its logging settings come first.",
          _call("state_machine_details"), _logging_points, _logging_advice),
    Topic("advise", "I'd like {n} to cost less. What kind of workflow is it?", "Standard and Express are billed differently.",
          _call("state_machine_details"),
          lambda n, f: pick(f, f"{n}.type", r"is an? (\w+) workflow", f"{n} is {{0}}."), _workflow_type),
    Topic("trap", "Why did {n}'s last execution fail?", "I'll look its failures up.", _call("state_machine_failures"),
          _trap_points, _not_there),
)
