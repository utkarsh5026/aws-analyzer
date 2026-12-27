"""
A stand-in for the model behind a page's Investigate button, on demo.py's Lambda functions: `next_case_step(messages)` is
what a model would do next, worked out from the problem the page sent and what its tools have answered so far. Its reads
are real (moto answers them), and every name and number it gives comes from them. It knows four stories: calls failing
since a change, runs close to their timeout, what a function's logs cost, and a function with nothing wrong; about
anything else it says it didn't find the cause.
"""

from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass, field
from typing import Any, Callable

THINK_SECONDS = "AWS_ANALYZER_DEMO_THINK_SECONDS"
ONLY_THIS = ("This demo's agent is a script, not a model, so it can't go further into this. On your own account "
             "(`aws-analyzer serve`) it's a real model that you pick, and you can ask it anything about what it found.")
_PAGE = re.compile(r"<page>\n(.*?)\n</page>", re.S)
_CLICKED = re.compile(r"clicked Investigate on problem (\d+)")


@dataclass
class CaseMove:
    """
    What the model does next: the tools it calls, or, with none, its answer.
    """

    text: str = ""
    calls: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    answer: str = ""


@dataclass
class Told:
    """
    What the page sent and what the tools have answered so far, each by its tool's name.
    """

    name: str
    region: str
    problems: list[str]
    clicked: int
    results: dict[str, dict[str, Any]]

    def ref(self, tool: str) -> int:
        return int(self.results.get(tool, {}).get("ref") or 0)

    @property
    def subject(self) -> str:
        """
        The problem that was clicked, or all of them.
        """
        return self.problems[self.clicked - 1] if self.clicked else " ".join(self.problems)

    def explained(self, pattern: str) -> list[int]:
        """
        The numbers of the page's problems whose words match.
        """
        return [number for number, text in enumerate(self.problems, 1) if re.search(pattern, text)]


def _told(messages: list[Any]) -> Told | None:
    """
    The investigation asked for last, or None when the last question is another.
    """
    start = max(i for i, message in enumerate(messages) if message.type == "human")
    asked = str(messages[start].content)
    page = _PAGE.search(asked)
    if page is None:
        return None
    shown = json.loads(page.group(1))
    clicked = _CLICKED.search(asked)
    results = {message.name: json.loads(message.content) for message in messages[start + 1:] if message.type == "tool"}
    return Told(shown["name"], shown.get("region") or "", [problem["says"] for problem in shown["problems"]],
                int(clicked.group(1)) if clicked else 0, results)


def _case(**case: Any) -> tuple[str, dict[str, Any]]:
    return "show_case", case


def _step(key: str, title: str, detail: str, role: str, *evidence: int, **more: Any) -> dict[str, Any]:
    return {"id": key, "title": title, "detail": detail, "role": role, "evidence": list(evidence), **more}


def _chain(*keys: str) -> list[dict[str, str]]:
    return [{"from": start, "to": end} for start, end in zip(keys, keys[1:])]


def _change_case(told: Told) -> dict[str, Any]:
    """
    Calls that fail since a change put a new line in the code.
    """
    change, errors, code = told.results["diff_versions"], told.results["function_errors"], told.ref("function_source")
    added, cause = change["aws_calls_added"][0], errors["causes"][0]
    denied = next((each for each in errors["causes"] if "AccessDenied" in each["message"]), None)
    late = next((each for each in errors["causes"] if each["kind"] == "Timeout"), None)
    diff, error = told.ref("diff_versions"), told.ref("function_errors")
    steps = [
        _step("change", "The last change added a DynamoDB write",
              f"`{added['where']}` now calls {added['call']} for every row. The version before it didn't.", "cause", diff,
              kind="change", when=f"{str(change['new_changed'])[:16].replace('T', ' ')} UTC"),
        _step("line", "It expects customer_id in every row",
              "The new line reads `row[\"customer_id\"]`, with nothing for a row that has none.", "step", code, kind="code"),
        _step("error", f"Rows without it stop the run, {cause['count']} times",
              f"`{cause['message']}`: the run ends there, part way through its file.", "step", error, kind="error"),
        _step("impact", "Those files are loaded only in part",
              f"{errors['cloudwatch']['errors']} of {errors['cloudwatch']['calls']:,} calls failed in the last 7 days.",
              "effect", error, kind="impact")]
    links = _chain("change", "line", "error", "impact")
    fixes = [
        {"title": "Give the new line something to do with a row that has no customer_id",
         "why": "Log the row and go on, or stop before anything is written. `db.insert` runs first, so a file that is "
                "tried again inserts its rows twice: check for that before you replay any.",
         "file": "etl.py", "before": 'table.put_item(Item={"pk": row["customer_id"], "sk": row["order_id"]})',
         "after": 'if "customer_id" not in row:\n    print("no customer_id:", row["order_id"])\n    continue\n'
                  'table.put_item(Item={"pk": row["customer_id"], "sk": row["order_id"]})', "evidence": [code]}]
    if denied is not None:
        steps.append(_step("denied", "The role wasn't given the new permission",
                           f"The same call was refused {denied['count']} times: it needs `{added['permission']}`.", "step",
                           error, diff, kind="permission"))
        links += [{"from": "change", "to": "denied"}, {"from": "denied", "to": "impact"}]
        fixes.append({"title": f"Allow the role {added['permission']} on the table",
                      "why": "Without it the new line fails even for rows that have a customer_id.", "evidence": [error, diff]})
    unexplained = [{"text": f"The {late['count']} runs that timed out: the new line doesn't explain those.",
                    "evidence": [error]}] if late else []
    return {"status": "found", "headline": "The last change to the code broke it: a new line fails on rows without a "
                                           "customer_id",
            "detail": "Each run that meets such a row stops there, so the rest of its file isn't loaded.",
            "steps": steps, "links": links, "fixes": fixes, "unexplained": unexplained,
            "ruled_out": [{"text": "A setting changed with it: none did, only the code.", "evidence": [diff]},
                          {"text": "Too little memory: no run of the last 7 days ended for lack of it.", "evidence": [error]}],
            "explains": told.explained(r"calls failed|began to fail|happened \d+ times|refused access")}


def _timeout_case(told: Told) -> dict[str, Any]:
    """
    Runs close to the timeout, and callers that stop waiting before them.
    """
    runs, limits = told.results["function_performance"], told.results["caller_limits"]
    timing, callers = told.ref("function_performance"), told.ref("caller_limits")
    clash = next((each for each in limits["connections"] if each["together"] == "clash"), None)
    steps = [
        _step("files", "Bigger files take longer", "Each run loads one file row by row, so its time grows with the file.",
              "cause", kind="data", guess=True),
        _step("slow", f"Its slowest runs reach the {limits['timeout_s']} s limit",
              f"The slowest 5% take {runs['p95_ms'] / 1000:.1f} s or more, against a median of "
              f"{runs['median_ms'] / 1000:.1f} s.", "step", timing, kind="traffic"),
        _step("cut", f"Lambda stops them: {runs['timeouts']} in the last day", "What such a run had left to do isn't done.",
              "effect", timing, kind="impact")]
    links = _chain("files", "slow", "cut")
    if clash is not None:
        steps.append(_step("caller", f"{clash['caller']} doesn't wait that long", clash["what_happens"], "effect", callers,
                           kind="resource"))
        links.append({"from": "slow", "to": "caller"})
    return {"status": "likely", "headline": "Its slowest runs need more time than it has, most likely for its biggest files",
            "detail": "A longer timeout alone moves the problem to whatever calls it: their limits have to move with it.",
            "steps": steps, "links": links,
            "fixes": [{"title": "Log how many rows each file has, then compare the slow runs",
                       "why": "It's what would prove or rule out the size of the file.", "evidence": [timing]}]
            + ([{"title": f"Make {clash['caller']} wait as long as a run may take", "why": clash["fix"].split(": aws ")[0] + ".",
                 "command": _command_in(clash["fix"]), "evidence": [callers]}] if clash else []),
            "ruled_out": [{"text": f"Too little memory: its runs used at most {runs['most_memory_used_mb']} of "
                                   f"{runs['memory_mb']:,} MB.", "evidence": [timing]}],
            "unexplained": [{"text": "Whether the slow runs are the ones with the biggest files: the logs of the runs that "
                                     "timed out don't say how many rows they had."}],
            "explains": told.explained(r"timeout|timed out|stops waiting|come back while")}


def _command_in(text: str) -> str:
    found = re.search(r"aws [a-z-]+ [^)]*?(?=\)|\.$|$)", text)
    return found.group(0).rstrip(".") if found else ""


def _cost_case(told: Told) -> dict[str, Any]:
    """
    Logs that cost more than the code that writes them.
    """
    details = told.results["function_details"]
    ref, runs = told.ref("function_details"), told.ref("function_performance")
    cost, group = details["monthly_cost_usd"], details["log_group"]
    return {"status": "found", "headline": f"Its logs cost more than running it: ${cost['logs']:.2f} against "
                                           f"${cost['compute']:.2f} a month",
            "detail": "The code writes a lot for each call, and nothing ever deletes it.",
            "steps": [_step("writes", "It logs a lot for each call",
                            f"Writing its logs is ${cost['logs']:.2f} of the ${cost['total']:.2f} it costs a month.", "cause",
                            ref, kind="code"),
                      _step("kept", "Nothing deletes them", f"The log group holds {group['stored']}, with no expiry.", "step",
                            ref, kind="setting"),
                      _step("bill", "You pay for both, every month",
                            f"${cost['logs']:.2f} to write them and ${cost['log_storage']:.2f} to keep them, growing.",
                            "effect", ref, kind="cost")],
            "links": [{"from": "writes", "to": "bill"}, {"from": "writes", "to": "kept"}, {"from": "kept", "to": "bill"}],
            "fixes": [{"title": "Log less for each call", "why": "This is where the money goes: keep errors and one line for "
                                                                "each run, and turn the rest off outside debugging.",
                       "evidence": [ref]},
                      {"title": "Keep 30 days of logs", "why": "It only saves what's stored, and deletes the older lines for "
                                                               "good: export what you must keep first.",
                       "command": f"aws logs put-retention-policy --log-group-name /aws/lambda/{told.name} --region "
                                  f"{told.region} --retention-in-days 30", "evidence": [ref]}],
            "ruled_out": [{"text": "Too much memory: giving it less would save only cents a month.", "evidence": [runs]}],
            "explains": told.explained(r"logs .*GB|keeps logs forever")}


def _healthy_case(told: Told) -> dict[str, Any]:
    """
    A function with nothing wrong.
    """
    details, errors = told.results["function_details"], told.results["function_errors"]
    month = details["last_30_days"] or {}
    return {"status": "harmless", "headline": f"Nothing needs doing: {told.name} is working as it should",
            "detail": f"{month.get('calls', 0):,} calls in the last 30 days, and {month.get('errors', 0)} of them failed.",
            "ruled_out": [
                {"text": f"Errors it hides: {errors['error_lines_found']} lines in its logs of the last 7 days look like one.",
                 "evidence": [told.ref("function_errors")]},
                {"text": "Runs getting close to the timeout or the memory limit.",
                 "evidence": [told.ref("function_performance")]},
                {"text": "Money spent for nothing: it costs "
                         f"${details['monthly_cost_usd']['total']:.2f} a month, everything included.",
                 "evidence": [told.ref("function_details")]}]}


def _unknown_case(told: Told) -> dict[str, Any]:
    """
    A problem this script has no story for.
    """
    return {"status": "not_found", "headline": "It couldn't find what's behind this",
            "detail": "This demo's agent is a script, not a model, and it doesn't know this problem.",
            "ruled_out": [{"text": "Failing code: nothing in the errors of the last 7 days is about this.",
                           "evidence": [told.ref("function_errors")]}],
            "unexplained": [{"text": "Everything else: a real model would go on from here."}]}


@dataclass(frozen=True)
class Story:
    """
    One it knows: what it reads after the first look, what it says it suspects, and the case it ends with.
    """

    reads: tuple[tuple[str, dict[str, Any]], ...]
    suspects: str
    case: Callable[[Told], dict[str, Any]]


_CHANGE = Story((("diff_versions", {}), ("function_source", {"file": "etl.py"})),
                "It may have started with the last change to the code", _change_case)
_TIMEOUT = Story((("function_performance", {"since": "24h"}), ("caller_limits", {})),
                 "Some runs may simply need longer than the timeout", _timeout_case)
_COST = Story((("function_performance", {"since": "24h"}),), "Its logs may cost more than running it", _cost_case)
_HEALTHY = Story((("function_performance", {"since": "7d"}),), "Nothing looks wrong so far", _healthy_case)
_UNKNOWN = Story((("function_performance", {"since": "24h"}),), "It isn't clear yet what this comes from", _unknown_case)


def _story(told: Told) -> Story:
    if not told.problems:
        return _HEALTHY
    causes = told.results["function_errors"].get("causes") or []
    is_change = any("customer_id" in cause["message"] for cause in causes)
    if is_change and re.search(r"calls failed|began to fail|happened \d+ times|KeyError|refused access", told.subject):
        return _CHANGE
    if re.search(r"timeout|timed out|stops waiting", told.subject):
        return _TIMEOUT
    if re.search(r"logs .*GB|keeps logs forever", told.subject):
        return _COST
    return _UNKNOWN


def _think() -> None:
    """
    The time a model would take, when the demo asks for it, so the case is seen filling in.
    """
    time.sleep(float(os.environ.get(THINK_SECONDS) or 0))


def next_case_step(messages: list[Any]) -> CaseMove:
    """
    What the model does next.
    """
    told = _told(messages)
    if told is None:
        return CaseMove(answer=ONLY_THIS)
    _think()
    about = {"function": told.name, **({"region": told.region} if told.region else {})}
    if "function_details" not in told.results:
        return CaseMove("I'll start with how it's set up and what its errors say.",
                        [("function_details", about), ("function_errors", {**about, "since": "7d"})])
    story = _story(told)
    last = told.results.get("show_case")
    if last is None:
        reads = [(tool, {**about, **more}) for tool, more in story.reads]
        return CaseMove("", [_case(headline=story.suspects, status="looking"), *reads])
    case = story.case(told)
    if last["status"] == "looking":
        return CaseMove("", [_case(**case)])
    return CaseMove(answer=f"{case['headline']}. {case['detail']}")
