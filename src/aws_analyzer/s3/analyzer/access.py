"""
S3Analyzer's reads behind "Why 403?": who is asking, the request itself tried once as you (one byte of the file, or
one key of the folder), the bucket's and the file's settings, IAM's policy simulator and the KMS key's policy. Every
read that fails is noted in the facts' `errors` and its check says it couldn't tell.
"""

from __future__ import annotations

import json

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _error_code, _error_name

from ..helpers import parse_s3_uri
from ..analysis.access import (
    ACTIONS,
    ALLOWED,
    DENIED,
    GET_OBJECT,
    MISSING,
    PUT_OBJECT,
    AccessFacts,
    AccessReport,
    access_report,
    key_policy_trust,
    principal_arn,
    resource_arn,
)

_DENIED_CODES = {"AccessDenied", "AllAccessDisabled", "403"}
_MISSING_CODES = {"NoSuchKey", "404"}
_BUCKET_OWNER_ENFORCED = "BucketOwnerEnforced"


class _AccessReads:
    """
    S3Analyzer's reads for why_denied().
    """

    def _read_caller(self, facts: AccessFacts) -> None:
        try:
            identity = self.session.client("sts", config=self._quick_config).get_caller_identity()
        except (ClientError, BotoCoreError) as exc:
            facts.errors["caller"] = _error_name(exc)
            return
        facts.caller, facts.account = identity.get("Arn"), identity.get("Account")

    def _try_request(self, facts: AccessFacts) -> None:
        client = self._client_for(facts.bucket)
        try:
            if facts.action == GET_OBJECT:
                client.get_object(Bucket=facts.bucket, Key=facts.key, Range="bytes=0-0")["Body"].close()
            else:
                client.list_objects_v2(Bucket=facts.bucket, Prefix=facts.key, MaxKeys=1)
        except ClientError as exc:
            code = _error_code(exc)
            if code in _MISSING_CODES:
                facts.tried = MISSING
            elif code in _DENIED_CODES:
                facts.tried, facts.denied_message = DENIED, exc.response.get("Error", {}).get("Message", "")
            else:
                facts.errors["try"] = code
            return
        facts.tried = ALLOWED

    def _read_key_exists(self, facts: AccessFacts) -> None:
        if facts.action != GET_OBJECT:
            return
        try:
            answer = self._client_for(facts.bucket).list_objects_v2(Bucket=facts.bucket, Prefix=facts.key, MaxKeys=1)
        except (ClientError, BotoCoreError) as exc:
            facts.errors["list"] = _error_name(exc)
            return
        first = answer.get("Contents", [{}])[0].get("Key")
        facts.key_exists = first == facts.key

    def _read_bucket_side(self, facts: AccessFacts) -> str | None:
        cfg = self.bucket_config(facts.bucket)
        facts.errors.update(cfg.errors)
        facts.policy, facts.bucket_block = cfg.policy, cfg.public_access_block
        if (cfg.encryption or "").startswith("aws:kms"):
            facts.kms_key = cfg.kms_key
        try:
            payment = self._client_for(facts.bucket).get_bucket_request_payment(Bucket=facts.bucket)
            facts.requester_pays = payment.get("Payer") == "Requester"
        except (ClientError, BotoCoreError) as exc:
            facts.errors["payer"] = _error_name(exc)
        return cfg.object_ownership

    def _read_owners(self, facts: AccessFacts, ownership: str | None) -> None:
        if ownership == _BUCKET_OWNER_ENFORCED:
            facts.owner_differs = False
            return
        client = self._client_for(facts.bucket)
        try:
            object_owner = client.get_object_acl(Bucket=facts.bucket, Key=facts.key)["Owner"]["ID"]
            bucket_owner = client.get_bucket_acl(Bucket=facts.bucket)["Owner"]["ID"]
        except (ClientError, BotoCoreError, KeyError) as exc:
            facts.errors["owner"] = type(exc).__name__ if isinstance(exc, KeyError) else _error_name(exc)
            return
        facts.owner_differs = object_owner != bucket_owner

    def _read_object_side(self, facts: AccessFacts, ownership: str | None) -> None:
        if facts.action != GET_OBJECT:
            return
        try:
            head = self._client_for(facts.bucket).head_object(Bucket=facts.bucket, Key=facts.key)
        except (ClientError, BotoCoreError) as exc:
            facts.errors["head"] = _error_name(exc)
            return
        facts.kms_key = head.get("SSEKMSKeyId") or facts.kms_key
        self._read_owners(facts, ownership)

    def _simulate(self, facts: AccessFacts, action: str, resource: str, *, policy: dict | None) -> tuple[str, list]:
        iam = self.session.client("iam", config=self._quick_config)
        params: dict = {"PolicySourceArn": facts.principal, "ActionNames": [action], "ResourceArns": [resource]}
        if policy and facts.account:
            params["ResourcePolicy"] = json.dumps(policy)
            params["ResourceOwner"] = f"arn:aws:iam::{facts.account}:root"
        answer = iam.simulate_principal_policy(**params)  # read-only: IAM's policy simulator evaluates, changes nothing
        result = answer.get("EvaluationResults", [{}])[0]
        matched = [each.get("SourcePolicyId", "") for each in result.get("MatchedStatements", [])]
        return result.get("EvalDecision", ""), [name for name in matched if name]

    def _read_decisions(self, facts: AccessFacts) -> None:
        resource = resource_arn(facts.bucket, facts.key, facts.action)
        try:
            facts.iam_decision, facts.iam_matched = self._simulate(facts, facts.action, resource, policy=facts.policy)
        except (ClientError, BotoCoreError) as exc:
            facts.errors["simulate"] = _error_name(exc)
        if not facts.kms_key:
            return
        try:
            kms = self.session.client("kms", region_name=self._safe_region(facts.bucket), config=self._quick_config)
            facts.key_policy = json.loads(kms.get_key_policy(KeyId=facts.kms_key, PolicyName="default")["Policy"])
        except (ClientError, BotoCoreError, ValueError) as exc:
            facts.errors["kms"] = type(exc).__name__ if isinstance(exc, ValueError) else _error_name(exc)
        if key_policy_trust(facts.key_policy, facts.principal, facts.account) != "account":
            return
        try:
            facts.kms_decision, _ = self._simulate(facts, "kms:Decrypt", facts.kms_key, policy=None)
        except (ClientError, BotoCoreError) as exc:
            facts.errors["simulate_kms"] = _error_name(exc)

    def why_denied(self, uri: str, *, action: str = GET_OBJECT, principal: str | None = None) -> AccessReport:
        """
        Why S3 refuses `action` on `uri`: six checks and the first that fails. principal= is the IAM role or user
        that got the 403 (an ARN; a role's session ARN works too); without it, you. As you, the request is tried
        once (one byte of the file, one key of the folder); uploads are never tried.
        """
        if action not in ACTIONS:
            raise ValueError(f"action must be one of {', '.join(ACTIONS)}, not {action!r}")
        bucket, key = parse_s3_uri(uri)
        facts = AccessFacts(bucket=bucket, key=key, action=action, principal="")
        self._read_caller(facts)
        facts.principal = principal_arn(principal or facts.caller or "")
        if not facts.principal:
            raise ValueError("Couldn't tell who you are: pass principal= the role's or user's ARN")
        if facts.is_self and action != PUT_OBJECT:
            self._try_request(facts)
        self._read_key_exists(facts)
        ownership = self._read_bucket_side(facts)
        self._read_object_side(facts, ownership)
        self._read_decisions(facts)
        return access_report(facts)

