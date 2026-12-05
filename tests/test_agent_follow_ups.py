"""
The questions the agent offers to ask next (follow_ups=True, the default): the model writes them in its reply, the
agent keeps the ones not already asked, saved chats keep them, and follow_ups=False leaves them out of the reply's
shape and the prompt.
"""

import pytest
import test_agent
from test_agent import REGION, Notes, calls, scripted, system_text

from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.agent.answers import REPLY_SCHEMA, AgentAnswer, AgentFinding
from aws_analyzer.agent.chats import answer_from_record, answer_record
from aws_analyzer.agent.follow_ups import (
    MOST_FOLLOW_UPS, from_findings, kept_questions, next_questions, parse_follow_ups, reply_schema,
)

aws = test_agent.aws


def notes_agent(model, **settings):
    settings = {"plan": False, "mcp": False, "runbooks": False, "verify": False, **settings}
    return AgentAnalyzer(region=REGION, chat_model=model, toolkits=[Notes], **settings)


def replies(answer, follow_ups):
    return calls(("final_answer", {"answer": answer, "findings": [], "follow_ups": follow_ups}))


def test_the_reply_asks_for_follow_ups_only_when_they_are_on():
    assert "follow_ups" in reply_schema()["properties"]
    assert reply_schema()["required"] == ["answer", "findings", "follow_ups"]
    assert reply_schema(follow_ups=False) is REPLY_SCHEMA
    assert "follow_ups" not in REPLY_SCHEMA["properties"]


@pytest.mark.parametrize("reply, questions", [
    ({"follow_ups": ["What changed?", "  Which   events were lost? "]}, ["What changed?", "Which events were lost?"]),
    ({"follow_ups": "1. What changed?\n- Who called it?\n\n"}, ["What changed?", "Who called it?"]),
    ({"follow_ups": [{"question": "What changed?"}, {"text": "Why?"}, 3, None, ""]}, ["What changed?", "Why?"]),
    ({"follow_ups": None}, []),
    ({"answer": "no follow-ups at all"}, []),
    ("not a reply", []),
])
def test_follow_ups_are_read_forgivingly(reply, questions):
    assert parse_follow_ups(reply) == questions


def test_a_question_already_asked_or_said_twice_is_left_out():
    asked = ["Which Lambda failed last night?"]
    offered = ["which lambda failed last night", "What changed at 02:05?", "What changed at 02:05", "Who called it?",
               "Is it still failing?", "Anything else?"]

    kept = kept_questions(offered, asked)

    assert kept == ["What changed at 02:05?", "Who called it?", "Is it still failing?"]
    assert len(kept) == MOST_FOLLOW_UPS


def test_without_follow_ups_from_the_model_the_findings_give_them():
    findings = [AgentFinding("warn", "etl fails", "LambdaView().errors('etl')", "its errors, by cause"),
                AgentFinding("info", "no call here")]
    answer = AgentAnswer("Which failed?", text="etl failed.", findings=findings)

    assert from_findings(findings) == ["Show me its errors, by cause"]
    assert next_questions(answer, []) == ["Show me its errors, by cause"]


@pytest.mark.parametrize("change", [{"error": "boom"}, {"stopped": "stopped"}, {"text": ""}])
def test_an_answer_that_went_wrong_offers_nothing(change):
    answer = AgentAnswer("Which failed?", text="etl failed.", follow_ups=["What changed?"])
    for name, value in change.items():
        setattr(answer, name, value)

    assert next_questions(answer, []) == []


def test_an_answer_cut_short_by_a_limit_still_offers_them():
    answer = AgentAnswer("Which failed?", text="etl failed.", follow_ups=["What changed?"], stopped="tool_calls")

    assert next_questions(answer, []) == ["What changed?"]


def test_the_model_writes_follow_ups_and_the_next_answer_drops_one_already_asked(aws):
    model = scripted(
        calls(("read_note", {"name": "plan"})),
        replies("The plan is to ship it.", ["What are the other notes?", "When was the plan written?"]),
        replies("There's also *plans*.", ["When was the plan written?", "What are the other notes?",
                                          "What does plans say?"]),
    )
    core = notes_agent(model)

    first = core.ask("What's the plan?")
    second = core.ask("What are the other notes?")

    assert first.follow_ups == ["What are the other notes?", "When was the plan written?"]
    assert second.follow_ups == ["When was the plan written?", "What does plans say?"]
    assert "In `follow_ups`, write two or three questions" in system_text(model)


def test_follow_ups_false_leaves_them_out(aws):
    model = scripted(replies("The plan is to ship it.", ["What are the other notes?"]))
    core = notes_agent(model, follow_ups=False)

    answer = core.ask("What's the plan?")

    assert answer.text == "The plan is to ship it." and answer.follow_ups == []
    assert "follow_ups" not in system_text(model)


def test_a_saved_chat_keeps_its_follow_ups():
    answer = AgentAnswer("Which failed?", text="etl failed.", follow_ups=["What changed?", "Who called it?"])

    assert answer_from_record(answer_record(answer)).follow_ups == ["What changed?", "Who called it?"]
