"""
The permissions a sync needs, worked out before it starts: yours to start it, and the knowledge base's role's to read
the files, call the embedding model and write to the vector store. A sync whose role lacks one starts, then fails.
Pure: BedrockKBAnalyzer.sync_access asks IAM about them.
"""

from __future__ import annotations

from ..._kit.errors import _why
from ..._kit.preflight import NOTHING_ALLOWS, PermissionCheck, PermissionNeed, Preflight, as_role, preflight_of
from ..models import DataSourceInfo, KnowledgeBaseInfo
from .role import DENIED, UNKNOWN, RoleCheck, RoleNeed, role_needs

START_SYNC = "bedrock:StartIngestionJob"
SYNC_PERMISSIONS: dict[str, tuple[str, ...]] = {"start_ingestion_job": (START_SYNC,)}
_ONLY_SEARCHES = {"s3vectors:QueryVectors"}
_ASKING = "iam:SimulatePrincipalPolicy"
_THE_SYNC = "the sync"


def sync_need(info: KnowledgeBaseInfo, source: DataSourceInfo) -> PermissionNeed:
    return PermissionNeed(START_SYNC, f"start the sync of {source.name or source.id}", (info.arn,), info.arn)


def sync_role_needs(info: KnowledgeBaseInfo, source: DataSourceInfo) -> list[RoleNeed]:
    """
    What the role needs for a sync of one data source: that source's bucket, the model and the vector store.
    """
    if not info.role_arn:
        return []
    return [need for need in role_needs(info)
            if need.action not in _ONLY_SEARCHES and (not need.node.startswith("source:") or
                                                      need.node == f"source:{source.id}")]


def _why_not(check: RoleCheck) -> str:
    if check.is_refused:
        return "A policy denies it, and a denial wins over any permission."
    if check.decision == DENIED:
        is_bucket = check.need.action.startswith("s3:")
        return f"{NOTHING_ALLOWS} Only the bucket's own policy still could." if is_bucket else NOTHING_ALLOWS
    if check.missing:
        return f"It depends on {', '.join(check.missing)}, known only when the request is made."
    return ""


def sync_role_preflight(role_arn: str, found: list[RoleCheck]) -> Preflight | None:
    """
    The role's side of the check, from what IAM said about each of its needs; None when there was nothing to ask.
    """
    if not found:
        return None
    checks = [PermissionCheck(each.need.action, each.need.words, each.decision, _why_not(each), each.need.resource,
                              is_fixable=each.decision == DENIED and not each.is_refused) for each in found]
    error = next((each.error for each in found if each.decision == UNKNOWN and each.error), "")
    problem = f"IAM couldn't be asked about it ({_why(error, _ASKING)})." if error else ""
    return preflight_of(as_role(role_arn), checks, problem, runs=_THE_SYNC)
