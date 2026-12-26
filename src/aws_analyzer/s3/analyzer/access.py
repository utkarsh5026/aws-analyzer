"""
S3Analyzer's reads behind "Why 403?": who is asking, the request itself tried once as you (one byte of the file, or
one key of the folder), the bucket's and the file's settings, IAM's policy simulator and the KMS key's policy. Every
read that fails is noted in the facts' `errors` and its check says it couldn't tell.
"""

from __future__ import annotations

import json
import threading

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit import preflight
from ..._kit.errors import _error_code, _error_name
from ..._kit.preflight import PolicyAnswer, PolicyReader

from ..helpers import parse_s3_uri
from ..analysis.access import (
    ACTIONS,
    ALLOWED,
    DENIED,
    GET_OBJECT,
    KMS_DECRYPT,
    MISSING,
    PUT_OBJECT,
    AccessFacts,
    AccessReport,
    access_report,
    key_policy_trust,
    resource_arn,
)
from ..analysis.bucket_policy import bucket_policy_says

_DENIED_CODES = {"AccessDenied", "AllAccessDisabled", "403"}
_MISSING_CODES = {"NoSuchKey", "404"}
_DECISION_OF = {preflight.ALLOWED: "allowed", preflight.MISSING: "implicitDeny", preflight.REFUSED: "explicitDeny"}
_BUCKET_OWNER_ENFORCED = "BucketOwnerEnforced"


class _AccessReads:
    """
    S3Analyzer's reads for why_denied().
    """

    _policies: PolicyReader | None
    _policy_lock: threading.Lock

    def _read_caller(self, facts: AccessFacts) -> None:
        try:
            identity = self._policy_reader().sts.get_caller_identity()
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

    def _policy_reader(self) -> PolicyReader:
        """
        Who is signed in and what IAM says they may do, on clients that give up fast (made once).
        """
        with self._policy_lock:
            if self._policies is None:
                self._policies = PolicyReader(iam=self.session.client("iam", config=self._quick_config),
                                              sts=self.session.client("sts", config=self._quick_config))
            return self._policies

    def _simulate(self, principal: str, actions: list[str], resource: str) -> dict[str, PolicyAnswer]:
        """
        What the principal's own IAM policies say of each action on the resource. The bucket's policy isn't sent with
        it: IAM's simulator doesn't take one for a role, so bucket_policy_says reads it here.
        """
        return self._policy_reader().answers(principal, actions, resource)

    def _key_policy(self, key: str, bucket: str) -> dict:
        """
        A KMS key's own policy, read in the bucket's region.
        """
        kms = self.session.client("kms", region_name=self._safe_region(bucket), config=self._quick_config)
        return json.loads(kms.get_key_policy(KeyId=key, PolicyName="default")["Policy"])

    def _read_decisions(self, facts: AccessFacts) -> None:
        resource = resource_arn(facts.bucket, facts.key, facts.action)
        try:
            answer = self._simulate(facts.principal, [facts.action], resource)[facts.action]
            facts.iam_decision, facts.iam_why = _DECISION_OF.get(answer.decision), answer.why
        except (ClientError, BotoCoreError) as exc:
            facts.errors["simulate"] = _error_name(exc)
        facts.policy_says = bucket_policy_says(facts.policy, facts.principal, facts.action, resource)
        if not facts.kms_key:
            return
        try:
            facts.key_policy = self._key_policy(facts.kms_key, facts.bucket)
        except (ClientError, BotoCoreError, ValueError) as exc:
            facts.errors["kms"] = type(exc).__name__ if isinstance(exc, ValueError) else _error_name(exc)
        if key_policy_trust(facts.key_policy, facts.principal, facts.account) != "account":
            return
        try:
            decided = self._simulate(facts.principal, [KMS_DECRYPT], facts.kms_key)[KMS_DECRYPT]
            facts.kms_decision = _DECISION_OF.get(decided.decision)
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
        facts.principal = self._policy_reader().role_with_path(principal or facts.caller or "")
        if not facts.principal:
            raise ValueError("Couldn't tell who you are: pass principal= the role's or user's ARN")
        if facts.is_self and action != PUT_OBJECT:
            self._try_request(facts)
        self._read_key_exists(facts)
        ownership = self._read_bucket_side(facts)
        self._read_object_side(facts, ownership)
        self._read_decisions(facts)
        return access_report(facts)

