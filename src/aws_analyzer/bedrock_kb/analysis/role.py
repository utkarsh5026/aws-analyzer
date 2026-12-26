"""
What a knowledge base's IAM role needs to be allowed, worked out from its settings, and what IAM's policy simulator
answered about each. Pure.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ..models import DataSourceInfo, KnowledgeBaseInfo

ALLOWED, DENIED, UNKNOWN = "allowed", "denied", "unknown"
_ALLOWED_DECISION = "allowed"
_EXPLICIT_DENY = "explicitDeny"
_ARN_ACCOUNT = 4


@dataclass
class RoleNeed:
    """
    One thing the role has to be allowed: what for in words, the action and resource IAM is asked about, the part of
    the map it's for (its node's key), and the account the resource is in ('' when it isn't known).
    """

    words: str
    action: str
    resource: str
    node: str
    account: str = ""


@dataclass
class RoleCheck:
    """
    What the role's IAM policies say about one need: 'allowed', 'denied', or 'unknown' with the `error` that stopped
    the check or the condition keys (`missing`) its answer depends on. `is_refused` says a policy denies it outright,
    which no added permission undoes.
    """

    need: RoleNeed
    decision: str = UNKNOWN
    error: str = ""
    missing: list[str] = field(default_factory=list)
    is_refused: bool = False


def _account_of(arn: str) -> str:
    parts = arn.split(":")
    return parts[_ARN_ACCOUNT] if len(parts) > _ARN_ACCOUNT else ""


def embedding_arn(info: KnowledgeBaseInfo) -> str:
    """
    The ARN of the model that makes its vectors, '' for a knowledge base without one.
    """
    config = (info.raw.get("knowledgeBaseConfiguration") or {}).get("vectorKnowledgeBaseConfiguration") or {}
    return config.get("embeddingModelArn", "")


def _bucket_needs(ds: DataSourceInfo, account: str) -> list[RoleNeed]:
    if not ds.bucket:
        return []
    settings = (ds.raw.get("dataSourceConfiguration") or {}).get("s3Configuration") or {}
    owner = settings.get("bucketOwnerAccountId") or account
    bucket = settings.get("bucketArn") or f"arn:aws:s3:::{ds.bucket}"
    folder = ds.prefixes[0] if ds.prefixes else ""
    node = f"source:{ds.id}"
    return [RoleNeed(f"list {ds.bucket}", "s3:ListBucket", bucket, node, owner),
            RoleNeed(f"read files in {ds.bucket}", "s3:GetObject", f"{bucket}/{folder}*", node, owner)]


def _store_needs(info: KnowledgeBaseInfo) -> list[RoleNeed]:
    detail = info.vector_store_detail or {}
    serverless = detail.get("opensearchServerlessConfiguration") or {}
    managed = detail.get("opensearchManagedClusterConfiguration") or {}
    aurora = detail.get("rdsConfiguration") or {}
    s3_vectors = detail.get("s3VectorsConfiguration") or {}
    index_arn = s3_vectors.get("indexArn") or (
        f"{s3_vectors['vectorBucketArn']}/index/{s3_vectors.get('indexName', '')}"
        if s3_vectors.get("vectorBucketArn") else "")
    asked = [("reach the collection", "aoss:APIAccessAll", serverless.get("collectionArn", "")),
             ("write to the domain", "es:ESHttpPost", f"{managed['domainArn']}/*" if managed.get("domainArn") else ""),
             ("query the cluster", "rds-data:ExecuteStatement", aurora.get("resourceArn", "")),
             ("write vectors", "s3vectors:PutVectors", index_arn),
             ("search vectors", "s3vectors:QueryVectors", index_arn)]
    secret = secret_arn(info)
    if secret:
        asked.append(("read the database's password", "secretsmanager:GetSecretValue", secret))
    return [RoleNeed(words, action, arn, "secret" if arn == secret else "store", _account_of(arn))
            for words, action, arn in asked if arn]


def secret_arn(info: KnowledgeBaseInfo) -> str:
    """
    The Secrets Manager secret Bedrock signs in to the vector store with, '' when it needs none.
    """
    settings = [part for part in (info.vector_store_detail or {}).values() if isinstance(part, dict)]
    return next((part["credentialsSecretArn"] for part in settings if part.get("credentialsSecretArn")), "")


def role_needs(info: KnowledgeBaseInfo) -> list[RoleNeed]:
    """
    What the role must be allowed for the knowledge base to sync and answer: each bucket listed and read, the
    embedding model called, and the vector store reached.
    """
    account = _account_of(info.role_arn)
    needs = [need for ds in info.data_sources for need in _bucket_needs(ds, account)]
    model = embedding_arn(info)
    if model:
        needs.append(RoleNeed("call the embedding model", "bedrock:InvokeModel", model, "model"))
    return needs + _store_needs(info)


def decision_of(need: RoleNeed, answer: dict[str, Any]) -> RoleCheck:
    """
    A SimulatePrincipalPolicy answer as a check. A refusal that hangs on a condition key the simulator wasn't given is
    'unknown', not 'denied'.
    """
    result = (answer.get("EvaluationResults") or [{}])[0]
    if result.get("EvalDecision") == _EXPLICIT_DENY:
        return RoleCheck(need, DENIED, is_refused=True)
    missing = list(result.get("MissingContextValues") or [])
    if result.get("EvalDecision") == _ALLOWED_DECISION:
        return RoleCheck(need, ALLOWED)
    if missing or not result.get("EvalDecision"):
        return RoleCheck(need, UNKNOWN, missing=missing)
    return RoleCheck(need, DENIED)
