"""
What a role may do against what it does, pure: from the services its policies allow and when it last used each, the ones
it never uses and the policies that give it nothing else.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from ..._kit.fmt import _plural
from ..helpers import ANYTHING
from ..models import Policy, Role, ServiceUse
from .commands import remove_policy_command
from .issues import UNUSED_DAYS, Finding, names_words
from .reach import _prefix, is_admin


@dataclass
class UsageStory:
    """
    The services a role used in the last UNUSED_DAYS (the newest first) and those it may use and didn't, that in a
    sentence with what's behind it and its tone, and what to take away.
    """

    used: list[ServiceUse]
    unused: list[ServiceUse]
    headline: str
    detail: str
    tone: str
    findings: list[Finding] = field(default_factory=list)


def _is_used(use: ServiceUse, now: datetime) -> bool:
    return use.last_used is not None and (now - use.last_used).days <= UNUSED_DAYS


def _is_new(role: Role, now: datetime) -> bool:
    return role.created is not None and (now - role.created).days < UNUSED_DAYS


def idle_policies(role: Role, used: list[ServiceUse]) -> list[Policy]:
    """
    The policies that only allow services the role hasn't used: taking them off changes nothing it did lately.
    """
    in_use, found = {use.prefix for use in used}, []
    for policy in role.policies:
        allowed = [statement for statement in policy.statements if statement.is_allow]
        prefixes = {_prefix(action) for statement in allowed for action in statement.actions}
        is_open_ended = ANYTHING in prefixes or any(statement.is_all_but_actions for statement in allowed)
        if prefixes and not is_open_ended and not prefixes & in_use:
            found.append(policy)
    return found


def _policy_finding(role: Role, policy: Policy) -> Finding:
    return "info", (f"{policy.name} gives it nothing it uses: it used none of that policy's services in the last "
                    f"{UNUSED_DAYS} days. Take it off ({remove_policy_command(role, policy)}).")


def _findings(role: Role, used: list[ServiceUse], unused: list[ServiceUse]) -> list[Finding]:
    if not used:
        return []
    idle = idle_policies(role, used)
    found = [_policy_finding(role, policy) for policy in idle]
    if is_admin(role):
        names = names_words([use.name for use in used], most=8)
        found.append(("warn", f"It may use {len(used) + len(unused)} services and uses {len(used)}: a policy for "
                              f"{names} would do, in place of the one that allows everything."))
    elif unused and not idle:
        names = names_words([use.name for use in unused], most=5)
        found.append(("info", f"It never uses {_plural(len(unused), 'service')} it's allowed to: {names}. Its "
                              "policies can do without, so a leaked key can't reach there either."))
    return found


def usage_story(role: Role, uses: list[ServiceUse], now: datetime) -> UsageStory:
    """
    What the role uses of what it's allowed (see UsageStory).
    """
    used = sorted((use for use in uses if _is_used(use, now)), key=lambda use: use.last_used, reverse=True)
    unused = sorted((use for use in uses if not _is_used(use, now)), key=lambda use: use.name.lower())
    if not uses:
        return UsageStory([], [], "Its policies allow no service", "So there's nothing it could have used.", "")
    total = _plural(len(uses), "service")
    detail = f"In the last {UNUSED_DAYS} days. IAM shows a use about 4 hours after it happens."
    if _is_new(role, now):
        detail = "It was made less than 90 days ago, so give it time before you take anything away."
    if not used:
        return UsageStory(used, unused, f"It used {'none of the ' + total if len(uses) > 1 else 'nothing of the one service'} it may use", detail, "")
    if not unused:
        return UsageStory(used, unused, f"It uses {'every service' if len(uses) > 1 else 'the one service'} it may use",
                          detail, "ok")
    findings = [] if _is_new(role, now) else _findings(role, used, unused)
    return UsageStory(used, unused, f"It uses {len(used)} of the {total} it may use", detail, "", findings)
