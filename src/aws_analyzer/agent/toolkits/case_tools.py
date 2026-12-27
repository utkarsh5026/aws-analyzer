"""
The Case toolkit: show_case, which shows the user what an investigation has found so far as a case that fills in while
the agent works (cases/case.py): the chain from the cause to what they see, how to fix it, what was ruled out and what
stays unexplained. It reads nothing from AWS. Each time it's called the case is held to what the other tools returned, and
the model is told what doesn't hold up. Only an agent that investigates a page's problem has it (for_cases()).
"""

from __future__ import annotations

from dataclasses import replace
from typing import TYPE_CHECKING, Any, Callable, Sequence

import boto3

from ..._kit.fmt import _plural
from ..answers import AgentAnswer, AgentStep
from ..budget import Budget
from ..cases import CASE_SCHEMA, AgentCase, case_of, checked_case
from ..grounding import calls_by_ref, unsaid_in
from ..results import without_secrets
from .base import Toolkit

if TYPE_CHECKING:
    from ..analyzer import AgentAnalyzer

_NOTE = "The user sees this now. Call it again with the whole case whenever you learn more: it replaces this one."


class CaseToolkit(Toolkit):
    """
    show_case, for an agent that investigates what a page shows wrong: `issues`, the page's problems as it words them,
    in the order the request numbers them. No analyzer and no AWS reads.
    """

    name = "case"
    title = "Investigation"
    reads = {"show_case": ()}
    view = "AgentView"

    def __init__(self, issues: Sequence[str] = ()):
        super().__init__()
        self.issues = tuple(issues)

    def make_analyzer(self, session: Any) -> None:
        return None

    @property
    def region(self) -> str:
        """
        The agent's session's region: a case has none of its own.
        """
        session = getattr(self.agent, "session", None) or boto3.session.Session()
        return session.region_name or ""

    @property
    def client(self) -> None:
        return None

    def regions(self, which: Any = None) -> list[str]:
        return [self.region]

    def instructions(self, budget: Budget) -> str:
        return """\
Investigating
- The user clicked Investigate on a page that already shows what's wrong. Repeating it is no help: find what's behind it,
  one level deeper than the page. Start from the problem, form an idea of the cause, and read what would prove it wrong:
  the failing line in the code, what changed and when, the caller, the permission, the queue behind it. It may be an
  error, a warning, a cost or something that looks fine: let what you read decide where to look, not a fixed list.
- show_case shows them the case beside the page, filling in as you work. Call it once you have a first idea (status
  looking), again whenever that changes, and last with the finished case, before your answer. Put it in the same turn as
  other calls when you can. Each call sends the whole case, not just what's new.
- Every step names the refs of the results that show it. What you only think, mark as a guess or leave out. Two things
  happening at the same time isn't one causing the other: say found only when a result shows the cause itself.
- Rule out the other likely causes with a check each, and say what your cause doesn't explain. If you can't find it, say
  not_found with what you ruled out and what you'd need to see. If nothing needs doing, say harmless and why.
- fixes are for the user to copy; you change nothing. Order them, give the real names, and warn about what a fix could
  break or repeat (a replay that would insert rows twice). For code, give the lines as they are and as they should be.
- Then answer in two or three sentences: what's behind it and what to do first. Don't repeat the case.
- When the user asks something more about it, answer that, and show the case again if it changes."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.show_case]

    def show_case(self, headline: str, status: str = "looking", detail: str = "",  # noqa: PLR0913
                  steps: Any = None, links: Any = None, fixes: Any = None, ruled_out: Any = None,
                  unexplained: Any = None, explains: Any = None) -> dict[str, Any]:
        """
        Shows the user the case so far, in place of the one before: what's behind the problem (headline, status), the
        chain of steps from the cause to what they see and the links between them, fixes to copy, what you ruled out
        and what stays unexplained, each with the refs of the results that show it. The result says what doesn't hold
        up, for you to check, correct or take out.
        """
        sent = without_secrets({"headline": headline, "status": status, "detail": detail, "steps": steps, "links": links,
                        "fixes": fixes, "ruled_out": ruled_out, "unexplained": unexplained, "explains": explains})
        case = case_of(sent)
        if case is None:
            return {"error": "The case is empty: give it a headline, and the steps you know so far."}
        case, problems = self._checked(self._with_explained(case))
        self._show(case)
        guesses = sum(1 for step in case.steps if step.is_guess)
        shown = {"shown": case.headline, "status": case.status, "steps": len(case.steps), "guesses": guesses}
        if problems:
            shown["to_put_right"] = problems
        return {**shown, "note": _NOTE, "_summary": f"{case.status.replace('_', ' ')}, {_plural(len(case.steps), 'step')}"}

    show_case.mcp_schema = CASE_SCHEMA  # type: ignore[attr-defined]

    def _with_explained(self, case: AgentCase) -> AgentCase:
        """
        The case with the page's problems it explains, the numbers that name none left out.
        """
        numbers = tuple(number for number in case.explains if 0 < number <= len(self.issues))
        return replace(case, explains=numbers, explained=tuple(self.issues[number - 1] for number in numbers))

    def _checked(self, case: AgentCase) -> tuple[AgentCase, list[str]]:
        """
        The case held to what the conversation's tools returned, and what to tell the model to put right.
        """
        agent = self.agent
        run = agent._run if agent is not None else None
        if agent is None or run is None:
            return case, []
        with run.lock:
            calls = list(run.calls)
        now = AgentAnswer(question=run.asked, calls=calls, thread=agent.thread)
        earlier = [answer for answer in agent.history if answer.thread == agent.thread]
        return checked_case(case, calls_by_ref(now, earlier), unsaid_in(now, earlier))

    def _show(self, case: AgentCase) -> None:
        """
        Puts the case on the question being answered, in place of an earlier one, and tells whoever follows it.
        """
        run = self.agent._run if self.agent is not None else None
        if run is None:
            return
        with run.lock:
            run.case = case
        run.tell(AgentStep("case", case=case))


def for_cases(agent: AgentAnalyzer, issues: Sequence[str] = ()) -> AgentAnalyzer:
    """
    The agent with show_case and how to investigate the page's problems (`issues`), given before its first question.
    """
    if not any(kit.name == CaseToolkit.name for kit in agent.toolkits):
        agent.toolkits.append(CaseToolkit(issues).bind(agent))
        agent._tools_changed()
    return agent
