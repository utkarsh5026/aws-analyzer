"""
What a test's events (TrialEvent) say to the page, as plain JSON. Pure.
"""

from __future__ import annotations

import json
from typing import Any

from aws_analyzer._kit.datasets import json_value
from aws_analyzer._kit.text import _clip
from aws_analyzer.agent import AgentAnswer, ToolCall
from aws_analyzer.agent.answers import AgentStep
from aws_analyzer.agent.view import _coverage_text, answer_tree
from aws_analyzer.agent.window.chat import _tool_words

from .trials import FactSheet, Mark, Slip, TrialEvent, TrialQuestion
from .trials.values import Place, near

THOUGHT_CHARACTERS = 600
RESULT_CHARACTERS = 20_000


def _call_state(call: ToolCall, is_running: bool) -> str:
    if is_running:
        return "running"
    if call.refused:
        return "refused"
    return "failed" if call.error else "done"


def call_json(call: ToolCall, *, is_running: bool = False) -> dict[str, Any]:
    """
    One tool call: what it does in plain words, the call as written, how it went, what it found and covered, and what
    it handed the model (cut when it's long).
    """
    result = "" if call.result is None else json.dumps(json_value(call.result), indent=2, default=str)
    covered = _coverage_text(call)
    return {"key": call.key, "ref": call.ref, "words": _tool_words(call, running=is_running), "code": call.brief,
            "state": _call_state(call, is_running), "seconds": round(call.seconds, 2), "summary": call.summary,
            "error": call.error or "", "covered": "" if covered == "-" else covered,
            "result": result[:RESULT_CHARACTERS], "is_cut": len(result) > RESULT_CHARACTERS}


def step_json(step: AgentStep) -> dict[str, Any]:
    """
    What the agent just did: a thought in its own words, or a tool call as it starts or ends.
    """
    shown: dict[str, Any] = {"kind": step.kind, "text": _clip(step.text, THOUGHT_CHARACTERS) if step.text else ""}
    if step.call is not None:
        shown["call"] = call_json(step.call, is_running=step.kind == "tool")
    return shown


def answer_json(answer: AgentAnswer, unbacked: list[str]) -> dict[str, Any]:
    """
    An answer: its markdown as nodes (answer_tree), its findings, its numbers, why it failed when it did, and the names
    and numbers in it that no tool returned.
    """
    return {"nodes": answer_tree(answer.text) if answer.text else [], "error": answer.error or "",
            "findings": [{"tone": finding.level, "says": finding.message} for finding in answer.findings],
            "calls": [call_json(call) for call in answer.calls], "aws_reads": sum(answer.aws_calls.values()),
            "tokens": answer.input_tokens + answer.output_tokens, "cost": answer.cost,
            "seconds": round(answer.seconds, 2), "was_rechecked": answer.recheck is not None, "unbacked": unbacked}


def _sheet_json(sheet: FactSheet) -> dict[str, Any]:
    return {"place": sheet.place, "read_at": sheet.read_at, "names": len(sheet.names), "looked_at": sheet.looked_at,
            "problems": sheet.problems,
            "facts": [{"key": fact.key, "about": fact.about, "says": fact.says} for fact in sheet.facts]}


def _question_json(question: TrialQuestion) -> dict[str, Any]:
    return {"number": question.number, "kind": question.kind, "about": question.about, "text": question.text,
            "points": [{"says": point.says, "facts": list(point.facts)} for point in question.points]}


def _mark_json(mark: Mark) -> dict[str, Any]:
    return {"verdict": mark.verdict, "why": mark.why,
            "points": [{"verdict": point.verdict, "quote": point.quote} for point in mark.points],
            "wrong_claims": [{"quote": claim.quote, "fact": claim.fact, "why": claim.why}
                             for claim in mark.wrong_claims]}


def _place_json(place: Place) -> dict[str, Any]:
    return {"call": place.call.key, "ref": place.call.ref, "code": place.call.brief, "path": place.path,
            "holds": near(place.holds, place.value), "value": place.value}


def _slip_json(slip: Slip) -> dict[str, Any]:
    return {"cause": slip.cause, "why": slip.why, "point": slip.point, "claim": slip.claim, "truth": list(slip.truth),
            "said": list(slip.said), "truth_at": [_place_json(place) for place in slip.truth_at],
            "said_at": [_place_json(place) for place in slip.said_at],
            "elsewhere": _place_json(slip.elsewhere) if slip.elsewhere else None}


def event_json(event: TrialEvent) -> dict[str, Any]:
    """
    An event's data for the page (TrialEvent lists the kinds).
    """
    data = event.data
    match event.kind:
        case "facts":
            return _sheet_json(data["sheet"])
        case "question":
            return _question_json(data["question"])
        case "turned_down":
            return {"text": data["refused"].text, "why": data["refused"].why}
        case "step":
            return {"number": data["number"], "step": step_json(data["step"])}
        case "answered":
            return {"number": data["number"], "answer": answer_json(data["answer"], data["unbacked"])}
        case "moved":
            return {"facts": [{"key": fact.key, "says": fact.says} for fact in data["facts"]]}
        case "marked":
            return {"number": data["number"], "mark": _mark_json(data["mark"]),
                    "slips": [_slip_json(slip) for slip in data["slips"]]}
        case "diagnosed":
            return {"number": data["number"], "slips": [_slip_json(slip) for slip in data["slips"]]}
        case "marker":
            check = data["check"]
            return {"given": check.given, "got_right": check.got_right, "mistakes": list(check.mistakes)}
        case _:
            return dict(data)
