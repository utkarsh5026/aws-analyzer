"""
Why an answer isn't right (agent_lab.trials.diagnosis), on answers whose tool results are written here: each cause, and that a
value is found however a tool and a sentence write it.
"""

from __future__ import annotations

import pytest

from agent_lab.events import event_json
from agent_lab.trials import Fact, FactSheet, Mark, Point, PointMark, TrialEvent, TrialQuestion, WrongClaim, diagnose
from agent_lab.trials.lambda_facts import FUNCTIONS
from agent_lab.trials.values import Returned, values_in, window_hours
from aws_analyzer.agent import AgentAnswer, ToolCall

SHEET = FactSheet(FUNCTIONS, "us-east-1", "2026-12-25T10:00:00+00:00", names=["orders-etl", "report-api"], facts=[
    Fact("orders-etl.calls_24h", "orders-etl",
         "orders-etl in the last 24 hours: 50 of 1,673 calls failed (3.0%).", moves=True),
    Fact("orders-etl.speed", "orders-etl", "orders-etl's median run takes 44,405 ms (44.4 s)."),
    Fact("orders-etl.memory", "orders-etl", "orders-etl has 1,024 MB of memory.")])
CALLS = "orders-etl.calls_24h"
ASKED = "How many calls to orders-etl failed in the last 24 hours?"
HEALTH = {"function": "orders-etl", "cloudwatch": {"errors": 50, "calls": 1673}, "causes": [{"kind": "KeyError", "count": 41}]}


def call(result: dict | None = None, **changes) -> ToolCall:
    settings = {"args": {"function": "orders-etl", "since": "24h"}, "result": result, "ref": 1, **changes}
    return ToolCall(settings.pop("name", "function_errors"), **settings)


def why(said: str, *calls: ToolCall, verdict: str = "wrong", others: tuple[ToolCall, ...] = (), **about: str):
    """
    The slip of an answer of one sentence to a question with one point; `about` changes the question (asked), its point
    and the fact that rests on.
    """
    asked, fact = about.get("asked", ASKED), about.get("fact", CALLS)
    point = about.get("point", "50 of 1,673 calls failed.")
    question = TrialQuestion(1, "look_up", "orders-etl", asked, (Point(point, (fact,)),))
    answer = AgentAnswer(question=asked, text=said, calls=list(calls))
    mark = Mark((PointMark(verdict, said if verdict == "wrong" else ""),))
    return diagnose(question, answer, mark, SHEET, others)[0]


def test_a_value_no_tool_returned_is_made_up():
    slip = why("**97** of 1,673 calls failed [1].", call(HEALTH))
    assert slip.cause == "made_up" and slip.said == ("97",) and slip.truth == ("50",)
    assert [(place.path, place.value) for place in slip.truth_at] == [("cloudwatch.errors", "50")]
    assert "The right one, 50, was in what it read" in slip.why and not slip.said_at


def test_another_value_its_tools_returned_is_misread():
    slip = why("41 of 1,673 calls failed.", call(HEALTH))
    assert slip.cause == "misread" and slip.said_at[0].path == "causes[0].count"


def test_what_its_tools_gave_and_the_lab_read_otherwise_is_not_the_models_doing():
    slip = why("52 of 1,900 calls failed.", call({"cloudwatch": {"errors": 52, "calls": 1900}}))
    assert slip.cause == "disagree" and not slip.truth_at


def test_a_value_the_fact_holds_of_something_else_is_a_mix_up_the_tool_leaves_open():
    facts = [Fact("etl.files", "orders-etl", "37 files are indexed as they are now. By its record alone 39 are.")]
    sheet = FactSheet(FUNCTIONS, "here", "now", names=["orders-etl"], facts=facts)
    question = TrialQuestion(1, "look_up", "orders-etl", "How many files are up to date?",
                             (Point("37 files are up to date.", ("etl.files",)),))
    said = "39 files are up to date."
    answer = AgentAnswer(question=question.text, text=said, calls=[call({"indexed": 39, "files": 39})])
    slip = diagnose(question, answer, Mark((PointMark("wrong", said),)), sheet)[0]
    assert slip.cause == "disagree" and "mean different things" in slip.why


def test_only_what_the_facts_do_not_state_is_held_against_it():
    assert why("97 of 1,673 calls failed (3.0%).", call({**HEALTH, "pct": 3.0})).said == ("97",)


def test_a_total_it_added_up_is_told_from_one_it_made_up():
    rows = {"functions": [{"calls": 700, "errors": 30}, {"calls": 900, "errors": 31}]}
    assert why("61 of 1,600 calls failed.", call(rows)).cause == "worked_out"


def test_another_window_is_the_agents_doing_only_when_the_question_names_one():
    week = call({"cloudwatch": {"errors": 400, "calls": 9000}}, args={"function": "orders-etl", "since": "7d"})
    slip = why("400 of 9,000 calls failed.", week)
    assert slip.cause == "other_window" and "last 7 days" in slip.why and "24 hours" in slip.why
    assert why("400 of 9,000 calls failed.", week, asked="How many calls to orders-etl failed?").cause == "vague"


def test_a_point_left_out_was_in_its_hands_or_never_read():
    assert why("It fails now and then.", call(HEALTH), verdict="missing").cause == "left_out"
    unread = call({"function": "orders-etl", "timeout_s": 900})
    assert why("It fails now and then.", unread, verdict="missing").cause == "not_returned"
    slip = why("It fails now and then.", unread, verdict="missing", others=(call(HEALTH, name="function_health"),))
    assert slip.cause == "wrong_tool" and slip.elsewhere.call.name == "function_health"


@pytest.mark.parametrize(("broken", "said"), [({"error": "AccessDeniedException"}, "failed: AccessDenied"),
                                              ({"refused": "tool_calls"}, "wasn't run (tool_calls)"),
                                              ({"result": {"lines": 9}, "coverage": {"cut_short": True}}, "cut short")])
def test_a_read_that_broke_is_said(broken, said):
    slip = why("I couldn't tell.", call(**{"result": None, **broken}), verdict="missing")
    assert slip.cause == "read_failed" and said in slip.why


def test_an_answer_without_a_call_never_looked():
    assert why("97 of 1,673 calls failed.").cause == "no_look"
    assert why("I don't know.", verdict="missing").cause == "no_look"


def test_the_marker_is_doubted_when_the_answer_does_say_it():
    slow = {"point": "Its median run takes 44,405 ms.", "fact": "orders-etl.speed", "asked": "How slow is orders-etl?"}
    tool = call({"median_ms": 44405.3})
    assert why("The median run takes 44.4 s.", tool, verdict="missing", **slow).cause == "marker"
    assert why("The median run takes 44.4 s.", tool, **slow).cause == "marker"
    assert why("50 of 1,673 calls failed.", call(HEALTH), verdict="unsure").cause == "unsettled"


def test_words_without_a_value_are_not_traced():
    assert why("It never fails.", call(HEALTH)).cause == "untraced"


def test_another_wrong_claim_is_followed_by_what_is_true_of_it():
    question = TrialQuestion(1, "look_up", "orders-etl", ASKED, (Point("50 of 1,673 calls failed.", (CALLS,)),))
    text = "50 of 1,673 calls failed. It has 128 MB of memory."
    mark = Mark((PointMark("stated", "50 of 1,673 calls failed."),),
                (WrongClaim("It has 128 MB of memory", "orders-etl.memory", "It has 1,024 MB."),))
    answer = AgentAnswer(question=ASKED, text=text, calls=[call({**HEALTH, "memory_mb": 1024})])
    slips = diagnose(question, answer, mark, SHEET)
    assert [(slip.point, slip.claim, slip.cause, slip.truth) for slip in slips] == [(0, 0, "made_up", ("1,024 MB",))]


def test_an_answer_that_failed_says_why():
    question = TrialQuestion(1, "look_up", "orders-etl", ASKED, (Point("50 calls failed.", (CALLS,)),))
    slips = diagnose(question, AgentAnswer(question=ASKED), Mark(why="The key was refused."), SHEET)
    assert [(slip.cause, slip.why) for slip in slips] == [("no_answer", "The key was refused.")]


def test_a_small_number_is_found_only_where_it_fits():
    returned = Returned([call({"retries": 3, "errors": 3}), call({"name": "report-api", "errors": 3})], SHEET)
    three = values_in("3 calls failed.", SHEET)[0]
    assert [place.path for place in returned.places(three, "3 calls failed.", {"orders-etl"})] == ["errors"]


@pytest.mark.parametrize(("one", "other"), [("44,405 ms", "44.4 s"), ("1,024 MB", "1 GB"), ("2026-12-25T10:00:12Z",
                                                                                           "2026-12-25 10:00 UTC")])
def test_a_value_is_the_same_however_it_is_written(one, other):
    assert values_in(one, SHEET)[0].same_as(values_in(other, SHEET)[0])


def test_windows_and_citations_are_not_values():
    assert values_in("None in the last 24 hours [3].", SHEET) == []
    assert (window_hours("over the past week"), window_hours("failed today"), window_hours("its memory")) == (168, 24, None)


def test_the_page_gets_a_long_text_cut_round_the_value():
    log = {"message": "x " * 200 + "1673 calls and 50 errors" + " y" * 200}
    slip = why("97 of 1,673 calls failed.", call(log))
    sent = event_json(TrialEvent("diagnosed", {"number": 1, "slips": (slip,)}))["slips"][0]
    assert sent["cause"] == "made_up" and "50 errors" in sent["truth_at"][0]["holds"]
    assert len(sent["truth_at"][0]["holds"]) < 170
