"""
A long conversation's summaries: deepagents writes them with model calls of its own, which never reach the graph's
updates, so the harness counts them through a callback. Each is a model call of the question that needed it: in its
tokens, its cost and what its dollar limit has left.
"""

import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.outputs import ChatGeneration, ChatResult
from test_agent import Notes, calls, says

from aws_analyzer.agent import AgentAnalyzer, Budget

REGION = "us-east-1"
PRICES = {"gpt-test": (2.0, 8.0)}
SUMMARY_TOKENS = (5_000, 400)
LONG_QUESTION = "word " * 1_500


class Summarizing(BaseChatModel):
    """
    A chat model with a small window: it writes a summary when it's asked for one (or fails to, when `fails`), reads
    a note when a question says to, and otherwise answers 'ok', counting its calls.
    """

    model_name: str = "gpt-test"
    summaries: list = []
    others: list = []
    fails: bool = False

    @property
    def _llm_type(self):
        return "summarizing"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        last = messages[-1]
        is_question = str(last.content).startswith("[Asked")
        if last.type == "human" and not is_question:
            self.summaries.append(messages)
            if self.fails:
                raise RuntimeError("no summary today")
            return self._reply(says("They asked about words.", tokens=SUMMARY_TOKENS))
        self.others.append(messages)
        if is_question and "read the plan" in last.content:
            return self._reply(calls(("read_note", {"name": "plan"})))
        return self._reply(says("ok"))

    @staticmethod
    def _reply(message):
        return ChatResult(generations=[ChatGeneration(message=message)])


def talker(**settings):
    model = Summarizing(profile={"max_input_tokens": 12_000}, summaries=[], others=[], fails=settings.pop("fails", False))
    core = AgentAnalyzer(region=REGION, chat_model=model, toolkits=[Notes], plan=False, findings=False, mcp=False,
                         runbooks=False, verify=False, pages=False, model_prices=PRICES, **settings)
    return core, model


def ask_until_summarized(core, model, question=LONG_QUESTION):
    """
    The answers up to the first whose question needed a summary, that one last.
    """
    answers = []
    while not model.summaries:
        assert len(answers) < 20, "the conversation was never summarized"
        answers.append(core.ask(question))
    return answers


def test_a_summary_counts_on_the_question_that_needed_it():
    core, model = talker()
    *before, summarized = ask_until_summarized(core, model)
    assert before and all((a.model_calls, a.input_tokens, a.output_tokens) == (1, 150, 30) for a in before)
    assert (summarized.model_calls, summarized.input_tokens, summarized.output_tokens) == (2, 5_150, 430)
    assert summarized.cost == pytest.approx(5_150 / 1e6 * 2 + 430 / 1e6 * 8)
    assert summarized.text == "ok" and summarized.error is None
    assert sum(a.model_calls for a in core.history) == len(model.summaries) + len(model.others)
    after = core.ask("And now?")
    assert (after.model_calls, after.input_tokens) == (1, 150), "each question counts only its own"


def test_a_summary_uses_up_the_dollar_limit():
    question = f"read the plan {LONG_QUESTION}"
    core, model = talker(budget=Budget(usd=0.01), ask_more=False)
    *before, summarized = ask_until_summarized(core, model, question)
    assert all(a.calls[0].refused is None for a in before)
    assert summarized.calls[0].refused == "cost", "the summary cost $0.0132 by itself"


def test_a_summary_that_fails_counts_nothing():
    core, model = talker(fails=True)
    failed = ask_until_summarized(core, model)[-1]
    assert failed.error and (failed.model_calls, failed.input_tokens, failed.output_tokens) == (0, 0, 0)
