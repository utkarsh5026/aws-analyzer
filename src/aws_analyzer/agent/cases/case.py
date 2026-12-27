"""
An investigation's result as data (pure): the chain from what caused a problem to what the user sees, how to fix it,
what was ruled out and what stays unexplained. case_of() reads what the model sent, forgiving about its shape, and
checked_case() holds it to what its tool calls returned: a step that names no check that worked is a guess and says so,
a cause ruled out by a check that failed or was cut short isn't ruled out, and a cause is only 'found' when a check
shows it.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any, Callable, Iterable

from ..._kit.text import _clip
from ..answers import CASE_TOOL, ToolCall, refs_in

STATUSES = ("looking", "found", "likely", "not_found", "harmless")
STEP_KINDS = ("change", "code", "setting", "permission", "error", "data", "traffic", "resource", "cost", "impact",
              "other")
ROLES = ("cause", "step", "effect", "aside")

_MOST_STEPS = 12
_MOST_LINKS = 24
_MOST_FIXES = 6
_MOST_NOTES = 8
_TITLE_CHARACTERS = 120
_HEADLINE_CHARACTERS = 200
_TEXT_CHARACTERS = 700
_WHEN_CHARACTERS = 60
_CODE_CHARACTERS = 2_000
_PROBLEMS_SAID = 8


@dataclass(frozen=True)
class CaseStep:
    """
    One thing on the way from the cause to what the user sees: what happened, in a few words (`title`), its detail, its
    kind (STEP_KINDS), its part in the chain (ROLES), when, and the refs of the tool calls that show it. `is_guess`: no
    check shows it, or it says something none returned.
    """

    id: str
    title: str
    detail: str = ""
    kind: str = "other"
    role: str = "step"
    when: str = ""
    evidence: tuple[int, ...] = ()
    is_guess: bool = False


@dataclass(frozen=True)
class CaseLink:
    """
    One step leading to another, and how, in a few words.
    """

    start: str
    end: str
    says: str = ""


@dataclass(frozen=True)
class CaseFix:
    """
    Something to do, and why: a command to copy, or a change to a file (its lines `before` and `after`). Never run.
    """

    title: str
    why: str = ""
    command: str = ""
    file: str = ""
    before: str = ""
    after: str = ""
    evidence: tuple[int, ...] = ()


@dataclass(frozen=True)
class CaseNote:
    """
    A cause ruled out, or something the case doesn't explain, with the checks behind it.
    """

    text: str
    evidence: tuple[int, ...] = ()


@dataclass(frozen=True)
class AgentCase:
    """
    What an investigation has found so far.

        status       'looking' while it works; then 'found' (a check shows the cause), 'likely' (it fits, but no check
                     proves it), 'not_found' or 'harmless' (nothing needs doing)
        headline     what's behind it, in a sentence
        detail       what that means for the user
        steps, links the chain from the cause to what the user sees
        fixes        what to do, the most useful first
        ruled_out    what it checked that isn't the cause
        unexplained  what this doesn't explain
        explains     the page's problems it explains, by their numbers in the request (from 1)
        explained    those problems, as the page words them
        doubts       names and numbers its headline, notes or fixes give that no tool returned
    """

    status: str = "looking"
    headline: str = ""
    detail: str = ""
    steps: tuple[CaseStep, ...] = ()
    links: tuple[CaseLink, ...] = ()
    fixes: tuple[CaseFix, ...] = ()
    ruled_out: tuple[CaseNote, ...] = ()
    unexplained: tuple[CaseNote, ...] = ()
    explains: tuple[int, ...] = ()
    explained: tuple[str, ...] = ()
    doubts: tuple[str, ...] = ()


def _refs_schema(what: str) -> dict[str, Any]:
    return {"type": "array", "items": {"type": "integer"}, "description": what}


def _text_schema(what: str) -> dict[str, Any]:
    return {"type": "string", "description": what}


def _list_schema(what: str, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    return {"type": "array", "description": what,
            "items": {"type": "object", "properties": properties, "required": required}}


_EVIDENCE = "The refs of the tool results that show it: [3, 5]. Without one it's shown to the user as a guess."
CASE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "status": {"type": "string", "enum": list(STATUSES),
                   "description": "looking: still working. found: a tool result shows the cause. likely: the cause "
                                  "fits but nothing proves it. not_found: you couldn't find it. harmless: nothing "
                                  "needs doing."},
        "headline": _text_schema("What's behind it, in one plain sentence. While looking, what you suspect so far."),
        "detail": _text_schema("What that means for the user, in one or two sentences: what's lost, late or paid for."),
        "steps": _list_schema(
            "The chain from the cause to what the user sees, a few steps, each one thing that happened.",
            {"id": _text_schema("A short name for links to use: 'change', 'keyerror'."),
             "title": _text_schema("What happened, in at most ten words."),
             "detail": _text_schema("The fact that shows it, with its number, name or line, in one sentence."),
             "kind": {"type": "string", "enum": list(STEP_KINDS)},
             "role": {"type": "string", "enum": list(ROLES),
                      "description": "cause: where it starts. effect: what the user sees. step: between them. aside: "
                                     "found on the way, not part of the chain."},
             "when": _text_schema("When, if it matters: '24 Dec, 14:02 UTC'."),
             "evidence": _refs_schema(_EVIDENCE),
             "guess": {"type": "boolean", "description": "true when you think so but no tool result shows it."}},
            ["id", "title", "role"]),
        "links": _list_schema(
            "Which step leads to which.",
            {"from": _text_schema("A step's id."), "to": _text_schema("A step's id."),
             "says": _text_schema("How, in at most four words, or empty.")}, ["from", "to"]),
        "fixes": _list_schema(
            "What to do, in order, once you know the cause. The user copies these: nothing runs them.",
            {"title": _text_schema("What to do, starting with a verb."),
             "why": _text_schema("What it changes, and what to check or be careful about first."),
             "command": _text_schema("An AWS CLI command with the real names filled in, or empty."),
             "file": _text_schema("The file to change, when the fix is in code."),
             "before": _text_schema("The lines as they are in that file."),
             "after": _text_schema("The lines as they should be."),
             "evidence": _refs_schema("The refs of the tool results it rests on.")}, ["title"]),
        "ruled_out": _list_schema(
            "What you checked that isn't the cause.",
            {"text": _text_schema("What it isn't, and what shows that."), "evidence": _refs_schema(
                "The refs of the tool results that rule it out. Needed: without one it isn't ruled out.")},
            ["text", "evidence"]),
        "unexplained": _list_schema(
            "What this doesn't explain, or what you couldn't check.",
            {"text": _text_schema("What's left open."), "evidence": _refs_schema("The refs of what you saw of it.")},
            ["text"]),
        "explains": {"type": "array", "items": {"type": "integer"},
                     "description": "The numbers of the page's problems this explains, from the request."},
    },
    "required": ["status", "headline"],
}


def _one_line(value: Any, most: int) -> str:
    """
    A text the model sent, on one line and clipped.
    """
    return _clip(" ".join(str(value or "").split()), most)


def _fix_code(value: Any) -> str:
    return _clip(str(value or "").strip("\n"), _CODE_CHARACTERS)


def _one_of(value: Any, allowed: tuple[str, ...], default: str) -> str:
    word = str(value or "").strip().lower()
    return word if word in allowed else default


def _dicts(value: Any, most: int) -> list[dict[str, Any]]:
    """
    The dicts of a list the model sent, a lone text read as {'text': ...}, at most `most`.
    """
    items = value if isinstance(value, (list, tuple)) else []
    read = [{"text": item, "title": item} if isinstance(item, str) else item for item in items]
    return [item for item in read if isinstance(item, dict)][:most]


def _refs(item: dict[str, Any]) -> tuple[int, ...]:
    return tuple(refs_in(item.get("evidence")))


def _steps_of(value: Any) -> tuple[CaseStep, ...]:
    """
    The steps with a title, each with an ID of its own.
    """
    steps: dict[str, CaseStep] = {}
    for number, item in enumerate(_dicts(value, _MOST_STEPS), 1):
        title = _one_line(item.get("title"), _TITLE_CHARACTERS)
        if not title:
            continue
        key = _one_line(item.get("id"), _WHEN_CHARACTERS) or f"step-{number}"
        if key in steps:
            key = f"{key}-{number}"
        steps[key] = CaseStep(key, title, _one_line(item.get("detail"), _TEXT_CHARACTERS),
                              _one_of(item.get("kind"), STEP_KINDS, "other"), _one_of(item.get("role"), ROLES, "step"),
                              _one_line(item.get("when"), _WHEN_CHARACTERS), _refs(item),
                              bool(item.get("guess") or item.get("is_guess")))
    return tuple(steps.values())


def _links_of(value: Any) -> tuple[CaseLink, ...]:
    links = [CaseLink(_one_line(item.get("from", item.get("start")), _WHEN_CHARACTERS),
                      _one_line(item.get("to", item.get("end")), _WHEN_CHARACTERS),
                      _one_line(item.get("says"), _WHEN_CHARACTERS)) for item in _dicts(value, _MOST_LINKS)]
    return tuple({(link.start, link.end): link for link in links}.values())


def _fixes_of(value: Any) -> tuple[CaseFix, ...]:
    fixes = [CaseFix(_one_line(item.get("title"), _HEADLINE_CHARACTERS), _one_line(item.get("why"), _TEXT_CHARACTERS),
                     _fix_code(item.get("command")), _one_line(item.get("file"), _HEADLINE_CHARACTERS),
                     _fix_code(item.get("before")), _fix_code(item.get("after")), _refs(item))
             for item in _dicts(value, _MOST_FIXES)]
    return tuple(fix for fix in fixes if fix.title)


def _notes_of(value: Any) -> tuple[CaseNote, ...]:
    notes = [CaseNote(_one_line(item.get("text"), _TEXT_CHARACTERS), _refs(item)) for item in _dicts(value, _MOST_NOTES)]
    return tuple(note for note in notes if note.text)


def _step_words(value: Any) -> tuple[str, ...]:
    return tuple(str(item) for item in value) if isinstance(value, (list, tuple)) else ()


def case_of(sent: Any) -> AgentCase | None:
    """
    The case in what the model sent (CASE_SCHEMA's shape), or in a saved answer, forgiving about both: a missing list
    is empty, an unknown status is 'looking'. None when it says nothing.
    """
    if not isinstance(sent, dict):
        return None
    headline = _one_line(sent.get("headline"), _HEADLINE_CHARACTERS)
    steps = _steps_of(sent.get("steps"))
    if not headline and not steps:
        return None
    return AgentCase(
        _one_of(sent.get("status"), STATUSES, "looking"), headline or steps[0].title,
        _one_line(sent.get("detail"), _TEXT_CHARACTERS), steps, _links_of(sent.get("links")), _fixes_of(sent.get("fixes")),
        _notes_of(sent.get("ruled_out")), _notes_of(sent.get("unexplained")), tuple(refs_in(sent.get("explains"))),
        _step_words(sent.get("explained")), _step_words(sent.get("doubts")))


def _shows(call: ToolCall | None) -> bool:
    """
    Whether a call can back a step: it ran, returned something, and is a read rather than the agent's own words. One
    that couldn't read a part of it (its result's `errors`) still shows what it did read.
    """
    if call is None or call.is_own_words:
        return False
    result = call.result if isinstance(call.result, dict) else {}
    is_partial = call.refused is None and bool(result.get("errors")) and "error" not in result
    return call.ok or is_partial


def _is_whole(call: ToolCall) -> bool:
    return call.ok and not (call.coverage or {}).get("cut_short")


class _Checking:
    """
    One case being held to the conversation's calls (`calls`, by ref); `unsaid(text)` gives the names and numbers in a
    text that no tool returned. `problems` collects what to tell the model.
    """

    def __init__(self, calls: dict[int, ToolCall], unsaid: Callable[[str], list[str]]):
        self.calls = calls
        self.unsaid = unsaid
        self.problems: list[str] = []

    def backing(self, evidence: Iterable[int], what: str) -> tuple[int, ...]:
        """
        The refs whose calls can back `what`, among `evidence`: a helper's is the reads that helper made.
        """
        shown = {ref: self._reads_behind(ref) for ref in evidence}
        kept = tuple(dict.fromkeys(read for reads in shown.values() for read in reads))
        lost = [ref for ref, reads in shown.items() if not reads]
        if lost:
            named = ", ".join(f"[{ref}]" for ref in lost)
            self.problems.append(f"{what} cites {named}, which is no read of yours that worked.")
        return kept

    def _reads_behind(self, ref: int) -> list[int]:
        """
        The reads that worked behind a ref: the call itself, or for a task handed to a helper, the calls it made.
        """
        call = self.calls.get(ref)
        if call is not None and call.is_investigation:
            return [made.ref for made in self.calls.values() if made.within == ref and _shows(made)]
        return [ref] if _shows(call) else []

    def step(self, step: CaseStep) -> CaseStep:
        named = f"Step {step.id!r}"
        evidence = self.backing(step.evidence, named)
        unsaid = self.unsaid(f"{step.title}\n{step.detail}")
        if unsaid:
            self.problems.append(f"{named} says {', '.join(unsaid)}, which no tool returned.")
        if not evidence and not step.is_guess:
            self.problems.append(f"{named} cites no tool result, so it's shown as a guess: check it, or leave it out.")
        return replace(step, evidence=evidence, is_guess=step.is_guess or not evidence or bool(unsaid))

    def ruled_out(self, notes: Iterable[CaseNote]) -> tuple[CaseNote, ...]:
        """
        The causes a whole read rules out; the others are left out, since nothing shows they aren't the cause.
        """
        kept = []
        for note in notes:
            named = f"Ruled out {_clip(note.text, _WHEN_CHARACTERS)!r}"
            evidence = tuple(ref for ref in self.backing(note.evidence, named) if _is_whole(self.calls[ref]))
            if evidence:
                kept.append(replace(note, evidence=evidence))
            else:
                self.problems.append(f"{named}: no complete read shows that, so it was left out. Check it, or put it "
                                     "under unexplained.")
        return tuple(kept)

    def links(self, case: AgentCase) -> tuple[CaseLink, ...]:
        known = {step.id for step in case.steps}
        kept = [link for link in case.links if {link.start, link.end} <= known and link.start != link.end]
        for link in case.links:
            if link not in kept:
                self.problems.append(f"The link from {link.start!r} to {link.end!r} doesn't join two of your steps.")
        return tuple(kept)

    def status(self, case: AgentCase) -> str:
        """
        The status its checks allow: 'found' needs a cause a check shows, 'harmless' something checked.
        """
        has_shown_cause = any(step.role == "cause" and not step.is_guess for step in case.steps)
        if case.status == "found" and not has_shown_cause:
            self.problems.append("status is 'likely', not 'found': no step with role 'cause' has a check that shows it.")
            return "likely"
        is_backed = any(step.evidence for step in case.steps) or bool(case.ruled_out)
        if case.status == "harmless" and not is_backed:
            self.problems.append("status is 'not_found', not 'harmless': no check here shows nothing is wrong.")
            return "not_found"
        return case.status

    def doubts(self, case: AgentCase) -> tuple[str, ...]:
        """
        What the rest of the case says that no tool returned.
        """
        said = [case.headline, case.detail, *(note.text for note in (*case.ruled_out, *case.unexplained)),
                *(f"{fix.title}\n{fix.why}" for fix in case.fixes)]
        found = tuple(dict.fromkeys(word for text in said for word in self.unsaid(text)))
        if found:
            self.problems.append(f"The headline, notes or fixes say {', '.join(found)}, which no tool returned: copy "
                                 "what the tools gave, or take it out.")
        return found


def checked_case(case: AgentCase, calls: dict[int, ToolCall],
                 unsaid: Callable[[str], list[str]]) -> tuple[AgentCase, list[str]]:
    """
    The case with only what its checks hold up, and what to tell the model to put right, at most a few at once.
    `calls` are the conversation's, by ref; unsaid(text) the names and numbers in a text that no tool returned.
    """
    checking = _Checking(calls, unsaid)
    checked = replace(case, steps=tuple(checking.step(step) for step in case.steps),
                      ruled_out=checking.ruled_out(case.ruled_out),
                      fixes=tuple(replace(fix, evidence=checking.backing(fix.evidence, f"Fix {fix.title!r}"))
                                  for fix in case.fixes),
                      unexplained=tuple(replace(note, evidence=checking.backing(note.evidence, "An unexplained note"))
                                        for note in case.unexplained))
    checked = replace(checked, links=checking.links(checked))
    checked = replace(checked, status=checking.status(checked), doubts=checking.doubts(checked))
    return checked, checking.problems[:_PROBLEMS_SAID]


__all__ = ["CASE_SCHEMA", "CASE_TOOL", "ROLES", "STATUSES", "STEP_KINDS", "AgentCase", "CaseFix", "CaseLink",
           "CaseNote", "CaseStep", "case_of", "checked_case"]
