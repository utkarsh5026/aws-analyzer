"""
What a resource's own policy (a bucket's, an API's) says about one caller, one action and one place in it, for the parts
IAM's policy simulator leaves out: it reads the caller's own policies, and a resource's policy can refuse what they
allow or allow what they don't. Pure.
"""

from __future__ import annotations

import re
from typing import Any

from .preflight import ALLOWED, MISSING, REFUSED, UNKNOWN, PolicyAnswer

ALLOWS, DENIES, MAY_ALLOW, MAY_DENY, SILENT = "allows", "denies", "may allow", "may deny", ""
_HTTPS_KEYS = {"aws:securetransport", "s3:tlsversion"}


def _as_items(value: Any) -> list:
    if value is None:
        return []
    return value if isinstance(value, list) else [value]


def pattern_covers(pattern: str, value: str) -> bool:
    """
    Whether an IAM pattern ('arn:aws:s3:::lake/raw/*', with * and ?) covers a value.
    """
    regex = "".join({"*": ".*", "?": "."}.get(char, re.escape(char)) for char in pattern)
    return re.fullmatch(regex, value, re.DOTALL) is not None


def _covers(statement: dict[str, Any], key: str, value: str) -> bool:
    """
    Whether a statement's Action or Resource covers a value, or its NotAction or NotResource leaves it in.
    """
    if key in statement:
        return any(pattern_covers(str(each), value) for each in _as_items(statement[key]))
    return not any(pattern_covers(str(each), value) for each in _as_items(statement.get(f"Not{key}")))


def _lowered(statement: dict[str, Any]) -> dict[str, Any]:
    """
    A statement with its actions in lowercase, since IAM doesn't tell their case apart.
    """
    actions = {key: [str(each).lower() for each in _as_items(statement[key])]
               for key in ("Action", "NotAction") if key in statement}
    return {**statement, **actions}


def _is_about(statement: dict[str, Any], principal: str) -> bool:
    """
    Whether a statement's Principal takes in the caller: everyone, its ARN or, for a Deny, its whole account. An Allow
    to the account only lets the account's own policies decide, so it isn't one to the caller.
    """
    named = statement.get("Principal")
    if named == "*":
        return True
    account = principal.split(":")[4]
    accounts = {account, f"arn:aws:iam::{account}:root"} if statement.get("Effect") == "Deny" else set()
    accepted = {"*", principal, *accounts}
    return any(str(each) in accepted for each in _as_items((named or {}).get("AWS")))


def _is_only_about_https(conditions: dict[str, Any]) -> bool:
    """
    Whether a Deny is only for plain HTTP or old TLS, which boto3 never uses.
    """
    keys = {key.lower() for tests in conditions.values() for key in tests}
    return bool(keys) and keys <= _HTTPS_KEYS


def _says(statement: dict[str, Any], principal: str) -> str:
    is_deny = statement.get("Effect") == "Deny"
    conditions = statement.get("Condition") or {}
    if "NotPrincipal" in statement:
        return MAY_DENY if is_deny else MAY_ALLOW
    if not _is_about(statement, principal) or (is_deny and _is_only_about_https(conditions)):
        return SILENT
    if is_deny:
        return MAY_DENY if conditions else DENIES
    return MAY_ALLOW if conditions else ALLOWS


def policy_says(policy: dict | None, principal: str, action: str, resource: str) -> str:
    """
    What the policy says of `principal` doing `action` to `resource`: DENIES, MAY_DENY (its Deny has conditions that
    can't be judged here), ALLOWS, MAY_ALLOW or SILENT, the strongest that applies.
    """
    found = set()
    for statement in map(_lowered, _as_items((policy or {}).get("Statement"))):
        if _covers(statement, "Action", action.lower()) and _covers(statement, "Resource", resource):
            found.add(_says(statement, principal))
    return next((each for each in (DENIES, MAY_DENY, ALLOWS, MAY_ALLOW) if each in found), SILENT)


def with_resource_policy(own: PolicyAnswer, says: str, thing: str, *, is_read: bool = True) -> PolicyAnswer:
    """
    The caller's own answer put together with what the policy of `thing` ('bucket', 'API') says; is_read=False when
    that couldn't be read.
    """
    if own.decision == REFUSED:
        return own
    if says == DENIES:
        return PolicyAnswer(REFUSED, f"The {thing}'s own policy denies it, and a denial wins over any permission.")
    if own.decision == ALLOWED:
        doubt = f"The {thing}'s own policy denies it under conditions that can't be checked from here."
        return PolicyAnswer(UNKNOWN, doubt) if says == MAY_DENY else own
    if own.decision == MISSING and says in (ALLOWS, MAY_ALLOW):
        return PolicyAnswer(UNKNOWN, f"No IAM policy allows it, but the {thing}'s own policy seems to, which is "
                                     f"enough when the {thing} is in your account.")
    if own.decision == MISSING and not is_read:
        only = f"Only the {thing}'s own policy still could, and your role can't read it."
        return PolicyAnswer(MISSING, f"{own.why} {only}")
    return own
