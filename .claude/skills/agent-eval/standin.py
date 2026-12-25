"""
Models that need no key, for testing the evaluation itself: Follower makes a case's own route of tool calls and says
its own right answer. check_cases asks every case that way, so a case nobody could pass (a wrong fact, a tool that
isn't there, an answer its tools don't back) is found before a real model is paid to fail it.
"""

from __future__ import annotations

from collections.abc import Iterator
from itertools import groupby
from typing import Any

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from bank.case import EvalCase
from grading import CaseResult
from world import SERVICES, ModelChoice, ask_case, load_demo, seeded_world

_USAGE = {"input_tokens": 100, "output_tokens": 10, "total_tokens": 110}


class Follower(BaseChatModel):
    """
    A chat model that answers `question` by making the calls in `route` one after another and then saying `right`; any
    other question gets "Noted.".
    """

    question: str
    route: list
    right: str
    model_name: str = "follower"

    @property
    def _llm_type(self) -> str:
        return "follower"

    def bind_tools(self, tools: Any, **kwargs: Any) -> Follower:
        """
        Itself: it knows its calls already.
        """
        return self

    def _reply(self, messages: list[Any]) -> AIMessage:
        asked_at = max(i for i, message in enumerate(messages) if message.type == "human")
        if self.question not in str(messages[asked_at].content):
            return AIMessage(content="Noted.", usage_metadata=_USAGE)
        done = sum(message.type == "tool" for message in messages[asked_at:])
        if done == len(self.route):
            return AIMessage(content=self.right, usage_metadata=_USAGE)
        name, arguments = self.route[done]
        call = {"name": name, "args": arguments, "id": f"call-{asked_at}-{done}", "type": "tool_call"}
        return AIMessage(content="", tool_calls=[call], usage_metadata=_USAGE)

    def _generate(self, messages: list[Any], stop: Any = None, run_manager: Any = None, **kwargs: Any) -> ChatResult:
        return ChatResult(generations=[ChatGeneration(message=self._reply(messages))])


def follower(case: EvalCase) -> ModelChoice:
    """
    The stand-in for one case, with the agent's plan, findings and second look off: it writes none of them.
    """
    model = Follower(question=case.question, route=list(case.route), right=case.right)
    return ModelChoice("follower", {"chat_model": model, "findings": False, "plan": False, "verify": False,
                                    "model_prices": {"follower": (1.0, 1.0)}})


def can_be_checked(case: EvalCase) -> bool:
    """
    Whether the stand-in can play the case: not one that needs a long conversation summarized, which it can't write.
    """
    return bool(case.right) and case.window is None


def _worlds(cases: list[EvalCase], *, all_tools: bool) -> Iterator[tuple[tuple[str, ...], list[EvalCase]]]:
    """
    The cases that can share a seeded world (the same services, nothing changed in it), then each other one alone.
    """
    def services_of(case: EvalCase) -> tuple[str, ...]:
        return SERVICES if all_tools else case.services

    plain = sorted((case for case in cases if not case.setup), key=services_of)
    for services, together in groupby(plain, key=services_of):
        yield services, list(together)
    for case in cases:
        if case.setup:
            yield services_of(case), [case]


def check_cases(cases: list[EvalCase], *, all_tools: bool = False) -> Iterator[CaseResult]:
    """
    Each case asked with its own route and right answer, graded as a real model's would be: every one should pass.
    """
    playable = [case for case in cases if can_be_checked(case)]
    for services, together in _worlds(playable, all_tools=all_tools):
        with seeded_world(load_demo(), follower(together[0]), services) as world:
            for case in together:
                yield ask_case(case, follower(case), world, services=services, question=case.question)
