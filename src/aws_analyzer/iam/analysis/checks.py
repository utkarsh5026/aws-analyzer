"""
Can this role do this? What IAM's policy simulator answers (SimulatePrincipalPolicy), pure, in words: allowed, or what
stops it and what would let it through.
"""

from __future__ import annotations

from typing import Any

from ..helpers import ANYTHING, resource_words
from ..models import ActionCheck, Role
from .issues import names_words
from .reach import allowed_resources

ALLOWED, DENIED, UNKNOWN = "allowed", "denied", "unknown"
_DECISIONS = {"allowed": ALLOWED, "explicitDeny": DENIED, "implicitDeny": DENIED}
_INLINE_PREFIXES = ("role_{name}_", "user_{name}_")


def _policy_name(source: str, role: Role) -> str:
    """
    A policy as the simulator names it, 'role_orders-etl_ReadRaw', as the role's page does: 'ReadRaw'.
    """
    for prefix in _INLINE_PREFIXES:
        source = source.removeprefix(prefix.format(name=role.name))
    return source


def _implicit_why(result: dict[str, Any], allowed_on: list[str]) -> tuple[str, bool]:
    """
    Why nothing allows it, and whether a policy on the role would.
    """
    organization = result.get("OrganizationsDecisionDetail") or {}
    boundary = result.get("PermissionsBoundaryDecisionDetail") or {}
    if organization.get("AllowedByOrganizations") is False:
        return ("Your organization doesn't allow it: a service control policy above this account leaves it out, and "
                "nothing on the role can change that. Ask whoever runs the organization."), False
    if boundary.get("AllowedByPermissionsBoundary") is False:
        return ("The role's permissions boundary doesn't allow it, whatever its policies say. The boundary has to allow "
                "it too."), False
    if allowed_on:
        return (f"Its policies allow it on {names_words([resource_words(each) for each in allowed_on])}, and not on "
                "this."), True
    return "None of its policies allows it.", True


def check_of(role: Role, action: str, resource: str, result: dict[str, Any]) -> ActionCheck:
    """
    One EvaluationResult as an ActionCheck.
    """
    decision = result.get("EvalDecision", "")
    sources = dict.fromkeys(_policy_name(each.get("SourcePolicyId", ""), role)
                            for each in result.get("MatchedStatements", []))
    by, missing = [name for name in sources if name], list(result.get("MissingContextValues") or [])
    check = ActionCheck(action, resource, _DECISIONS.get(decision, UNKNOWN), "", by=by, missing=missing)
    if check.decision == ALLOWED:
        check.why = f"{names_words(by)} allows it." if by else "Its policies allow it."
    elif decision == "explicitDeny":
        check.why = (f"{names_words(by) or 'A policy'} denies it, and no Allow can undo a Deny. Change that statement "
                     "to let it through.")
    elif missing:
        check.decision = UNKNOWN
        check.why = f"It depends on {names_words(missing)}, which isn't known until the call is made."
    else:
        allowed = allowed_resources(role, action)
        check.allowed_on = [each for each in allowed if each != ANYTHING]
        check.why, check.is_fixable = _implicit_why(result, check.allowed_on)
    return check
