"""
A role's answer in one place, pure: who can use it, what it can do, what's wrong (the verdict, worst first) and the
checks it passed, worked out once by `role_overview`, for its line in the list and its page alike.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from ..models import Role
from .issues import ESCALATES, PASSES_ROLES, Finding, Issue, idle_days, is_open, names_words, role_issues
from .listing import RoleStatus, problem_rank, status_of
from .reach import ServiceReach, is_admin, reach_words, role_reach
from .trust import DELETED, Trusted, who_can_use


@dataclass
class Verdict:
    """
    The role's answer in one sentence, what's behind it, and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


@dataclass
class RoleOverview:
    """
    Everything worked out about one role.
    """

    role: Role
    trusted: list[Trusted]
    reach: list[ServiceReach]
    issues: list[Issue]
    status: RoleStatus
    verdict: Verdict
    rank: tuple[int, ...]
    passing: list[str] = field(default_factory=list)

    @property
    def findings(self) -> list[Finding]:
        return [(issue.level, issue.message) for issue in self.issues]

    @property
    def users_words(self) -> str:
        """
        Who can use it, in a few words: 'Lambda and account 210987654321'.
        """
        return names_words(list(dict.fromkeys(each.words for each in self.trusted)), most=2) or "nobody"


def _verdict(role: Role, issues: list[Issue], can: str, users: str) -> Verdict:
    if role.is_service_linked:
        return Verdict(f"{users[0].upper()}{users[1:]} made this role and looks after it",
                       "AWS writes its permissions and nobody here can change them, so there's nothing to fix.", "")
    if issues:
        first = issues[0]
        return Verdict(first.headline, first.detail, first.tone if first.tone != "idle" else "")
    return Verdict(f"With it, {users} can {can}", "Nobody it shouldn't trust, nothing too wide, and it's in use.", "ok")


def _permission_checks(role: Role, issues: list[Issue]) -> list[str]:
    if not role.policies or role.unread or is_admin(role):
        return []
    can_grow = any(issue.kind in (ESCALATES, PASSES_ROLES) for issue in issues)
    return ["Not an administrator"] if can_grow else ["Not an administrator", "Can't give itself more permissions"]


def passing_checks(role: Role, trusted: list[Trusted], issues: list[Issue], now: datetime) -> list[str]:
    """
    The checks the role passed, leaving out those its unread policies would decide.
    """
    if role.is_service_linked:
        return []
    passed = []
    if trusted and not is_open(trusted) and not any(each.kind == DELETED for each in trusted):
        passed.append("Its trust policy names who can use it")
    passed += _permission_checks(role, issues)
    if idle_days(role, now) is None and role.last_used:
        passed.append("Used in the last 90 days")
    if role.boundary:
        passed.append("A permissions boundary caps it")
    return passed


def role_overview(role: Role, now: datetime) -> RoleOverview:
    """
    Everything the list and the page draw about a role, worked out once (see RoleOverview).
    """
    trusted, reach, issues = who_can_use(role), role_reach(role), role_issues(role, now)
    status = status_of(role, issues)
    made = RoleOverview(role, trusted, reach, issues, status, Verdict("", "", ""), problem_rank(role, status, issues))
    users = made.users_words
    made.verdict = _verdict(role, issues, reach_words(reach), users)
    made.passing = passing_checks(role, trusted, issues, now)
    return made
