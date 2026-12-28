"""
The Code toolkit: suggest_change, which shows the user a change to the file they have open in the page's code editor, in
the code itself, to look at and copy. It reads nothing from AWS and applies nothing. Only an agent that was asked about
lines of code, or a file named with @, from the editor has it (for_code()).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable

import boto3

from ..._kit.fmt import _plural
from ..budget import Budget
from ..code_changes import AskedChange, change_of, with_change
from .base import Toolkit

if TYPE_CHECKING:
    from ..._kit.focus import Focus
    from ..analyzer import AgentAnalyzer

CODE_LINES = "lines"
MENTIONED_FILE = "mentioned_file"
_NOTE = "The user can see this change in their code and copy it. Nothing was changed: say so if it matters."


class CodeToolkit(Toolkit):
    """
    suggest_change, for an agent that's asked about code from the page's editor. No analyzer and no AWS reads.
    """

    name = "code"
    title = "Code editor"
    reads = {"suggest_change": ()}
    view = "AgentView"

    def make_analyzer(self, session: Any) -> None:
        return None

    @property
    def region(self) -> str:
        """
        The agent's session's region: a change has none of its own.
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
Code the user has selected
- A question that names lines ("lines: etl.py:19-23") comes from the code editor: "this", "here" and "these lines" are
  those lines. Read them with function_source first, with enough around them to know what they do, and follow the names
  they use (find_symbol). For why they fail or how to make them faster, read the errors or the performance too.
- A "mentioned file" (db.py, or db.py:20-30 for some of its lines) is one they named with @ in the question, where
  it's written @db.py. Read it with function_source before you answer: they chose it because it matters.
- Your answer shows beside the code or inside it, a part at a time, so write it in this shape and keep it short:
  1. One sentence that answers the question, on its own at the start: no heading before it, under 25 words.
  2. A list with a point per line that matters, at most six: "- **Line 22: a short title that says what it does or
     what's wrong.** One sentence more, when it needs one." Give the line's number in that file, or lines 19-23.
  3. Only when there's more they should know: one or two short sections, each under a ### heading that names it.
  Name lines in plain words everywhere: each becomes a link to it. Don't paste the code back. A short question about
  no line in particular needs only the sentence.
- When a change to the code would help and they asked for one, or asked why it fails or how to make it better, show it
  with suggest_change before you answer. Say in the answer what it does and what it could break. Suggest the smallest
  change that does the job, in the file's own style. When you aren't sure of it, say what you'd check first."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.suggest_change]

    def suggest_change(self, file: str, lines: str, code: str, why: str, function: str = "") -> dict[str, Any]:
        """
        Shows the user a change to a file in their code editor: the lines it takes out in red, what goes in their place
        in green. Nothing is applied: they copy it. file: the file's path as function_source gave it. lines: the lines
        to replace, '20-23' or '22', which you must have read. code: everything that goes in their place, with the
        file's own indentation, without line numbers; to add lines, repeat the line they go beside; '' takes the lines
        out. why: what the change does, in one short sentence. function: the Lambda function, when you read the same
        file in more than one.
        """
        run = self.agent._run if self.agent is not None else None
        if self.agent is None or run is None:
            return {"error": "There's no question being answered to suggest a change for."}
        earlier = [call for answer in self.agent.history if answer.thread == self.agent.thread for call in answer.calls]
        with run.lock:
            calls = [*earlier, *run.calls]
        try:
            change = change_of(calls, AskedChange(file, str(lines), code, why, function))
        except ValueError as error:
            return {"error": str(error)}
        with run.lock:
            run.suggested = with_change(run.suggested, change)
        return {"suggested": change.place, "takes_out": len(change.old), "puts_in": len(change.new), "note": _NOTE,
                "_summary": f"{change.place}: {_plural(len(change.old), 'line')} replaced with {len(change.new)}"}


def is_about_code(focus: Focus | None) -> bool:
    """
    Whether a question was asked about lines picked in the code editor, or names a file with @ there.
    """
    return focus is not None and bool(focus.value(CODE_LINES) or focus.value(MENTIONED_FILE))


def for_code(agent: AgentAnalyzer) -> AgentAnalyzer:
    """
    The agent with suggest_change and how to answer about code from the editor, which it keeps for whatever is asked next.
    """
    if not any(kit.name == CodeToolkit.name for kit in agent.toolkits):
        agent.toolkits.append(CodeToolkit().bind(agent))
        agent._tools_changed()
    return agent
