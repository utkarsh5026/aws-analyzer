"""
Investigations: the agent working out what's behind a problem the user clicked, shown as a case that fills in while it
works (show_case, toolkits/case_tools.py). case.py holds the case and what makes it honest (each step names the check
that shows it, or is marked a guess); request.py what the agent is asked, from the problems a page shows.
"""

from __future__ import annotations

from .case import (
    CASE_SCHEMA,
    STATUSES,
    AgentCase,
    CaseFix,
    CaseLink,
    CaseNote,
    CaseStep,
    case_of,
    checked_case,
)
from .request import CaseRequest, PageIssue, case_label, case_prompt

__all__ = ["CASE_SCHEMA", "STATUSES", "AgentCase", "CaseFix", "CaseLink", "CaseNote", "CaseRequest", "CaseStep",
           "PageIssue", "case_label", "case_of", "case_prompt", "checked_case"]
