"""
IAM's answers turned into the package's models, pure: policies into statements, roles with their policies attached.
"""

from __future__ import annotations

from typing import Any

from ..helpers import ANYTHING, as_list, parse_document
from ..models import AWS_MANAGED, CUSTOMER, INLINE, Condition, Policy, Role, ServiceUse, Statement

_AWS_POLICY = ":iam::aws:policy/"


def parse_conditions(raw: dict[str, Any] | None) -> list[Condition]:
    """
    A statement's Condition block, a Condition per key.
    """
    found = []
    for operator, keys in (raw or {}).items():
        for key, values in keys.items():
            found.append(Condition(operator, key, tuple(_as_text(value) for value in as_list(values))))
    return found


def _as_text(value: Any) -> str:
    return str(value).lower() if isinstance(value, bool) else str(value)


def _principals(raw: Any) -> list[tuple[str, str]]:
    if raw is None:
        return []
    if raw == ANYTHING:
        return [("AWS", ANYTHING)]
    return [(kind, str(name)) for kind, names in raw.items() for name in as_list(names)]


def parse_statements(document: dict[str, Any]) -> list[Statement]:
    """
    A policy's statements, in order.
    """
    found = []
    for raw in as_list(document.get("Statement")):
        found.append(Statement(
            effect=raw.get("Effect", ""), actions=as_list(raw.get("Action") or raw.get("NotAction")),
            resources=as_list(raw.get("Resource") or raw.get("NotResource")),
            conditions=parse_conditions(raw.get("Condition")), principals=_principals(raw.get("Principal")),
            is_all_but_actions="NotAction" in raw, is_all_but_resources="NotResource" in raw, sid=raw.get("Sid", ""),
        ))
    return found


def fill_policy(policy: Policy, document: Any) -> Policy:
    """
    The policy with its text, read into statements.
    """
    policy.document = parse_document(document)
    policy.statements = parse_statements(policy.document)
    return policy


def inline_policy(raw: dict[str, Any]) -> Policy:
    """
    A policy written on the role itself.
    """
    return fill_policy(Policy(raw["PolicyName"], INLINE), raw["PolicyDocument"])


def attached_policy(raw: dict[str, Any], documents: dict[str, Any]) -> Policy:
    """
    A managed policy attached to a role, with its text when `documents` (by ARN) holds it.
    """
    arn = raw["PolicyArn"]
    policy = Policy(raw["PolicyName"], AWS_MANAGED if _AWS_POLICY in arn else CUSTOMER, arn)
    return fill_policy(policy, documents[arn]) if arn in documents else policy


def managed_documents(policies: list[dict[str, Any]]) -> dict[str, Any]:
    """
    Each managed policy's text in use, by ARN, from GetAccountAuthorizationDetails' Policies.
    """
    found = {}
    for policy in policies:
        versions = policy.get("PolicyVersionList", [])
        default = next((each for each in versions if each.get("IsDefaultVersion")), None)
        if default is not None and "Document" in default:
            found[policy["Arn"]] = default["Document"]
    return found


def parse_role(raw: dict[str, Any], policies: list[Policy]) -> Role:
    """
    A role as GetRole or GetAccountAuthorizationDetails gives it, with its policies.
    """
    trust, used = parse_document(raw.get("AssumeRolePolicyDocument")), raw.get("RoleLastUsed") or {}
    return Role(
        name=raw["RoleName"], arn=raw["Arn"], path=raw.get("Path", "/"), created=raw.get("CreateDate"),
        trust=parse_statements(trust), trust_document=trust, policies=policies, last_used=used.get("LastUsedDate"),
        last_used_region=used.get("Region", ""),
        boundary=(raw.get("PermissionsBoundary") or {}).get("PermissionsBoundaryArn", ""),
        description=raw.get("Description", ""), max_session=raw.get("MaxSessionDuration"),
        tags={tag["Key"]: tag["Value"] for tag in raw.get("Tags", [])},
    )


def parse_listed_role(raw: dict[str, Any], documents: dict[str, Any]) -> Role:
    """
    A role with every policy on it, from GetAccountAuthorizationDetails.
    """
    inline = [inline_policy(each) for each in raw.get("RolePolicyList", [])]
    attached = [attached_policy(each, documents) for each in raw.get("AttachedManagedPolicies", [])]
    return parse_role(raw, [*attached, *inline])


def parse_service_use(raw: dict[str, Any]) -> ServiceUse:
    """
    A line of GetServiceLastAccessedDetails.
    """
    return ServiceUse(raw["ServiceNamespace"], raw["ServiceName"], raw.get("LastAuthenticated"),
                      raw.get("LastAuthenticatedRegion", ""))
