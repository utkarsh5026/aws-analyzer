"""
An investigation as a page asks for it (POST /api/agent/investigations): the thing it's about, what its page shows wrong
and which of those the user clicked, checked and turned into what the agent is asked (agent/cases/), and how one that
ended reads as a notification. What the page shows was read from AWS, so the agent gets it as data.
"""

from __future__ import annotations

from typing import Any, Callable
from urllib.parse import quote

from fastapi import Depends, FastAPI
from pydantic import BaseModel

from .agent_chat import CantAsk, FocusRequest, _or_refused, page_focus
from .notifications.errands import Outcome

ISSUES_MOST = 30
ISSUE_MOST = 4_000
NAME_MOST = 300
ADDRESS_MOST = 2_000
_WORDS = {"found": "found the cause", "likely": "found a likely cause", "not_found": "didn't find the cause",
          "harmless": "nothing needs doing"}

INVESTIGABLE = {
    "lambda_functions": {"function": "Lambda function"},
    "vpc": {"vpc": "VPC"},
    "stepfunctions": {"machine": "Step Functions state machine", "execution": "Step Functions execution"},
}


class IssueRequest(BaseModel):
    """
    A problem the page shows: 'warn' or 'info', and its sentences.
    """

    level: str = "warn"
    text: str


class InvestigationRequest(BaseModel):
    """
    The page's service (a catalog key), the thing it's about and its region, its verdict, the problems it shows, the
    number of the one clicked (from 1; 0 for all of them), what the page shows (its focus) and the page's name for the
    investigation. `page` is the page's kind in its address ('execution'; the service's first in INVESTIGABLE without
    one), and a page whose name alone doesn't find it sends its `address` and the `title` it goes by.
    """

    service: str
    name: str
    region: str = ""
    verdict: str = ""
    issues: list[IssueRequest] = []
    clicked: int = 0
    focus: FocusRequest | None = None
    about: str = ""
    page: str = ""
    address: str = ""
    title: str = ""


def _page_kind(asked: InvestigationRequest) -> str:
    """
    The kind of page asked from, CantAsk for one that can't be investigated.
    """
    kinds = INVESTIGABLE.get(asked.service)
    if kinds is None or (asked.page and asked.page not in kinds):
        raise CantAsk(f"The agent can't investigate {asked.page or asked.service!r} pages yet.")
    return asked.page or next(iter(kinds))


def case_request(asked: InvestigationRequest) -> Any:
    """
    What the page asked as the agent's CaseRequest. CantAsk for a service that can't be investigated yet, a thing with no
    name, or a clicked problem that isn't there.
    """
    from ..agent.cases import CaseRequest, PageIssue

    page = _page_kind(asked)
    name = asked.name.strip()[:NAME_MOST]
    if not name:
        raise CantAsk("Say what to investigate: the page sent no name.")
    issues = tuple(PageIssue("warn" if issue.level == "warn" else "info", issue.text.strip()[:ISSUE_MOST])
                   for issue in asked.issues[:ISSUES_MOST])
    if not 0 <= asked.clicked <= len(issues):
        raise CantAsk("That problem isn't on the page any more: read the page again.")
    return CaseRequest(INVESTIGABLE[asked.service][page], name, region=asked.region[:NAME_MOST],
                       verdict=asked.verdict[:ISSUE_MOST], issues=issues, clicked=asked.clicked,
                       title=asked.title.strip()[:NAME_MOST])


def page_address(asked: InvestigationRequest) -> str:
    """
    The address of the page an investigation was asked from: the one it sent when it's a page of that kind, else made
    from its name.
    """
    start = f"{asked.service}/@{_page_kind(asked)}/"
    if asked.address.startswith(start):
        return asked.address[:ADDRESS_MOST]
    return f"{start}{quote(asked.name.strip(), safe='')}"


def case_outcome(case: Any, asked: str, page: str) -> Outcome:
    """
    How an investigation ended, as its notification says it: whether it found the cause, and the cause.
    """
    said = _WORDS.get(case.status, "stopped before it found the cause")
    return Outcome(False, f"{asked}: {said}", case.headline, href=page, action="See what it found")


def add_case_routes(app: FastAPI, sessions: Any, check_token: Callable[..., None]) -> None:
    """
    POST /api/agent/investigations: 400 for what can't be investigated.
    """

    def start(asked: InvestigationRequest) -> dict[str, Any]:
        request = case_request(asked)
        return sessions.investigate(request, about=asked.about, focus=page_focus(asked.focus),
                                    page=page_address(asked))

    @app.post("/api/agent/investigations", dependencies=[Depends(check_token)])
    def investigate(asked: InvestigationRequest) -> dict[str, Any]:
        return _or_refused(lambda: start(asked))
