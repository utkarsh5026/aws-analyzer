"""
What a list of roles says about each one, pure: its status in a word or two with why, and where it goes in a "problems
first" order.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..models import Role
from .issues import Issue, role_issues

_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1, "idle": 0}
_KIND_RANKS = {"open": 9, "escalates": 8, "admin": 7, "wide": 6, "secrets": 5, "passes": 4, "gone": 3, "outside": 1,
               "unused": 0, "empty": 0}


@dataclass(frozen=True)
class RoleStatus:
    """
    A role's status as its line says it: a word or two, the tone of its pill ('bad', 'warn', 'ok' or 'idle') and why.
    """

    label: str
    tone: str
    why: str


def status_of(role: Role, issues: list[Issue]) -> RoleStatus:
    """
    What a role's line says about it, from what's wrong with it.
    """
    if role.is_service_linked:
        return RoleStatus("AWS's own", "idle", "an AWS service looks after it")
    if issues:
        return RoleStatus(issues[0].label, issues[0].tone, issues[0].why)
    return RoleStatus("Fine", "ok", "")


def role_status(role: Role, now: datetime) -> RoleStatus:
    """
    A role's status (see RoleStatus).
    """
    return status_of(role, role_issues(role, now))


def problem_rank(role: Role, status: RoleStatus, issues: list[Issue]) -> tuple[int, int, int, int]:
    """
    How far up a "problems first" order puts a role: its tone, what's wrong, how much is, and yours before AWS's.
    """
    worst = _KIND_RANKS.get(issues[0].kind, 0) if issues else 0
    warnings = sum(issue.level == "warn" for issue in issues)
    return _TONE_RANKS.get(status.tone, 0), worst, warnings, int(role.is_yours)
