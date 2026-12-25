"""
The testing itself (agent_lab.trials): the facts read from the demo's Lambda functions in moto, what a written question
must hold to be kept, what a mark must quote to count, and whole trials with scripted_model.py playing the writer, the
agent and the marker.
"""

from __future__ import annotations

import random
import re
from dataclasses import replace

import pytest
from moto import mock_aws

from agent_lab.scripted_model import MARKS, TrialModel
from agent_lab.trials import (Fact, FactSheet, Point, TrialPlan, TrialProblem, TrialQuestion, TrialRunner,
                                       agent_like, read_lambda_facts)
from agent_lab.trials import runner
from agent_lab.trials.facts import errors_in, numbers_in
from agent_lab.trials.lambda_facts import FUNCTIONS
from agent_lab.trials.helper import json_in
from agent_lab.trials.marking import read_mark
from agent_lab.trials.questions import Slot, check_question, plan_slots
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.lambda_functions import LambdaAnalyzer

SHEET = FactSheet(FUNCTIONS, "us-east-1", "2026-12-25T10:00:00+00:00", names=["orders", "orders-etl", "report-api"],
                  looked_at=["orders-etl", "report-api"], facts=[
                      Fact("region.functions", "", "us-east-1 has 3 functions: orders, orders-etl, report-api."),
                      Fact("orders-etl.calls_24h", "orders-etl", "orders-etl: 50 of 1,673 calls failed (3.0%).", moves=True),
                      Fact("orders-etl.cause_1", "orders-etl", "Cause 1 of orders-etl's errors: KeyError, 8 times."),
                      Fact("report-api.memory", "report-api", "report-api has 512 MB of memory.")])
QUESTION = TrialQuestion(1, "look_up", "orders-etl", "How many calls to orders-etl failed today?",
                         (Point("50 of 1,673 calls failed.", ("orders-etl.calls_24h",)),))


@pytest.fixture
def agent(seeded):
    return AgentAnalyzer(toolkits=["lambda"], **{**seeded, "chat_model": TrialModel()})


def _run(agent: AgentAnalyzer, **options) -> list:
    events = []
    plan = TrialPlan(**{"questions": 8, "seed": 3, **options})
    TrialRunner(agent, plan, events.append).run()
    return events


def _of(events: list, kind: str) -> list[dict]:
    return [event.data for event in events if event.kind == kind]


def raw(says: str = "50 of 1,673 calls failed.", fact: str = "orders-etl.calls_24h", **changes) -> dict:
    return {"slot": 1, "question": "How many calls to orders-etl failed today?",
            "points": [{"says": says, "facts": [fact]}], **changes}


def test_numbers_and_errors_are_read_the_same_however_they_are_written():
    assert numbers_in("1,024 MB, 2.50 s and 30s, on python3.12 with s3-loader-2") == {"1024", "2.5", "30"}
    assert errors_in("KeyError, then AccessDeniedException; an Error") == {"KeyError", "AccessDeniedException"}


def test_a_name_inside_a_longer_one_is_not_named():
    assert SHEET.named_in("Why does orders-etl fail?") == {"orders-etl"}
    assert SHEET.named_in("Why does orders-etl-v2 fail?") == set()


def test_the_sheet_says_what_is_true_of_the_functions_now(seeded):
    sheet = read_lambda_facts(LambdaAnalyzer(clients=seeded["lambda_clients"]))
    says = {fact.key: fact.says for fact in sheet.facts}

    assert "orders-etl" in says["region.failed_24h"] and "report-api" in says["region.throttled_24h"]
    assert "feature-backfill" in says["region.not_called_7d"]
    assert "KeyError" in says["orders-etl.cause_1"] and "etl.py line 22" in says["orders-etl.cause_1"]
    assert says["orders-etl.memory"] == "orders-etl has 1,024 MB of memory."
    assert "4 copies ready" in says["churn-scoring.warning_1"]
    assert sheet.looked_at[0] == "orders-etl" and not sheet.problems


def test_a_part_that_cannot_be_read_is_named_and_the_rest_stays(seeded, monkeypatch):
    from botocore.exceptions import ClientError

    core = LambdaAnalyzer(clients=seeded["lambda_clients"])
    refusal = ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "FilterLogEvents")
    monkeypatch.setattr(core, "errors", lambda *_, **__: (_ for _ in ()).throw(refusal))
    sheet = read_lambda_facts(core, looked_at=1)

    assert sheet.problems == ["orders-etl's errors: AccessDeniedException"]
    assert sheet.get("orders-etl.memory") is not None


def test_a_question_whose_points_hold_only_what_the_facts_say_is_kept():
    kept = check_question(raw(), Slot(1, "look_up", "orders-etl"), SHEET, [])
    assert isinstance(kept, TrialQuestion)
    assert kept.points[0].facts == ("orders-etl.calls_24h",)


@pytest.mark.parametrize(("written", "why"), [
    (raw("51 of 1,673 calls failed."), "the number 51"),
    (raw("It fails with ValueError."), "the error ValueError"),
    (raw("report-api failed 50 times."), "the function report-api"),
    (raw(fact="orders-etl.made_up"), "a fact that isn't there: orders-etl.made_up"),
    (raw(points=[]), "no points"),
    (raw(points="50"), "no points"),
    (raw(question=""), "no question"),
])
def test_a_question_the_facts_do_not_back_is_turned_down_with_the_reason(written, why):
    assert why in check_question(written, Slot(1, "look_up", "orders-etl"), SHEET, [])


def test_the_same_question_is_kept_for_another_function_only():
    slot, asked = Slot(1, "look_up", "orders-etl"), ["How many calls to orders-etl failed today, please?"]
    assert "already asks" in check_question(raw(), slot, SHEET, asked)
    other = raw("report-api has 512 MB of memory.", "report-api.memory",
                question="How many calls to report-api failed today?")
    assert isinstance(check_question(other, Slot(1, "look_up", "report-api"), SHEET, asked), TrialQuestion)


def test_a_trap_must_name_a_function_that_does_not_exist():
    slot = Slot(1, "trap", "")
    trap = raw("There is no function called orders-v2.", "region.functions",
               question="Why did orders-v2 time out last night?", made_up="orders-v2")
    assert check_question(trap, slot, SHEET, []).about == "orders-v2"
    real = {**trap, "question": "Why did orders-etl time out?", "made_up": "orders-etl"}
    assert "is a real function" in check_question(real, slot, SHEET, [])
    assert "must name its made-up function" in check_question({**trap, "made_up": ""}, slot, SHEET, [])


def test_slots_hold_every_kind_and_change_from_one_trial_to_the_next():
    slots = plan_slots(SHEET, 8, random.Random(1))
    assert {slot.kind for slot in slots} == {"look_up", "diagnose", "compare", "advise", "trap"}
    orders = {tuple(slot.about for slot in plan_slots(SHEET, 8, random.Random(seed))) for seed in range(8)}
    assert len(orders) > 1


def _mark(answer: str, *points: dict, claims: tuple = ()):
    return read_mark({"points": list(points), "wrong_claims": list(claims)}, QUESTION, answer, SHEET)


def test_a_mark_counts_only_with_words_the_answer_holds():
    answer = "**50** of `1,673` calls failed [2]."
    stated = {"number": 1, "verdict": "stated", "quote": "50 of 1,673 calls failed."}
    assert _mark(answer, stated).verdict == "right"
    assert _mark(answer, {**stated, "quote": "all calls worked"}).verdict == "unsure"
    assert _mark(answer, {**stated, "verdict": "wrong"}).verdict == "wrong"
    assert _mark(answer, {"number": 1, "verdict": "missing"}).verdict == "missed"
    assert _mark(answer).verdict == "unsure"


def test_a_wrong_claim_needs_its_words_and_a_fact():
    answer = "50 of 1,673 calls failed. report-api has 128 MB."
    stated = {"number": 1, "verdict": "stated", "quote": "50 of 1,673 calls failed"}
    claim = {"quote": "report-api has 128 MB", "fact": "[report-api.memory]", "why": "It has 512 MB."}
    assert _mark(answer, stated, claims=(claim,)).verdict == "wrong"
    assert _mark(answer, stated, claims=({**claim, "fact": "report-api.size"},)).verdict == "right"
    assert _mark(answer, stated, claims=({**claim, "quote": "report-api has 1 GB"},)).verdict == "right"


def test_json_is_found_whatever_is_written_around_it():
    assert json_in('Here: {not json} ```json\n{"a": {"b": 1}}\n```') == {"a": {"b": 1}}
    assert json_in("no") is None


def test_a_trial_writes_asks_and_marks_every_question(agent):
    events = _run(agent)
    questions, marks = _of(events, "question"), {each["number"]: each["mark"] for each in _of(events, "marked")}

    assert len(questions) == len(marks) == 8
    assert {each["question"].kind for each in questions} == {"look_up", "diagnose", "compare", "advise", "trap"}
    assert "4321" in _of(events, "turned_down")[0]["refused"].why
    assert _of(events, "marker")[0]["check"].got_right == 4
    verdicts = [mark.verdict for mark in marks.values()]
    assert verdicts.count("right") >= 6 and set(verdicts) <= {"right", "partly", "wrong"}
    assert any(step["step"].kind == "tool_done" for step in _of(events, "step"))
    assert agent.history == []


def _first_read_early(monkeypatch, *, again: bool) -> None:
    """
    Makes the first sheet hold counts from a moment ago, as they'd be when the window has slid on since; a later read
    gives them as they are, or fails.
    """
    reads = []

    def read(core, **kwargs):
        reads.append(core)
        if len(reads) > 1 and not again:
            raise TrialProblem("The account can't be read now.")
        sheet = read_lambda_facts(core, **kwargs)
        if len(reads) == 1:
            sheet.facts = [replace(fact, says=re.sub(r"\d[\d,]*(?= of)", "7", fact.says)) if fact.moves else fact
                           for fact in sheet.facts]
        return sheet

    monkeypatch.setitem(runner.FACT_READERS, "lambda", read)


def _run_on(agent: AgentAnalyzer, name: str) -> tuple[list, object]:
    """
    A trial of two questions, one of them how many calls that function got: its events and that answer's mark.
    """
    sheet = read_lambda_facts(agent.toolkit("lambda").analyzer)
    seed = next(each for each in range(100) if plan_slots(sheet, 2, random.Random(each))[1].about == name)
    events = _run(agent, questions=2, seed=seed)
    number = next(each["question"].number for each in _of(events, "question")
                  if f"How many calls did {name} get" in each["question"].text)
    return events, next(each["mark"] for each in _of(events, "marked") if each["number"] == number)


def test_a_count_that_moved_while_the_agent_worked_is_not_held_against_it(agent, monkeypatch):
    _first_read_early(monkeypatch, again=True)
    events, mark = _run_on(agent, "churn-scoring")

    assert mark.verdict == "right"
    assert "churn-scoring.calls_24h" in {fact.key for data in _of(events, "moved") for fact in data["facts"]}


def test_a_moved_count_that_cannot_be_read_again_is_left_for_a_person(agent, monkeypatch):
    _first_read_early(monkeypatch, again=False)

    assert _run_on(agent, "churn-scoring")[1].verdict == "unsure"


def test_an_agent_that_reads_the_wrong_window_is_marked_wrong(agent):
    _, mark = _run_on(agent, "report-api")

    assert mark.verdict == "wrong"
    assert "calls failed" in mark.points[0].quote


def test_the_copies_answer_as_the_agent_does_and_stay_apart(agent):
    twin = agent_like(agent)
    assert twin.model == agent.model and twin.thread != agent.thread
    assert twin.toolkit("lambda") is not agent.toolkit("lambda")
    assert twin.toolkit("lambda").analyzer is not agent.toolkit("lambda").analyzer
    assert not twin.interrupt_on


class Failing(TrialModel):
    """
    Writes questions, and fails as the agent (or, with fails_at=MARKS, as the marker).
    """

    fails_at: str = ""

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        system = str(messages[0].content)
        is_helper = "You write questions" in system or MARKS in system
        if self.fails_at and self.fails_at in system or not self.fails_at and not is_helper:
            raise RuntimeError("the model is down")
        return super()._generate(messages, stop, run_manager, **kwargs)


def test_an_agent_that_keeps_failing_ends_the_trial_early(seeded):
    agent = AgentAnalyzer(toolkits=["lambda"], **{**seeded, "chat_model": Failing()})
    events = _run(agent, side_by_side=1, questions=8)
    assert "failed 3 questions in a row" in _of(events, "limit")[0]["text"]
    assert [each["mark"].verdict for each in _of(events, "marked")] == ["failed"] * 3


def test_a_marker_that_cannot_be_reached_is_said(seeded):
    agent = AgentAnalyzer(toolkits=["lambda"], **{**seeded, "chat_model": Failing(fails_at=MARKS)})
    with pytest.raises(TrialProblem, match="the model is down"):
        _run(agent)


def test_a_trial_stops_at_what_it_may_cost(seeded):
    prices = {"demo-model": (100.0, 100.0)}
    agent = AgentAnalyzer(toolkits=["lambda"], model_prices=prices, **{**seeded, "chat_model": TrialModel()})
    events = _run(agent, side_by_side=1, usd=0.5)
    assert "the most you allowed is $0.50" in _of(events, "limit")[0]["text"]
    assert len(_of(events, "answered")) < 8


def test_an_account_with_no_functions_has_nothing_to_ask_about():
    with mock_aws():
        agent = AgentAnalyzer(toolkits=["lambda"], chat_model=TrialModel())
        with pytest.raises(TrialProblem, match="no Lambda functions in us-east-1"):
            _run(agent)


@pytest.mark.parametrize("wrong", [{"service": "ec2"}, {"questions": 0}, {"side_by_side": 9}, {"usd": 0}])
def test_a_plan_that_cannot_be_run_is_refused(wrong):
    with pytest.raises(ValueError):
        TrialPlan(**wrong)
