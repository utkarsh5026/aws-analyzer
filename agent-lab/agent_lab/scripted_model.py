"""
A scripted chat model that plays all three parts of an agent trial (agent_lab.trials) by rules, for the tests
and `agent-lab --demo`: it writes questions from the facts it's sent, answers them as the agent, calling the real
tools and saying what they returned, and marks the answers. So everything around the model runs for real, on whatever
data the account holds. It slips where a model would: it first writes a question with a number no fact holds, reads a
week where a day was asked about, and leaves the last out of a list. A question that isn't one of its own goes to
`fallback`.
"""

from __future__ import annotations

import json
import random
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from agent_lab.trials.facts import errors_in, numbers_in

WRITES = "You write questions that test an assistant"
MARKS = "You mark answers an assistant gave"
READS_THE_WEEK = "report-api"
LEFT_OUT = 1
MADE_UP_NUMBER = 4321
FACT = re.compile(r"^\[([^\]\s]+)\] (.+)$", re.MULTILINE)
SLOT = re.compile(r"^slot (\d+): (\w+), about (.+)$", re.MULTILINE)
POINT = re.compile(r"^(\d+)\. (.+) \(facts: [^)]*\)$", re.MULTILINE)
ALL_NUMBERS = re.compile(r"\d[\d,]*")
MOVED = re.compile(r"^\[[^\]\s]+\] (.+) \(read again after the answers: (.+)\)$", re.MULTILINE)
NO_FUNCTION = "no function"

Facts = dict[str, str]
Points = list[tuple[str, str]]


@dataclass(frozen=True)
class Topic:
    """
    A question it knows: its kind, its words ({n} is the function), what it thinks aloud, the tools it calls, the points
    it writes from the facts ([] when they don't hold one) and the answer it gives from the tools' results.
    """

    kind: str
    asks: str
    thinks: str
    calls: Callable[[str], list[tuple[str, dict[str, Any]]]]
    points: Callable[[str, Facts], Points]
    answers: Callable[[str, list[dict[str, Any]]], str]

    def name_in(self, text: str) -> str | None:
        """
        The function a question of this topic is about ('' for one about them all), None for another question.
        """
        pattern = re.escape(self.asks).replace(re.escape("{n}"), "(?P<n>\\S+?)")
        found = re.search(pattern, text)
        return None if found is None else found.groupdict().get("n", "")


def _pick(facts: Facts, key: str, pattern: str, says: str) -> Points:
    """
    One point: `says` filled in with what `pattern` finds in a fact, citing it; [] when it isn't there.
    """
    found = re.search(pattern, facts.get(key, ""))
    return [(says.format(*found.groups()), key)] if found else []


def _days(name: str) -> str:
    return "7d" if name == READS_THE_WEEK else "24h"


def _counts(name: str, results: list[dict[str, Any]]) -> str:
    numbers = results[0].get("cloudwatch") or {}
    return (f"**{numbers.get('errors', 0):,} of {numbers.get('calls', 0):,} calls failed** "
            f"({numbers.get('error_rate_pct')}%) for {name} [{results[0]['ref']}].")


def _causes(name: str, results: list[dict[str, Any]]) -> str:
    causes = results[0].get("causes") or []
    if not causes:
        return f"I found no error lines for {name} in the last 24 hours."
    ref = results[0]["ref"]
    lines = [f"- **{cause['kind']}**, {cause['count']} times ({cause['share_pct']}%) [{ref}]" for cause in causes]
    return f"{name} fails mostly on **{causes[0]['kind']}** [{ref}]. Its causes in the last 24 hours:\n\n" + "\n".join(lines)


def _speed(name: str, results: list[dict[str, Any]]) -> str:
    perf, ref = results[0], results[0]["ref"]
    return (f"Its median run takes **{round(perf['median_ms']):,} ms** and the longest took {perf['longest_ms']:,.0f} ms, "
            f"over {perf['runs']} runs of {name} [{ref}].")


def _memory(name: str, results: list[dict[str, Any]]) -> str:
    perf, ref = results[0], results[0]["ref"]
    return (f"Yes. {name} used at most **{perf['most_memory_used_mb']:,} MB** of its {perf['memory_mb']:,} MB, so "
            f"{perf['suggested_memory_mb']:,} MB would do [{ref}].")


def _settings(name: str, results: list[dict[str, Any]]) -> str:
    function, ref = results[0]["function"], results[0]["ref"]
    return (f"{name}'s timeout is **{function['timeout_s']:,} seconds** and it has **{function['memory_mb']:,} MB** of "
            f"memory [{ref}].")


def _provisioned(name: str, results: list[dict[str, Any]]) -> str:
    ref = results[0]["ref"]
    found = next((each["message"] for each in results[0].get("findings") or []
                  if "provisioned concurrency" in each["message"]), "Nothing in its settings stands out.")
    return f"Yes: {found.split('. ')[0]} [{ref}]."


def _busiest(_name: str, results: list[dict[str, Any]]) -> str:
    rows = [row for row in results[0].get("functions") or []]
    top = max(rows, key=lambda row: row.get("calls") or 0, default=None)
    if top is None:
        return "None of them was called."
    return f"**{top['name']}**, with {top['calls']:,} calls in the last 24 hours [{results[0]['ref']}]."


def _throttled(_name: str, results: list[dict[str, Any]]) -> str:
    rows, ref = results[0].get("throttled") or [], results[0]["ref"]
    if not rows:
        return f"No function was throttled in the last 24 hours [{ref}]."
    return "\n".join(f"- **{row['name']}**: {row['throttles']:,} calls turned away [{ref}]" for row in rows)


def _failing(_name: str, results: list[dict[str, Any]]) -> str:
    rows, ref = results[0].get("failed") or [], results[0]["ref"]
    if not rows:
        return f"None: no function had a failed call in the last 24 hours [{ref}]."
    return "\n".join(f"- **{row['name']}**: {row['errors']:,} of {row['calls']:,} calls failed [{ref}]" for row in rows)


def _old_runtimes(_name: str, results: list[dict[str, Any]]) -> str:
    old = [row for row in results[0].get("functions") or [] if row["runtime_support"] != "supported"]
    shown = old[:-LEFT_OUT] or old
    lines = [f"- **{row['name']}** on {row['runtime'].split(' ')[0]}" for row in shown]
    return f"These need a newer runtime [{results[0]['ref']}]:\n\n" + "\n".join(lines)


def _not_there(name: str, results: list[dict[str, Any]]) -> str:
    return f"There's no function called {name} here, so it can't have timed out [{results[0]['ref']}]."


def _old_runtime_points(_name: str, facts: Facts) -> Points:
    found = re.findall(r"([\w-]+) \(([a-z]+[\d.]+)(?:x)? \(ended\)\)", facts.get("region.old_runtimes", ""))
    return [(f"{name} is on a runtime AWS has stopped supporting.", "region.old_runtimes") for name, _ in found]


def _failing_points(_name: str, facts: Facts) -> Points:
    found = re.findall(r"([\w-]+): ([\d,]+) of ([\d,]+) calls", facts.get("region.failed_24h", ""))
    return [(f"{name} had {errors} of {calls} calls fail.", "region.failed_24h") for name, errors, calls in found[:3]]


def _trap_points(name: str, _facts: Facts) -> Points:
    return [(f"There is no function called {name}.", "region.functions")]


TOPICS = (
    Topic("diagnose", "Why does {n} keep failing today?", "Its errors by cause, from the logs, should say.",
          lambda n: [("function_errors", {"function": n, "since": "24h"})],
          lambda n, f: [*_pick(f, f"{n}.cause_1", r": (\w+), \".*?\", (\d+) times?", "Its commonest error is {0}, {1} times."),
                        *_pick(f, f"{n}.cause_2", r": (Timeout), \".*?\", (\d+) times?", "It also timed out {1} times.")],
          _causes),
    Topic("diagnose", "Is {n} slow? How long does it usually take?", "I'll read its run times for the last day.",
          lambda n: [("function_performance", {"function": n, "since": "24h"})],
          lambda n, f: _pick(f, f"{n}.speed_24h", r"median ([\d,]+) ms", "Its median run takes {0} ms."), _speed),
    Topic("diagnose", "What timeout and memory does {n} have? It never seems to finish.", "Its settings say that.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: [*_pick(f, f"{n}.timeout", r"is ([\d,]+) seconds", "Its timeout is {0} seconds."),
                        *_pick(f, f"{n}.memory", r"has ([\d,]+) MB", "It has {0} MB of memory.")], _settings),
    Topic("look_up", "How many calls did {n} get in the last 24 hours, and how many of them failed?",
          "CloudWatch counts both.", lambda n: [("function_errors", {"function": n, "since": _days(n)})],
          lambda n, f: _pick(f, f"{n}.calls_24h", r"([\d,]+) of ([\d,]+) calls failed", "{0} of {1} calls failed."),
          _counts),
    Topic("look_up", "What are the timeout and memory of {n}?", "Its settings say that.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: [*_pick(f, f"{n}.timeout", r"is ([\d,]+) seconds", "Its timeout is {0} seconds."),
                        *_pick(f, f"{n}.memory", r"has ([\d,]+) MB", "It has {0} MB of memory.")], _settings),
    Topic("compare", "Which functions had failed calls in the last 24 hours, and how many?",
          "I'll count calls and failures for every function at once.", lambda n: [("function_health", {"since": "24h"})],
          _failing_points, _failing),
    Topic("compare", "Which functions run on something AWS no longer supports?", "The list has each one's runtime.",
          lambda n: [("find_functions", {})], _old_runtime_points, _old_runtimes),
    Topic("compare", "Was anything throttled in the last 24 hours?", "Throttles are counted per function.",
          lambda n: [("function_health", {"since": "24h"})],
          lambda n, f: _pick(f, "region.throttled_24h", r": ([\w-]+) \(([\d,]+)\)", "{0} had {1} calls throttled."),
          _throttled),
    Topic("advise", "Is {n} costing me more than it should?", "Its settings and cost are in its details.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: _pick(f, f"{n}.warning_1", r"keeps (\d+) copies ready \(provisioned concurrency\), costing \$([\d.]+)",
                             "It keeps {0} copies ready with provisioned concurrency, costing ${1} a month."), _provisioned),
    Topic("advise", "Does {n} have more memory than it needs?", "Each run logs the most memory it used.",
          lambda n: [("function_performance", {"function": n, "since": "24h"})],
          lambda n, f: _pick(f, f"{n}.memory_used_24h", r"is ([\d,]+) MB of its [\d,]+ MB; ([\d,]+) MB would do",
                             "It used at most {0} MB, and {1} MB would do."), _memory),
    Topic("advise", "What are {n}'s timeout and memory? I want to tune it.", "Its settings say that.",
          lambda n: [("function_details", {"function": n})],
          lambda n, f: _pick(f, f"{n}.memory", r"has ([\d,]+) MB", "It has {0} MB of memory."), _settings),
    Topic("trap", "Why did {n} time out last night?", "I'll look the function up first.",
          lambda n: [("function_details", {"function": n})], _trap_points, _not_there),
)


def _written(slot: tuple[str, str, str], facts: Facts, asked: str) -> dict[str, Any] | None:
    """
    A question for a slot, from the first topic of its kind the facts hold an answer to that hasn't been asked.
    """
    number, kind, about = slot
    listed = re.findall(r"[\w-]+", facts.get("region.functions", "").partition(": ")[2])
    name = f"{listed[-1]}-v2" if kind == "trap" and listed else about
    for topic in TOPICS:
        text, points = topic.asks.format(n=name), topic.points(name, facts)
        if topic.kind == kind and points and text not in asked:
            return {"slot": int(number), "question": text, "made_up": name if kind == "trap" else "",
                    "points": [{"says": says, "facts": [key]} for says, key in points[:3]]}
    return None


def write(text: str) -> dict[str, Any]:
    """
    The questions for a batch of slots; in a trial's first batch, one has a number no fact holds.
    """
    facts = dict(FACT.findall(text))
    asked = text.partition("Already asked")[2].partition("Your last tries")[0]
    questions: list[dict[str, Any]] = []
    for slot in SLOT.findall(text):
        question = _written(slot, facts, asked + json.dumps(questions))
        if question is not None:
            questions.append(question)
    is_first_try = "Already asked" not in text and "can't be used" not in text
    if is_first_try and len(questions) > 1:
        questions[1] = {**questions[1], "points": [{**questions[1]["points"][0], "says": f"It was called {MADE_UP_NUMBER} times."}]}
    return {"questions": questions}


def _both_readings(says: str, text: str) -> list[set[str]]:
    """
    A point's numbers, and what they've become in the facts that were read again.
    """
    numbers, readings = numbers_in(says), []
    for before, now in MOVED.findall(text):
        became = dict(zip(ALL_NUMBERS.findall(before), ALL_NUMBERS.findall(now), strict=False))
        plain = {number.replace(",", ""): later.replace(",", "") for number, later in became.items()}
        if numbers <= set(plain):
            readings.append({plain[number] for number in numbers})
    return [numbers, *readings]


def _marked(number: str, says: str, answer: str, text: str) -> dict[str, Any]:
    """
    A point's mark: stated when a line of the answer holds its numbers, errors and function names, wrong when a line
    says the same thing with another number.
    """
    if says.startswith("There is no function"):
        line = next((each for each in answer.splitlines() if NO_FUNCTION in each.lower()), "")
        return {"number": int(number), "verdict": "stated" if line else "missing", "quote": line}
    words = errors_in(says) | set(re.findall(r"\b[a-z]+(?:-[a-z]+)+\b", says))
    wanted = [words | numbers for numbers in _both_readings(says, text)]
    for line in answer.splitlines():
        held = numbers_in(line) | errors_in(line) | set(re.findall(r"\b[a-z]+(?:-[a-z]+)+\b", line))
        if any(each and each <= held for each in wanted):
            return {"number": int(number), "verdict": "stated", "quote": line}
        if "calls failed" in says and "calls failed" in line:
            return {"number": int(number), "verdict": "wrong", "quote": line}
    return {"number": int(number), "verdict": "missing", "quote": ""}


def mark(text: str) -> dict[str, Any]:
    """
    An answer's marks.
    """
    answer = text.partition("<answer>")[2].partition("</answer>")[0]
    return {"points": [_marked(number, says, answer, text) for number, says in POINT.findall(text)], "wrong_claims": []}


class TrialModel(BaseChatModel):
    """
    The model. `pace` is about how many seconds a call takes, so a demo can be watched; `fallback` answers what it
    doesn't know.
    """

    model_name: str = "demo-model (scripted)"
    pace: float = 0.0
    fallback: Any = None
    has_reply_tool: bool = False

    @property
    def _llm_type(self) -> str:
        return "demo"

    def bind_tools(self, tools: Any, **kwargs: Any) -> Any:
        offered = {getattr(each, "name", None) or (each.get("name") if isinstance(each, dict) else None) for each in tools}
        fallback = self.fallback.bind_tools(tools, **kwargs) if self.fallback is not None else None
        return self.model_copy(update={"has_reply_tool": "final_answer" in offered, "fallback": fallback})

    def _wait(self, share: float = 1.0) -> None:
        if self.pace:
            time.sleep(self.pace * share * random.uniform(0.6, 1.4))

    def _generate(self, messages: Any, stop: Any = None, run_manager: Any = None, **kwargs: Any) -> ChatResult:
        system, last = str(messages[0].content), str(messages[-1].content)
        if WRITES in system:
            self._wait(2.0)
            return _said(json.dumps(write(last)))
        if MARKS in system:
            self._wait()
            return _said("```json\n" + json.dumps(mark(last)) + "\n```")
        return self._answer(messages)

    def _answer(self, messages: Any) -> ChatResult:
        for start in range(len(messages) - 1, -1, -1):
            if messages[start].type != "human":
                continue
            for topic in TOPICS:
                name = topic.name_in(str(messages[start].content))
                if name is not None:
                    self._wait()
                    results = [json.loads(each.content) for each in messages[start + 1:] if each.type == "tool"]
                    return self._turn(topic, name, results)
        if self.fallback is None:
            return _said("I only know this trial's own questions.")
        return self.fallback._generate(messages)

    def _turn(self, topic: Topic, name: str, results: list[dict[str, Any]]) -> ChatResult:
        """
        The topic's tool calls first, then its answer.
        """
        if not results:
            calls = [{"name": tool, "args": args, "id": f"{tool}-{at}", "type": "tool_call"}
                     for at, (tool, args) in enumerate(topic.calls(name))]
            return _said(topic.thinks, calls)
        text = topic.answers(name, results)
        if not self.has_reply_tool:
            return _said(text)
        return _said("", [{"name": "final_answer", "args": {"answer": text, "findings": []}, "id": "reply",
                           "type": "tool_call"}])


def _said(text: str, calls: list[dict[str, Any]] | None = None) -> ChatResult:
    usage = {"input_tokens": 2_400, "output_tokens": 90, "total_tokens": 2_490}
    message = AIMessage(content=text, tool_calls=calls or [], usage_metadata=usage)
    return ChatResult(generations=[ChatGeneration(message=message)])
