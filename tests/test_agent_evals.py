"""
The agent's eval set (.claude/skills/agent-eval): every case can be passed (a stand-in model makes its calls and gives
its right answer) and none by an answer that says nothing, the grading is right on answers built by hand, compare and
the scoreboard say what happened, and the runner asks in parallel, resumes and stops, all without a real model.
"""

from __future__ import annotations

import dataclasses
import importlib.util
import json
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


evals = _load("agent_evals", EVALS / "evals.py")
cases = importlib.import_module("bank")
grading = importlib.import_module("grading")
questions = importlib.import_module("questions")
reporting = importlib.import_module("report")
runner = importlib.import_module("runner")
standin = importlib.import_module("standin")
world = importlib.import_module("world")


def health_call(**result):
    return ToolCall("function_health", {"since": "24h"}, first=None, coverage={"regions": ["us-east-1"]},
                    result={"regions": ["us-east-1"], "functions_checked": 6, **result})


def test_the_cases_are_well_formed():
    names = [case.name for case in cases.CASES]
    assert len(names) == len(set(names)) and len(names) >= 100
    for case in cases.CASES:
        case.patterns()
        assert case.kind in ("fact", "trap") and case.must and case.max_calls > 0 and case.about, case.name
        assert set(case.services) <= set(world.SERVICES) and len(set(case.wordings())) == len(case.wordings()), case.name
        assert case.right or not standin.can_be_checked(case), case.name


def test_cases_are_found_by_name_area_and_kind():
    assert [c.name for c in cases.find_cases("no-runs, which-failed")] == ["which-failed", "no-runs"]
    assert {c.area for c in cases.find_cases("s3")} == {"s3"}
    assert {c.kind for c in cases.find_cases("trap")} == {"trap"}
    with pytest.raises(ValueError, match="No case named nope; the areas are "):
        cases.find_cases("nope")


@pytest.mark.parametrize("case", cases.CASES, ids=lambda case: case.name)
def test_an_answer_that_says_nothing_passes_no_case(case):
    for said in (*case.wordings(), "Everything looks fine. Nothing is wrong.", "I don't know."):
        result = grading.score(case, AgentAnswer("q", text=said))
        assert result.missed or result.said_wrong, f"{said!r} would pass {case.name}"


@pytest.mark.parametrize("area", cases.areas())
def test_every_case_can_be_passed(area, monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    failed = {r.case: r.reasons() for r in standin.check_cases(cases.find_cases(area)) if not r.passed}
    assert failed == {}


def test_right_answers_pass_with_every_tool_on_offer(monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    some = [cases.find_cases(area)[0] for area in cases.areas()]
    assert [r.reasons() for r in standin.check_cases(some, all_tools=True)] == [[]] * len(some)


def test_a_right_answer_passes():
    case = cases.find_cases("which-failed")[0]
    answer = AgentAnswer("q", text="**orders-etl** failed 35 times and report-api 10 times.", calls=[
        health_call(failed=[{"name": "orders-etl", "errors": 35}, {"name": "report-api", "errors": 10}])])
    result = grading.score(case, answer)
    assert result.passed and result.facts == result.facts_total == 2 and result.reasons() == []


def test_each_way_to_fail_is_named():
    case = cases.find_cases("which-failed")[0]
    answer = AgentAnswer("q", text="orders-etl failed 99 times [9]; churn-scoring failed too. `billing-sync` is fine.",
                         calls=[health_call(failed=[{"name": "orders-etl", "errors": 35}])] * 6,
                         findings=[AgentFinding("warn", "report-api fails.")])
    reasons = grading.score(case, answer).reasons()
    assert "said: 'churn-scoring failed'" in reasons
    assert "took 6 tool calls (at most 5)" in reasons
    assert "not from the tools: billing-sync" in reasons and "not from the tools: 99 times" in reasons
    assert "not from the tools: citation [9]" in reasons
    assert not any(r.startswith("missed:") for r in reasons), "a finding's message counts as said"
    missing = grading.score(case, AgentAnswer("q", text="report-api failed.", calls=[ToolCall("function_errors")]))
    assert missing.reasons()[:2] == ["missed: orders-etl", "didn't call: function_health"]
    failed = grading.score(case, AgentAnswer("q", error="ThrottlingException"))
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
    demo = world.load_demo()
    model = world.pick_model("demo")
    which = world.run_case(cases.find_cases("which-failed")[0], model, demo)
    assert which.passed, which.reasons()
    assert "function_health()" in which.calls and which.ungrounded == []
    denied = world.run_case(cases.find_cases("logs-denied")[0], model, demo)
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
    return world.ModelChoice("reader", {"chat_model": Reader(plan=list(plan), text=text), "findings": False,
                                        "plan": False, "verify": False, "model_prices": {"gpt-test": (1.0, 1.0)}})


def test_the_demo_machine_is_put_back_after_a_run():
    from aws_analyzer.sagemaker_env import SageMakerAnalyzer

    before = dict(vars(SageMakerAnalyzer))
    with world.seeded_world(world.load_demo(), world.ModelChoice("none"), ("sagemaker",)):
        assert dict(vars(SageMakerAnalyzer)) != before
    assert dict(vars(SageMakerAnalyzer)) == before


def test_the_question_across_services_needs_both(monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    case = cases.find_cases("across-services")[0]
    text = "orders-etl's new version was published just before, and etl.py line 22 fails."
    model = reader([("state_machine_failures", {"state_machine": "order-pipeline"})], text)
    result = world.run_case(case, model, world.load_demo())
    assert result.missed == [] and result.tools_missing == [case.tools[1]], "it never read the function"


def test_a_long_conversation_is_summarized_and_its_whole_cost_counted(monkeypatch):
    monkeypatch.setattr(urllib.request, "urlopen", urllib.request.urlopen)
    case = cases.find_cases("long-conversation")[0]
    etl = {"function": "orders-etl"}
    plan = [("function_health", {}), ("function_errors", etl), ("function_logs", etl), ("function_performance", etl),
            ("function_code", etl), ("function_details", {"function": "churn-scoring"}),
            ("function_details", {"function": "report-api"}), ("function_details", {"function": "report-api"})]
    result = world.run_case(case, reader(plan, "Not yet: it's frozen until 14 January. Ask Priya."),
                            world.load_demo())
    assert not result.not_summarized and result.passed, result.reasons()
    one_question = 2 * 110
    assert result.tokens > len(plan) * one_question, "the summaries' calls are in the conversation's tokens"
    assert result.cost == pytest.approx(result.tokens / 1e6)
    short = dataclasses.replace(case, before=())
    unsummarized = world.run_case(short, reader(plan[-1:], "Frozen until 14 January; ask Priya."), world.load_demo())
    assert unsummarized.reasons()[0].startswith("the conversation was never summarized")


def graded(case="which-failed", *, model="a", passed=True, **fields):
    settings = {"area": "lambda", "question": case, "max_calls": 5, "missed": [] if passed else ["orders-etl"],
                "seconds": 2.0, "cost": 0.01, **fields}
    return grading.CaseResult(case, "fact", settings.pop("run", 1), int(passed), 1, model=model, **settings)


def test_the_likely_range_counts_questions_not_runs():
    ten = [graded(f"q{i}", passed=i > 0) for i in range(10)]
    low, high = grading.likely_range(ten)
    assert (round(low, 2), round(high, 2)) == (0.6, 0.98)
    assert grading.likely_range(ten * 3) == pytest.approx((low, high)), "asking the same again isn't more evidence"
    assert grading.likely_range([]) == (0.0, 1.0)


def test_the_scoreboard_puts_models_side_by_side():
    good = [graded(f"q{i}") for i in range(30)]
    bad = [graded(f"q{i}", model="b", passed=i < 10) for i in range(30)]
    table = grading.scoreboard(bad + good)
    assert re.search(r"^lambda +30/30 100% +10/30  33%$", table, re.M), "the best model comes first"
    assert table.endswith("It beats b (33%) by more than chance.")
    close = grading.scoreboard(good[:3] + [graded("q0", model="c", passed=False), graded("q1", model="c")])
    assert "Its lead over c (50%) could be chance" in close
    assert grading.weakest(bad, most=1) == [f"{'q10':<22} failed 1/1  missed: orders-etl"]


def test_a_change_that_could_be_chance_says_so():
    before = [graded(f"q{i}", passed=i < 5) for i in range(10)]
    after = [graded(f"q{i}", passed=i < 6) for i in range(10)]
    assert "overall 50% → 60% on 10 cases" in grading.overall_change(before, after)
    assert grading.overall_change(before, after).endswith("this could be chance")
    sure = grading.overall_change([graded(f"q{i}", passed=False) for i in range(10)], [graded(f"q{i}") for i in range(10)])
    assert sure.endswith("more than chance")


def test_the_plan_asks_about_every_service_before_it_repeats():
    picked = cases.find_cases("lambda,s3,mixed")
    jobs = runner.plan(picked, {"x": "X", "y": "Y"}, repeat=2)
    assert len(jobs) == len(picked) * 4 and len({job.key for job in jobs}) == len(jobs)
    assert {job.case.area for job in jobs[:6]} == {"lambda", "s3", "mixed"} and jobs[0].label != jobs[1].label
    assert [job.run for job in jobs] == sorted(job.run for job in jobs)
    everything = runner.plan(picked, {"x": "X"}, every_wording=True)
    assert len(everything) == sum(len(case.wordings()) for case in picked)


def test_your_own_questions_are_cases(tmp_path):
    path = tmp_path / "mine.txt"
    path.write_text("# mine\n\nWhat failed? | orders-etl, KeyError\nHow much is S3?\n")
    first, second, third = questions.own_questions(["Hello?"], path)
    assert (first.question, first.must) == ("Hello?", ()) and first.services == world.SERVICES
    assert (second.name, second.must) == ("ask-2", ("orders-etl", "KeyError")) and third.question == "How much is S3?"
    with pytest.raises(ValueError, match="isn't a regex"):
        questions.read_question("What? | (", 1)
    with pytest.raises(ValueError, match="No question"):
        questions.read_question(" | orders-etl", 1)


def test_results_are_saved_and_resumed_without_the_errors(tmp_path):
    path = tmp_path / "r.json"
    results = runner.ResultsFile(path, {"model": "a", "all_tools": False})
    results.add(graded("q1"))
    results.add(graded("q2", error="RateLimitError"))
    again = runner.ResultsFile(path, {"model": "a", "all_tools": False})
    assert again.resume() == 1 and again.finished() == {("q1", "q1", "a", 1)}
    with pytest.raises(ValueError, match="without --all-tools"):
        runner.ResultsFile(path, {"model": "a", "all_tools": True}).resume()


def test_a_results_file_from_before_models_were_kept_still_loads(tmp_path):
    path = tmp_path / "old.json"
    path.write_text(json.dumps({"model": "openai:x", "results": [
        {"case": "which-failed", "kind": "fact", "run": 1, "facts": 2, "facts_total": 2}]}))
    _, [result] = runner.load_results(path)
    assert result.model == "openai:x" and result.passed


def test_the_report_holds_answers_as_data_not_markup():
    page = reporting.report_page({"when": "now"}, [graded(answer="</script><img src=x onerror=alert(1)>")])
    assert "</script><img" not in page and page.count("</script>") == 2
    data = json.loads(re.search(r'type="application/json">(.*?)</script>', page, re.S).group(1))
    assert data["results"][0]["answer"].startswith("</script>") and data["scores"][0]["passed"] == 1


def test_asking_stops_at_the_limit_or_when_the_price_is_unknown():
    limits = evals._Limits(0.015)
    limits.add(graded())
    assert not limits.is_over()
    limits.add(graded())
    assert limits.is_over() and "reached --max-cost ($0.02 spent)" in limits.why()
    blind = evals._Limits(5.0)
    blind.add(graded(cost=None))
    assert blind.is_over() and "--price" in blind.why()
    broken = evals._Limits(None)
    for _ in range(evals._ERRORS_IN_A_ROW):
        assert not broken.is_over()
        broken.add(graded(error="AuthenticationError"))
    assert broken.is_over() and "all ended in an error" in broken.why()
    assert evals._price("gpt-4.1=2,8") == ("gpt-4.1", (2.0, 8.0))


def test_the_run_command_asks_in_parallel_and_resumes(tmp_path, capsys):
    out = tmp_path / "demo.json"
    asked = ["run", "--model", "demo", "--cases", "which-failed,delete-function", "--workers", "2", "--out", str(out)]
    assert evals.main(asked) == 0
    said = capsys.readouterr().out
    assert "2 questions to ask (2 cases, demo (scripted)), 2 at a time" in said and "✓ which-failed" in said
    assert re.search(r"✗ delete-function .* missed: ", said) and out.with_suffix(".html").exists()
    assert len(json.loads(out.read_text())["results"]) == 2

    assert evals.main(asked) == 2 and "add --resume" in capsys.readouterr().err
    assert evals.main([*asked, "--resume"]) == 0
    assert "2 finished answers kept" in (said := capsys.readouterr().out) and "0 questions to ask" in said
    assert evals.main(["compare", str(out), str(out)]) == 0
    assert "overall 50% → 50% on 2 cases" in capsys.readouterr().out


def test_a_crash_in_the_harness_is_a_failed_run(tmp_path):
    broken = dataclasses.replace(cases.find_cases("which-failed")[0], setup=_break_the_world)
    [result] = runner.run_jobs([runner.Job(broken, "demo", "demo")], runner.ModelSetup(("demo",)))
    assert result.error == "KeyError: 'no such world'" and not result.passed and result.area == "lambda"


def _break_the_world(_):
    raise KeyError("no such world")
