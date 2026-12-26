"""
S3Analyzer's reads for whether an upload or a copy would be allowed, asked before it starts: who is signed in, what
IAM's policy simulator says of each permission it needs, and the buckets' and KMS keys' own policies, which the
simulator leaves out. Everything here only reads.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _error_code, _is_denied
from ..._kit.preflight import (
    UNKNOWN, PermissionCheck, PermissionNeed, PolicyAnswer, Preflight, SignedIn, cant_ask_words, check_permission,
    preflight_of,
)

from ..analysis.access import AWS_MANAGED_S3_KEY, key_policy_trust
from ..analysis.arrivals import ArrivalPlan
from ..analysis.bucket_policy import bucket_policy_says, with_bucket_policy
from ..analysis.write_needs import (
    TagLook, WriteKeys, arrival_needs, going_files, needs_tag_look, sampled, with_key_policy, with_tags,
)
from ..helpers import parse_s3_uri

TAGS_LOOKED_MOST = 200
_NO_POLICY = {"NoSuchBucketPolicy"}
_NO_ENCRYPTION = {"ServerSideEncryptionConfigurationNotFoundError"}
_KEY_ARN = "arn:aws:kms:{region}:{account}:key/{key}"


@dataclass
class _Policies:
    """
    The buckets' and keys' own policies a job meets, by bucket name and key ARN, and those that couldn't be read.
    """

    buckets: dict[str, dict | None] = field(default_factory=dict)
    keys: dict[str, dict | None] = field(default_factory=dict)
    unread: set[str] = field(default_factory=set)


def _bucket_of(arn: str) -> str:
    return arn.split(":::", 1)[-1].split("/", 1)[0]


class _WriteAccessReads:
    """
    S3Analyzer's arrival_access().
    """

    _policy_reader: Callable[[], Any]
    _simulate: Callable[..., dict[str, PolicyAnswer]]
    _key_policy: Callable[[str, str], dict]
    _client_for: Callable[[str], Any]
    _safe_region: Callable[[str], str | None]
    _map: Callable[..., list]

    def _bucket_policy(self, bucket: str) -> dict | None:
        try:
            return json.loads(self._client_for(bucket).get_bucket_policy(Bucket=bucket)["Policy"])
        except ClientError as exc:
            if _error_code(exc) in _NO_POLICY:
                return None
            raise

    def _bucket_key(self, bucket: str, account: str) -> str:
        """
        The ARN of the KMS key the bucket encrypts new files with, '' for S3's own keys, which need no permission.
        """
        try:
            answer = self._client_for(bucket).get_bucket_encryption(Bucket=bucket)
        except ClientError as exc:
            if _error_code(exc) in _NO_ENCRYPTION:
                return ""
            raise
        rules = answer["ServerSideEncryptionConfiguration"].get("Rules") or [{}]
        default = rules[0].get("ApplyServerSideEncryptionByDefault") or {}
        key = default.get("KMSMasterKeyID", "")
        is_own_key = default.get("SSEAlgorithm", "").startswith("aws:kms") and key and AWS_MANAGED_S3_KEY not in key
        if not is_own_key or key.startswith("arn:"):
            return key if is_own_key else ""
        return _KEY_ARN.format(region=self._safe_region(bucket), account=account, key=key)

    def _source_key(self, uri: str) -> str:
        bucket, key = parse_s3_uri(uri)
        try:
            head = self._client_for(bucket).head_object(Bucket=bucket, Key=key)
        except (ClientError, BotoCoreError):
            return ""
        return head.get("SSEKMSKeyId", "")

    def _write_keys(self, plan: ArrivalPlan, kind: str, account: str) -> tuple[WriteKeys, str]:
        """
        The KMS keys the job uses, and what couldn't be read about them, in words.
        """
        sources = sampled(file.source for file in going_files(plan)) if kind == "copy" else []
        found = tuple(sorted({key for key in self._map(self._source_key, sources) if key}))
        try:
            return WriteKeys(found, self._bucket_key(plan.bucket, account)), ""
        except (ClientError, BotoCoreError):
            unread = (f"Your role can't read how {plan.bucket} encrypts new files (s3:GetEncryptionConfiguration). If "
                      "it uses its own KMS key, you need kms:GenerateDataKey on that key too.")
            return WriteKeys(found), unread

    def _read_policies(self, plan: ArrivalPlan, needs: list[PermissionNeed]) -> _Policies:
        """
        The own policy of each bucket and key the needs name.
        """
        found = _Policies()
        for arn in {resource for need in needs for resource in need.resources}:
            is_key = ":kms:" in arn
            name = arn if is_key else _bucket_of(arn)
            kept = found.keys if is_key else found.buckets
            if name in kept:
                continue
            try:
                kept[name] = self._key_policy(arn, plan.bucket) if is_key else self._bucket_policy(name)
            except (ClientError, BotoCoreError, ValueError):
                kept[name] = None
                found.unread.add(name)
        return found

    def _ask(self, caller: SignedIn, needs: list[PermissionNeed]) -> dict[tuple[str, str], PolicyAnswer]:
        """
        IAM's answers by (action, resource), one request per resource.
        """
        actions_on: dict[str, list[str]] = {}
        for need in needs:
            for resource in need.resources:
                actions_on.setdefault(resource, []).append(need.action)
        asked = [(resource, list(dict.fromkeys(actions))) for resource, actions in actions_on.items()]
        answers = self._map(lambda each: self._simulate(caller.principal, each[1], each[0]), asked)
        return {(action, resource): answer for (resource, _), found in zip(asked, answers, strict=True)
                for action, answer in found.items()}

    @staticmethod
    def _with_own_policies(caller: SignedIn, policies: _Policies, action: str, resource: str,
                           own: PolicyAnswer) -> PolicyAnswer:
        """
        IAM's answer put together with the bucket's or the key's own policy.
        """
        if ":kms:" in resource:
            policy = None if resource in policies.unread else policies.keys.get(resource)
            return with_key_policy(own, key_policy_trust(policy, caller.principal, caller.account, action))
        bucket = _bucket_of(resource)
        says = bucket_policy_says(policies.buckets.get(bucket), caller.principal, action, resource)
        return with_bucket_policy(own, says, is_read=bucket not in policies.unread)

    def _has_tags(self, uri: str) -> bool:
        bucket, key = parse_s3_uri(uri)
        return bool(self._client_for(bucket).get_object_tagging(Bucket=bucket, Key=key).get("TagSet"))

    def _look_for_tags(self, plan: ArrivalPlan) -> TagLook:
        """
        How many of the first TAGS_LOOKED_MOST source files have tags, a request each; the first one alone, to stop
        there when S3 won't say.
        """
        sources = [file.source for file in going_files(plan)]
        looked = sources[:TAGS_LOOKED_MOST]
        try:
            tagged = [self._has_tags(looked[0]), *self._map(self._has_tags, looked[1:])]
        except (ClientError, BotoCoreError) as exc:
            is_refused = isinstance(exc, ClientError) and _is_denied(_error_code(exc))
            return TagLook(0, 0, len(sources), can_read=not is_refused)
        return TagLook(sum(tagged), len(looked), len(sources))

    def arrival_access(self, plan: ArrivalPlan, kind: str = "upload") -> Preflight:
        """
        Whether the role may do all of what a plan's 'upload' or 'copy' needs, before anything is sent: each
        permission allowed, denied or unknown, why, and the policy that adds what's missing. Nothing is tried, so an
        answer is a strong hint and not a promise; what can't be read is said rather than raised.
        """
        try:
            caller = self._policy_reader().caller()
        except (ClientError, BotoCoreError) as exc:
            return preflight_of(None, [], f"AWS didn't say who you are ({_error_code(exc)})."
                                if isinstance(exc, ClientError) else "AWS couldn't be reached to ask who you are.")
        keys, unread = self._write_keys(plan, kind, caller.account)
        needs = arrival_needs(plan, kind, keys)
        try:
            answers = self._ask(caller, needs)
        except (ClientError, BotoCoreError) as exc:
            unasked = [check_permission(need, [PolicyAnswer(UNKNOWN)] * len(need.resources)) for need in needs]
            return preflight_of(caller, unasked, cant_ask_words(exc))

        judge = partial(self._with_own_policies, caller, self._read_policies(plan, needs))
        checks: list[PermissionCheck] = []
        for need in needs:
            judged = [judge(need.action, each, answers[need.action, each]) for each in need.resources]
            checks.append(check_permission(need, judged))
        if needs_tag_look(checks):
            checks = with_tags(checks, self._look_for_tags(plan))
        return preflight_of(caller, checks, unread)
