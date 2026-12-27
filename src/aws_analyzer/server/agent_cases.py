"""
An investigation as a page asks for it (POST /api/agent/investigations): the thing it's about, what its page shows wrong
and which of those the user clicked, checked and turned into what the agent is asked (agent/cases/), and how one that
ended reads as a notification. What the page shows was read from AWS, so the agent gets it as data.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import quote

from fastapi import Depends, FastAPI
from pydantic import BaseModel

from .agent_chat import CantAsk, FocusRequest, _or_refused, page_focus
from .notifications.errands import Outcome

ISSUES_MOST = 30
ISSUE_MOST = 4_000
NAME_MOST = 300
_WORDS = {"found": "found the cause", "likely": "found a likely cause", "not_found": "didn't find the cause",
          "harmless": "nothing needs doing"}


@dataclass(frozen=True)
class Investigable:
    """
    A service whose pages can be investigated: what a thing of it is called, and its page's kind in the address.
    """

    kind: str
    page: str


INVESTIGABLE = {"lambda_functions": Investigable("Lambda function", "function"), "vpc": Investigable("VPC", "vpc")}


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
    investigation.
    """

    service: str
    name: str
    region: str = ""
    verdict: str = ""
    issues: list[IssueRequest] = []
    clicked: int = 0
    focus: FocusRequest | None = None
    about: str = ""


def case_request(asked: InvestigationRequest) -> Any:
    """
    What the page asked as the agent's CaseRequest. CantAsk for a service that can't be investigated yet, a thing with no
    name, or a clicked problem that isn't there.
    """
    from ..agent.cases import CaseRequest, PageIssue

    place = INVESTIGABLE.get(asked.service)
    if place is None:
        raise CantAsk(f"The agent can't investigate {asked.service!r} pages yet.")
    name = asked.name.strip()[:NAME_MOST]
    if not name:
        raise CantAsk("Say what to investigate: the page sent no name.")
    issues = tuple(PageIssue("warn" if issue.level == "warn" else "info", issue.text.strip()[:ISSUE_MOST])
                   for issue in asked.issues[:ISSUES_MOST])
    if not 0 <= asked.clicked <= len(issues):
        raise CantAsk("That problem isn't on the page any more: read the page again.")
    return CaseRequest(place.kind, name, region=asked.region[:NAME_MOST], verdict=asked.verdict[:ISSUE_MOST], issues=issues,
                       clicked=asked.clicked)


def page_address(asked: InvestigationRequest) -> str:
    """
    The address of the page an investigation was asked from.
    """
    return f"{asked.service}/@{INVESTIGABLE[asked.service].page}/{quote(asked.name.strip(), safe='')}"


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
