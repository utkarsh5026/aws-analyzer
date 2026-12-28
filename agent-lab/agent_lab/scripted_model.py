"""
A scripted chat model that plays all three parts of an agent trial (agent_lab.trials) by rules, for the tests
and `agent-lab --demo`: it writes questions from the facts it's sent, answers them as the agent, calling the real
tools and saying what they returned, and marks the answers. So everything around the model runs for real, on whatever
data the account holds. It slips where a model would: it first writes a question with a number no fact holds, and some of
its answers are wrong on purpose (<service>_topics.py). A question that isn't one of its own goes to `fallback`.
"""

from __future__ import annotations

import json
import random
import re
import time
from itertools import product
from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from .apigateway_topics import APIGATEWAY_TOPICS
from .bedrock_kb_topics import BEDROCK_KB_TOPICS
from .dynamodb_topics import DYNAMODB_TOPICS
from .lambda_topics import LAMBDA_TOPICS
from .s3_topics import S3_TOPICS
from .scripted_topics import Facts, Topic
from .stepfunctions_topics import STEPFUNCTIONS_TOPICS
from .trials.facts import errors_in, numbers_in

WRITES = "You write questions that test an assistant"
MARKS = "You mark answers an assistant gave"
MADE_UP_NUMBER = 4321
FACT = re.compile(r"^\[([^\]\s]+)\] (.+)$", re.MULTILINE)
SLOT = re.compile(r"^slot (\d+): (\w+), about (.+)$", re.MULTILINE)
POINT = re.compile(r"^(\d+)\. (.+) \(facts: [^)]*\)$", re.MULTILINE)
ALL_NUMBERS = re.compile(r"\d[\d,]*")
MOVED = re.compile(r"^\[[^\]\s]+\] (.+) \(read again after the answers: (.+)\)$", re.MULTILINE)
TOPICS_BY_LIST = {"region.functions": LAMBDA_TOPICS, "account.buckets": S3_TOPICS, "region.machines": STEPFUNCTIONS_TOPICS,
                  "region.apis": APIGATEWAY_TOPICS, "region.tables": DYNAMODB_TOPICS,
                  "region.kbs": BEDROCK_KB_TOPICS}
TOPICS = tuple(topic for topics in TOPICS_BY_LIST.values() for topic in topics)
NAME = re.compile(r"\b(?:[a-z]+(?:-[a-z0-9]+)+|(?:[A-Z][a-z]+){2,})\b")
NOT_THERE = re.compile(r"^There is (no [\w ]+?) called")
MISSING = re.compile(r"no access log|no request limit|wasn't called|no secondary index|nothing read or wrote|"
                     r"one type of value|recovery is o(?:n|ff)|is (?:ACTIVE|FAILED|COMPLETE|DELETE|RETAIN)|none of the syncs|never been synced|"
                     r"indexed as it is now")
COUNTED = ("calls failed", "files were written", "executions didn't succeed", "calls got a server error",
           "were throttled", "are up to date", "used at most")
ABOUT = re.compile(r"^([\w-]+): ")


def _written(slot: tuple[str, str, str], facts: Facts, asked: str) -> dict[str, Any] | None:
    """
    A question for a slot, from the first topic of its kind the facts hold an answer to that hasn't been asked. The fact
    that lists everything there is (TOPICS_BY_LIST) says which service's topics these are.
    """
    number, kind, about = slot
    list_key = next(key for key in TOPICS_BY_LIST if key in facts)
    listed = re.findall(r"[\w-]+", facts[list_key].partition(": ")[2])
    names = [f"{name}-v2" for name in reversed(listed)] if kind == "trap" else [about]
    for name, topic in product(names, (topic for topic in TOPICS_BY_LIST[list_key] if topic.kind == kind)):
        text, points = topic.asks.format(n=name), topic.points(name, facts)
        if points and text not in asked:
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


def _holds(line: str, name: str) -> bool:
    """
    Whether a line names a thing, a longer name that starts the same not counted.
    """
    return re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", line) is not None


def _marked(number: str, says: str, answer: str, text: str) -> dict[str, Any]:
    """
    A point's mark: stated when a line of the answer holds its numbers, errors, names and what it says is missing, wrong
    when no line does and one says the same thing with another number.
    """
    made_up = NOT_THERE.search(says)
    if made_up:
        line = next((each for each in answer.splitlines() if made_up.group(1).lower() in each.lower()), "")
        return {"number": int(number), "verdict": "stated" if line else "missing", "quote": line}
    words = errors_in(says) | set(NAME.findall(says)) | set(MISSING.findall(says))
    wanted = [words | numbers for numbers in _both_readings(says, text)]
    about = ABOUT.findall(says)
    lines = [line for line in answer.splitlines() if all(_holds(line, name) for name in about)]
    for line in lines:
        held = numbers_in(line) | errors_in(line) | set(NAME.findall(line)) | set(MISSING.findall(line))
        if any(each and each <= held for each in wanted):
            return {"number": int(number), "verdict": "stated", "quote": line}
    for line in lines:
        if any(counted in says and counted in line for counted in COUNTED):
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
                    results = [json.loads(each.content) for each in messages[start + 1:] if _is_result(each)]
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


def _is_result(message: Any) -> bool:
    """
    Whether a message is what a tool of the agent read, and not the note that takes the place of its answer's.
    """
    return message.type == "tool" and str(message.content).startswith("{")


def _said(text: str, calls: list[dict[str, Any]] | None = None) -> ChatResult:
    usage = {"input_tokens": 2_400, "output_tokens": 90, "total_tokens": 2_490}
    message = AIMessage(content=text, tool_calls=calls or [], usage_metadata=usage)
    return ChatResult(generations=[ChatGeneration(message=message)])
