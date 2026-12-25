"""
The pure side of the IAM pages: no AWS calls, so it works on any role read elsewhere.
"""

from __future__ import annotations

from .checks import check_of
from .commands import allow_command, allow_document, delete_command, remove_policy_command, trust_command
from .issues import Finding, Issue, idle_days, idle_words, names_words, role_findings, role_issues
from .listing import RoleStatus, problem_rank, role_status
from .overview import RoleOverview, Verdict, passing_checks, role_overview
from .parsing import parse_listed_role, parse_role, parse_statements
from .reach import (
    ServiceReach, action_level, allowed_resources, escalating_actions, is_admin, may_everywhere, reach_words, role_reach,
)
from .trust import Trusted, condition_words, runs_code, who_can_use
from .usage import UsageStory, idle_policies, usage_story

__all__ = [
    "Finding", "Issue", "RoleOverview", "RoleStatus", "ServiceReach", "Trusted", "UsageStory", "Verdict", "action_level",
    "allow_command", "allow_document", "allowed_resources", "check_of", "condition_words", "delete_command",
    "escalating_actions", "idle_days", "idle_policies", "idle_words", "is_admin", "may_everywhere", "names_words",
    "parse_listed_role", "parse_role", "parse_statements", "passing_checks", "problem_rank", "reach_words",
    "remove_policy_command", "role_findings", "role_issues", "role_overview", "role_reach", "role_status", "runs_code",
    "trust_command", "usage_story", "who_can_use",
]
