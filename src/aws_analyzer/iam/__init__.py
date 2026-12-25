"""
iam - AWS IAM roles: who can use this role, what can it do, and is any of that a mistake?

Part of aws-analyzer: ``pip install aws-analyzer``. It's what the IAM pages of ``aws-analyzer serve`` read through, and
has no notebook View: the pages are how to look at it, and IAMAnalyzer hands back the same as Python data.

Requirements: boto3 (required).

It only reads: nothing changes a role or a policy, and every fix is a command to copy. IAM keeps 400 days of when a role
was last used. What a role can do is read from its own policies; IAM's policy simulator (check) has the last word on one
action, and neither sees a bucket's or a key's own policy.

Quick start
-----------
    core = IAMAnalyzer()
    account = core.roles()                                 # every role with its trust policy and policies
    core.add_policies(account)                             # the text of AWS's managed policies too

    role, _ = core.role("orders-etl")
    overview = role_overview(role, datetime.now(timezone.utc))
    print(overview.verdict.headline)
    for service in overview.reach:                         # what it can do, a line per service
        print(service.title, service.level, service.where)
    core.check(role, "s3:PutObject", "s3://acme-raw/x")    # may it? and if not, what stops it
    core.service_uses(role.arn)                            # when it last used each service it may use
"""

from __future__ import annotations

from .helpers import parse_actions, parse_resource, parse_role_ref
from .models import AccountRoles, ActionCheck, Condition, Policy, Role, ServiceUse, Statement
from .analysis import (
    Issue, RoleOverview, RoleStatus, ServiceReach, Trusted, UsageStory, Verdict, action_level, allow_command,
    allowed_resources, escalating_actions, idle_policies, is_admin, reach_words, role_findings, role_issues,
    role_overview, role_reach, role_status, usage_story, who_can_use,
)
from .analyzer import IAMAnalyzer

__all__ = [
    "AccountRoles", "ActionCheck", "Condition", "IAMAnalyzer", "Issue", "Policy", "Role", "RoleOverview", "RoleStatus",
    "ServiceReach", "ServiceUse", "Statement", "Trusted", "UsageStory", "Verdict", "action_level", "allow_command",
    "allowed_resources", "escalating_actions", "idle_policies", "is_admin", "parse_actions", "parse_resource",
    "parse_role_ref", "reach_words", "role_findings", "role_issues", "role_overview", "role_reach", "role_status",
    "usage_story", "who_can_use",
]
