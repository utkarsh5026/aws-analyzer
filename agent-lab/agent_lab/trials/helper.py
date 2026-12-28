"""
The two kinds of model a trial uses: the Helper, a plain model that writes the questions and marks the answers, and the
agent being tested (agent_like: a copy of the one you use, so several can answer at once).
"""

from __future__ import annotations

import copy
import json
import threading
from typing import Any

from langchain_core.messages import HumanMessage, SystemMessage

from aws_analyzer.agent.analyzer import _MODEL_SETTINGS, AgentAnalyzer
from aws_analyzer.agent.harness import _message_text
from aws_analyzer.agent.llm import answer_cost, explain_model_error
from aws_analyzer.agent.toolkits.base import Toolkit

_TRIES = 2
_LEFT_OUT = frozenset({"python", "mcp", "pages", "files", "shell", "investigators"})


class TrialProblem(RuntimeError):
    """
    Why a trial can't go on, in words for the user: the model refused the key, the account has nothing to ask about.
    """


def json_in(text: str) -> dict[str, Any] | None:
    """
    The JSON object in a model's reply, whatever it wrote around it (a code fence, a sentence); None without one.
    """
    decoder = json.JSONDecoder()
    start = text.find("{")
    while start >= 0:
        try:
            found, _ = decoder.raw_decode(text[start:])
        except ValueError:
            start = text.find("{", start + 1)
            continue
        return found if isinstance(found, dict) else None
    return None


class Helper:
    """
    The model that writes the questions and marks the answers, called without tools: what it has cost so far (`cost`,
    None once a call's price isn't known) and how many calls it took.
    """

    def __init__(self, agent: AgentAnalyzer):
        self._agent = agent
        self._lock = threading.Lock()
        self.calls = 0
        self.cost: float | None = 0.0

    @property
    def model(self) -> str:
        """
        The model's name.
        """
        return self._agent.model

    def _count(self, reply: Any) -> None:
        usage = getattr(reply, "usage_metadata", None) or {}
        spent = answer_cost(self._agent.model, usage.get("input_tokens", 0), usage.get("output_tokens", 0),
                            self._agent.prices, provider=self._agent.provider) if usage else None
        with self._lock:
            self.calls += 1
            self.cost = None if spent is None or self.cost is None else self.cost + spent

    def _reply(self, system: str, text: str) -> str:
        """
        One call. Through LangChain's batch() of one, the same as invoke(), which rules.py would read as Lambda's.
        """
        try:
            reply = self._agent._chat().batch([[SystemMessage(system), HumanMessage(text)]])[0]
        except Exception as exc:  # noqa: BLE001 - any provider's client can raise anything; the user gets it in words
            raise TrialProblem(explain_model_error(exc, self._agent.provider)) from exc
        self._count(reply)
        return _message_text(reply)

    def ask(self, system: str, text: str) -> dict[str, Any]:
        """
        The JSON object the model answers with, asked a second time when the first reply holds none.
        """
        for _ in range(_TRIES):
            found = json_in(self._reply(system, text))
            if found is not None:
                return found
        raise TrialProblem(f"{self.model} didn't answer in the form it was asked for (JSON), twice in a row.")


def _of_its_own(kit: Toolkit) -> Toolkit:
    """
    The same toolkit, with the same settings, for another agent: it makes an analyzer of its own, so agents answering
    side by side never share clients or mix up what each has read.
    """
    twin = copy.copy(kit)
    twin.agent = None
    twin._analyzer = None
    return twin


def agent_like(agent: AgentAnalyzer) -> AgentAnalyzer:
    """
    Another agent that answers as this one does (its model, settings, notes, budget and toolkits), with a conversation
    and AWS clients of its own, so trials run side by side and never show up in yours. It never stops to ask before a
    big read, keeps no memory or chats, and leaves out what isn't about the account's own data (_LEFT_OUT), but for a
    shell of its own when this one has it.
    """
    twin = AgentAnalyzer(
        agent.session, region=agent.region, timezone=agent.timezone, regions=agent.regions, notes=agent.notes,
        budget=agent.budget, max_tokens=agent.max_tokens, temperature=agent.temperature,
        toolkits=[_of_its_own(kit) for kit in agent.toolkits if kit.name not in _LEFT_OUT], chat_model=agent._chat(),
        plan=agent.plan, findings=agent.findings, follow_ups=False, verify=agent.verify, runbooks=False, mcp=False,
        pages=False, files=False, shell=any(kit.name == "shell" for kit in agent.toolkits),
        interrupt_on=False, remember_model=False)
    for setting in _MODEL_SETTINGS:
        setattr(twin, setting, getattr(agent, setting))
    twin._save_pending = False
    twin.prices = dict(agent.prices)
    return twin


def agent_on(agent: AgentAnalyzer, saved: str) -> AgentAnalyzer:
    """
    A copy of the agent answering with one of its saved models (agent.saved_models), by name; the agent and the saved
    file stay as they are. ValueError names the closest ones when none is called that.
    """
    twin = agent_like(agent)
    twin._set_saved_model(agent.saved_models.find(saved))
    twin._save_pending = False
    return twin
