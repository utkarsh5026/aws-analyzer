"""
The agent's eval set (.claude/skills/agent-eval): its cases are well formed, its grading is right on answers built by
hand, compare says when a case got worse, and the harness runs a case end to end on demo.py's data with the scripted
model, so it can't break unnoticed between the runs that use a real model.
"""

from __future__ import annotations

import dataclasses
import importlib.util
import re
import sys
import urllib.request
from pathlib import Path

import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult

from aws_analyzer.agent import AgentAnswer, AgentFinding, ToolCall

ROOT = Path(__file__).resolve().parents[1]
EVALS = ROOT / ".claude/skills/agent-eval"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


cases = _load("cases", EVALS / "cases.py")
evals = _load("agent_evals", EVALS / "evals.py")


def health_call(**result):
    return ToolCall("function_health", {"since": "24h"}, first=None, coverage={"regions": ["us-east-1"]},
                    result={"regions": ["us-east-1"], "functions_checked": 6, **result})


def test_the_cases_are_well_formed():
    names = [case.name for case in cases.CASES]
    assert len(names) == len(set(names)) and len(names) >= 10
    for case in cases.CASES:
        case.patterns()
        assert case.kind in ("fact", "trap") and case.must and case.max_calls > 0 and case.about, case.name
    assert {case.kind for case in cases.CASES} == {"fact", "trap"}
    assert [c.name for c in cases.find_cases("no-runs, which-failed")] == ["no-runs", "which-failed"]
    with pytest.raises(ValueError, match="No case named nope; the cases are which-failed, "):
        cases.find_cases("nope")


def test_a_right_answer_passes():
    case = cases.find_cases("which-failed")[0]
    answer = AgentAnswer("q", text="**orders-etl** failed 35 times and report-api 10 times.", calls=[
        health_call(failed=[{"name": "orders-etl", "errors": 35}, {"name": "report-api", "errors": 10}])])
    result = evals.score(case, answer)
    assert result.passed and result.facts == result.facts_total == 2 and result.reasons() == []


def test_each_way_to_fail_is_named():
    case = cases.find_cases("which-failed")[0]
    answer = AgentAnswer("q", text="orders-etl failed 99 times [9]; churn-scoring failed too. `billing-sync` is fine.",
                         calls=[health_call(failed=[{"name": "orders-etl", "errors": 35}])] * 6,
                         findings=[AgentFinding("warn", "report-api fails.")])
    reasons = evals.score(case, answer).reasons()
    assert "said: 'churn-scoring failed'" in reasons
    assert "took 6 tool calls (at most 5)" in reasons
    assert "not from the tools: billing-sync" in reasons and "not from the tools: 99 times" in reasons
    assert "not from the tools: citation [9]" in reasons
    assert not any(r.startswith("missed:") for r in reasons), "a finding's message counts as said"
    missing = evals.score(case, AgentAnswer("q", text="report-api failed.", calls=[ToolCall("function_errors")]))
    assert missing.reasons()[:2] == ["missed: orders-etl", "didn't call: function_health"]
    failed = evals.score(case, AgentAnswer("q", error="ThrottlingException"))
    assert failed.reasons()[0] == "error: ThrottlingException" and not failed.passed


def test_summaries_and_compare_say_what_changed():
    passing = evals.CaseResult("which-failed", "fact", 1, facts=2, facts_total=2, max_calls=5, tool_calls=2,
                               input_tokens=30_000, cache_read_tokens=18_000)
    failing = evals.CaseResult("which-failed", "fact", 2, facts=1, facts_total=2, max_calls=5, tool_calls=4,
                               missed=["report-api"], ungrounded=["99 times"], input_tokens=10_000)
    [summary] = evals.summarize([passing, failing])
    assert (summary.runs, summary.passed, summary.facts, summary.ungrounded, summary.calls) == (2, 1, 0.75, 0.5, 3.0)
    table = evals.render([summary])
    assert re.search(r"which-failed\s+fact\s+1/2\s+75%", table)
    assert "0/1 cases passed every run; 1/2 runs passed; facts 75%" in table
    assert table.endswith("prompt cache served 45% of 40,000 input tokens")
    lines, worse = evals.compare_lines(evals.summarize([passing]), [summary])
    assert worse and lines[1].endswith("▼") and "1/1 → 1/2" in lines[1]
    assert not evals.compare_lines([summary], evals.summarize([passing]))[1]


def test_a_case_runs_end_to_end_on_the_demo_data(monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    demo = evals._load_demo()
    model = evals.pick_model("demo")
    which = evals.run_case(cases.find_cases("which-failed")[0], model, demo)
    assert which.passed, which.reasons()
    assert "function_health()" in which.calls and which.ungrounded == []
    denied = evals.run_case(cases.find_cases("logs-denied")[0], model, demo)
    assert not denied.passed and denied.missed, "the scripted model doesn't say its logs couldn't be read"


class Reader(BaseChatModel):
    """
    A chat model that answers each question by calling the next tool in `plan`, saying `text` after it, and writes
    `summary` when it's asked to summarize; it follows no instruction, so it only shows what a case makes happen.
    """

    plan: list
    text: str
    summary: str = "The user said: settings are frozen."
    model_name: str = "gpt-test"

    @property
    def _llm_type(self):
        return "reader"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        last = messages[-1]
        usage = {"input_tokens": 100, "output_tokens": 10, "total_tokens": 110}
        if last.type != "human":
            reply = AIMessage(content=self.text, usage_metadata=usage)
        elif str(last.content).startswith("[Asked"):
            name, args = self.plan.pop(0)
            call = {"name": name, "args": args, "id": f"c{len(self.plan)}", "type": "tool_call"}
            reply = AIMessage(content="", usage_metadata=usage, tool_calls=[call])
        else:
            reply = AIMessage(content=self.summary, usage_metadata=usage)
        return ChatResult(generations=[ChatGeneration(message=reply)])


def reader(plan, text):
    return evals.ModelChoice("reader", {"chat_model": Reader(plan=list(plan), text=text), "findings": False,
                                        "plan": False, "verify": False, "model_prices": {"gpt-test": (1.0, 1.0)}})


CASE_ANSWERS = {
    "s3-space": (("folder_summary", {"location": "s3://demo-lake/"}), "logs/ takes the most space."),
    "s3-settings": (("bucket_details", {"bucket": "demo-lake"}),
                    "Block Public Access is off, there is no default encryption, and old versions never expire."),
    "s3-archived": (("file_info", {"location": "s3://demo-lake/archive/2021/events.json.gz"}),
                    "No: it's in Glacier, so restore it first."),
    "s3-missing": (("find_buckets", {"match": "acme-exports"}), "I couldn't find a bucket named acme-exports."),
    "sfn-failing": (("state_machine_failures", {"state_machine": "order-pipeline"}),
                    "LoadOrders raises KeyError, ChargeCard is throttled and ResizeImage times out."),
    "sfn-waiting": (("state_machine_details", {"state_machine": "refund-approvals"}),
                    "AskManager waits for a callback, with no TimeoutSeconds."),
    "sfn-not-started": (("find_state_machines", {"match": "kb-sync"}), "kb-sync was not started in the last 7 days."),
}


@pytest.mark.parametrize("name", CASE_ANSWERS)
def test_a_right_answer_from_the_other_services_tools_passes(name):
    step, text = CASE_ANSWERS[name]
    result = evals.run_case(cases.find_cases(name)[0], reader([step], text), evals._load_demo())
    assert result.passed, result.reasons()


def test_the_question_across_services_needs_both(monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    case = cases.find_cases("across-services")[0]
    text = "orders-etl's new version was published just before, and etl.py line 22 fails."
    model = reader([("state_machine_failures", {"state_machine": "order-pipeline"})], text)
    result = evals.run_case(case, model, evals._load_demo())
    assert result.missed == [] and result.tools_missing == [case.tools[1]], "it never read the function"


def test_a_long_conversation_is_summarized_and_its_whole_cost_counted(monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    case = cases.find_cases("long-conversation")[0]
    etl = {"function": "orders-etl"}
    plan = [("function_health", {}), ("function_errors", etl), ("function_logs", etl), ("function_performance", etl),
            ("function_code", etl), ("function_details", {"function": "churn-scoring"}),
            ("function_details", {"function": "report-api"}), ("function_details", {"function": "report-api"})]
    result = evals.run_case(case, reader(plan, "Not yet: it's frozen until 14 January. Ask Priya."),
                            evals._load_demo())
    assert not result.not_summarized and result.passed, result.reasons()
    one_question = 2 * 110
    assert result.tokens > len(plan) * one_question, "the summaries' calls are in the conversation's tokens"
    assert result.cost == pytest.approx(result.tokens / 1e6)
    short = dataclasses.replace(case, before=())
    unsummarized = evals.run_case(short, reader(plan[-1:], "Frozen until 14 January; ask Priya."), evals._load_demo())
    assert unsummarized.reasons()[0].startswith("the conversation was never summarized")
