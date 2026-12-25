"""
The AWS CLI commands the findings show, to read and copy: nothing here runs one.
"""

from __future__ import annotations

import json

from ..models import INLINE, Policy, Role


def remove_policy_command(role: Role, policy: Policy) -> str:
    """
    Takes a policy off the role: deletes one written on it, detaches a managed one.
    """
    if policy.kind == INLINE:
        return f"aws iam delete-role-policy --role-name {role.name} --policy-name {policy.name}"
    return f"aws iam detach-role-policy --role-name {role.name} --policy-arn {policy.arn}"


def trust_command(role: Role) -> str:
    """
    Replaces the role's trust policy with the one in trust.json.
    """
    return f"aws iam update-assume-role-policy --role-name {role.name} --policy-document file://trust.json"


def delete_command(role: Role) -> str:
    """
    Deletes the role, which IAM refuses while it still has policies.
    """
    return f"aws iam delete-role --role-name {role.name}"


def allow_document(actions: list[str], resource: str) -> dict:
    """
    The policy that allows these actions on this resource, and nothing else.
    """
    statement = {"Effect": "Allow", "Action": actions if len(actions) > 1 else actions[0], "Resource": resource}
    return {"Version": "2012-10-17", "Statement": [statement]}


def allow_command(role_name: str, actions: list[str], resource: str) -> str:
    """
    Adds that policy to the role, as one written on it.
    """
    document = json.dumps(allow_document(actions, resource), separators=(",", ":"))
    name = "Allow" + "".join(part.capitalize() for part in actions[0].split(":")[0].split("-"))
    return f"aws iam put-role-policy --role-name {role_name} --policy-name {name} --policy-document '{document}'"
