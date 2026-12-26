"""
Why S3 said 403 (Access Denied): six checks in the order that finds the cause soonest, each in words with what to
change. Who is asking; whether the file is there (without s3:ListBucket a missing file also answers 403); the
organization's guards; IAM, the bucket policy and the network; the KMS key; and the object itself (owner, Requester
Pays). Pure: what was read comes in as AccessFacts, and nothing here asks AWS anything.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

from ..._kit.preflight import principal_arn as principal_arn
from ..._kit.preflight import without_path
from ..._kit.resource_policy import ALLOWS, DENIES, MAY_ALLOW, SILENT, _as_items, pattern_covers

PASSED = "passed"
FAILED = "failed"
UNKNOWN = "unknown"
SKIPPED = "skipped"
GET_OBJECT = "s3:GetObject"
PUT_OBJECT = "s3:PutObject"
LIST_BUCKET = "s3:ListBucket"
KMS_DECRYPT = "kms:Decrypt"
ACTIONS = {GET_OBJECT: "download it", PUT_OBJECT: "upload to it", LIST_BUCKET: "list it"}
ALLOWED = "allowed"
DENIED = "denied"
MISSING = "missing"
AWS_MANAGED_S3_KEY = "alias/aws/s3"
_GUARDS = ("service control policy", "resource control policy")
_EXPLICIT_RESOURCE = "explicit deny in a resource-based policy"
_EXPLICIT_IDENTITY = "explicit deny in an identity-based policy"
_NO_IDENTITY_ALLOW = "no identity-based policy allows"
_VPC_ENDPOINT = "vpc endpoint policy"
_DENY_CONDITIONS = {
    "aws:SecureTransport": "requests over plain HTTP",
    "aws:SourceVpce": "requests from outside a named VPC endpoint",
    "aws:SourceVpc": "requests from outside a named VPC",
    "aws:SourceIp": "requests from outside named IP ranges",
    "aws:PrincipalOrgID": "callers outside the organization",
}


@dataclass
class AccessFacts:
    """
    What was read about one request that S3 refused. Every field but the first four may be unknown (None), when
    it couldn't be read; `errors` says why (section -> error code).
    """

    bucket: str
    key: str
    action: str
    principal: str
    caller: str | None = None
    account: str | None = None
    tried: str | None = None
    denied_message: str = ""
    key_exists: bool | None = None
    account_block: dict[str, bool] | None = None
    bucket_block: dict[str, bool] | None = None
    policy: dict | None = None
    iam_decision: str | None = None
    iam_why: str = ""
    policy_says: str = SILENT
    kms_key: str | None = None
    key_policy: dict | None = None
    kms_decision: str | None = None
    requester_pays: bool | None = None
    owner_differs: bool | None = None
    errors: dict[str, str] = field(default_factory=dict)

    @property
    def is_self(self) -> bool:
        return self.caller is not None and principal_arn(self.caller) == without_path(self.principal)

    @property
    def is_object_action(self) -> bool:
        return self.action != LIST_BUCKET


@dataclass
class AccessCheck:
    """
    One of the six checks: its place, title, what it found in words, and the change that fixes it (with code to copy
    when there's one).
    """

    step: int
    title: str
    state: str
    says: str
    fix: str = ""
    fix_code: str = ""


@dataclass
class AccessReport:
    """
    The six checks and the verdict: the first check that failed is the cause.
    """

    facts: AccessFacts
    checks: list[AccessCheck]
    verdict: str
    cause: int | None = None

    @property
    def is_allowed(self) -> bool:
        return self.facts.tried == ALLOWED


def resource_arn(bucket: str, key: str, action: str) -> str:
    """
    The resource a policy must name for `action`: the bucket for ListBucket, the object for the others.
    """
    return f"arn:aws:s3:::{bucket}" if action == LIST_BUCKET else f"arn:aws:s3:::{bucket}/{key}"


def short_name(arn: str) -> str:
    """
    'arn:aws:iam::123456789012:role/orders-etl' -> 'role/orders-etl'.
    """
    return arn.rsplit(":", 1)[-1] if arn.startswith("arn:") else arn


def _names_action(statement: dict, action: str) -> bool:
    return any(pattern_covers(str(each).lower(), action.lower()) for each in _as_items(statement.get("Action")))


def resource_mistakes(policy: dict | None, bucket: str, action: str) -> list[str]:
    """
    Allow statements in a bucket policy that name `action` only on the wrong kind of resource, the classic mistake:
    ListBucket needs the bucket ('arn:aws:s3:::bucket'), GetObject and PutObject its objects
    ('arn:aws:s3:::bucket/*' or a folder's '/prefix/*').
    """
    bucket_arn = f"arn:aws:s3:::{bucket}"
    mistakes = []
    for index, statement in enumerate(_as_items((policy or {}).get("Statement"))):
        is_allow = statement.get("Effect") == "Allow" and _names_action(statement, action)
        resources = [str(each) for each in _as_items(statement.get("Resource"))]
        if not is_allow or not resources or any(_is_right_kind(each, bucket_arn, action) for each in resources):
            continue
        name = statement.get("Sid") or f"statement {index + 1}"
        needed = resource_arn(bucket, "*", action)
        mistakes.append(f"{name} allows {action} on {', '.join(resources)}, but it needs {needed}")
    return mistakes


def _is_right_kind(resource: str, bucket_arn: str, action: str) -> bool:
    if resource == "*":
        return True
    if action == LIST_BUCKET:
        return resource == bucket_arn
    return resource.startswith(f"{bucket_arn}/")


def deny_conditions(policy: dict | None, action: str) -> list[str]:
    """
    What the bucket policy's Deny statements on `action` refuse, in words: 'requests over plain HTTP', ...
    """
    refused = []
    for statement in _as_items((policy or {}).get("Statement")):
        if statement.get("Effect") != "Deny" or not _names_action(statement, action):
            continue
        for keys in (statement.get("Condition") or {}).values():
            refused += [words for key, words in _DENY_CONDITIONS.items() if key in (keys or {})]
    return sorted(set(refused))


def _names_callers_account(statement: dict, account: str | None) -> bool:
    """
    Whether a statement for everyone is held to the account's own callers, as in the policy of AWS's own aws/s3 key,
    which every one of them may use through S3 without a permission of their own.
    """
    named = (keys.get("kms:CallerAccount") for keys in (statement.get("Condition") or {}).values())
    return account is not None and any(account in map(str, _as_items(each)) for each in named)


def key_policy_trust(key_policy: dict | None, principal: str, account: str | None,
                     action: str = KMS_DECRYPT) -> str | None:
    """
    How a KMS key's policy treats `principal` for an action: 'direct' (it lets it in itself), 'account' (it lets IAM
    decide, by naming the account), 'none', or None when the policy wasn't read.
    """
    if key_policy is None:
        return None
    root = f"arn:aws:iam::{account}:root" if account else ""
    trust = "none"
    for statement in _as_items(key_policy.get("Statement")):
        is_allow = statement.get("Effect") == "Allow" and _names_action(statement, action)
        who = statement.get("Principal") or {}
        named = ["*"] if who == "*" else [str(each) for each in _as_items(who.get("AWS"))]
        if is_allow and (principal in named or ("*" in named and _names_callers_account(statement, account))):
            return "direct"
        if is_allow and (root in named or account in named or "*" in named):
            trust = "account"
    return trust


def _who_check(facts: AccessFacts) -> AccessCheck:
    title = "Who is asking"
    if facts.caller is None:
        says = "STS couldn't say who you are, so the checks below use the role you named."
        return AccessCheck(1, title, UNKNOWN, says)
    if facts.is_self:
        says = f"{short_name(facts.principal)} in account {facts.account}. Not a stale key or another profile."
        return AccessCheck(1, title, PASSED, says)
    says = (
        f"Checking for {short_name(facts.principal)}. You're signed in as {short_name(principal_arn(facts.caller))}, "
        "so S3 isn't asked as it: the checks below read its policies instead."
    )
    return AccessCheck(1, title, PASSED, says)


def _exists_check(facts: AccessFacts) -> AccessCheck:
    title = "Is the file there?"
    if not facts.is_object_action or facts.action == PUT_OBJECT:
        return AccessCheck(2, title, SKIPPED, "Nothing to look for: this request doesn't need an existing file.")
    if facts.key_exists:
        return AccessCheck(2, title, PASSED, "Yes, and the key's spelling and case match.")
    if facts.key_exists is False or facts.tried == MISSING:
        slash = " It starts with '/', which S3 keeps as part of the key." if facts.key.startswith("/") else ""
        says = f"There's no file at {facts.key}. Keys are case-sensitive and every character counts.{slash}"
        return AccessCheck(2, title, FAILED, says, fix="Check the key's spelling, case and folder.")
    says = (
        "Couldn't look: without s3:ListBucket, S3 answers 403 for a missing file too, so a typo looks like "
        "a permission problem."
    )
    return AccessCheck(2, title, UNKNOWN, says, fix="Grant s3:ListBucket on the bucket to tell the two apart.")


def _guards_check(facts: AccessFacts) -> AccessCheck:
    title = "Organization and public-access guards"
    message = facts.denied_message.lower()
    for guard in _GUARDS:
        if guard in message:
            says = f"S3 says a {guard} denies it. It's set in AWS Organizations, outside this account."
            return AccessCheck(3, title, FAILED, says, fix="Ask your AWS administrators which policy and why.")
    if facts.tried == ALLOWED:
        return AccessCheck(3, title, PASSED, "S3 allowed the request, so no guard refuses it.")
    if not facts.denied_message:
        says = (
            "Organizations' policies can't be read from here, and S3 wasn't asked as this principal, "
            "so this can't be ruled out."
        )
        return AccessCheck(3, title, UNKNOWN, says)
    says = "S3's answer doesn't name a service or resource control policy."
    return AccessCheck(3, title, PASSED, says)


def _message_cause(facts: AccessFacts) -> str:
    message = facts.denied_message.lower()
    if _EXPLICIT_RESOURCE in message:
        return "The bucket policy explicitly denies it."
    if _EXPLICIT_IDENTITY in message:
        return f"An IAM policy on {short_name(facts.principal)} explicitly denies it."
    if _NO_IDENTITY_ALLOW in message:
        return f"No IAM policy on {short_name(facts.principal)} allows {facts.action}."
    if _VPC_ENDPOINT in message:
        return "The VPC endpoint's policy denies it."
    return ""


def _is_let_in_by_bucket(facts: AccessFacts) -> bool:
    return facts.policy_says in (ALLOWS, MAY_ALLOW)


def _decision_cause(facts: AccessFacts) -> str:
    if facts.policy_says == DENIES:
        return "The bucket policy explicitly denies it."
    if facts.iam_decision == "explicitDeny":
        return f"A policy explicitly denies {facts.action}. {facts.iam_why}".strip()
    if facts.iam_decision == "implicitDeny" and not _is_let_in_by_bucket(facts):
        return f"Nothing allows {facts.action} for {short_name(facts.principal)}."
    return ""


def _policy_fix(facts: AccessFacts) -> str:
    resource = resource_arn(facts.bucket, "*", facts.action)
    statement = {"Effect": "Allow", "Action": facts.action, "Resource": resource}
    return json.dumps({"Version": "2012-10-17", "Statement": [statement]}, indent=2)


def _policies_check(facts: AccessFacts) -> AccessCheck:
    title = "IAM, bucket policy and network"
    cause = _message_cause(facts) or _decision_cause(facts)
    is_allowed = facts.tried == ALLOWED or (facts.iam_decision == "allowed" and not facts.denied_message)
    mistakes = [] if is_allowed else resource_mistakes(facts.policy, facts.bucket, facts.action)
    refused = deny_conditions(facts.policy, facts.action)
    if mistakes:
        says = f"{cause} {mistakes[0]}.".strip()
        return AccessCheck(4, title, FAILED, says, fix="Name the right resource in that statement.")
    is_missing = facts.iam_decision == "implicitDeny" and facts.policy_says != DENIES
    if cause and (is_missing or _NO_IDENTITY_ALLOW in facts.denied_message.lower()):
        fix = f"Add to {short_name(facts.principal)}'s IAM policy:"
        return AccessCheck(4, title, FAILED, cause, fix=fix, fix_code=_policy_fix(facts))
    if cause:
        return AccessCheck(4, title, FAILED, cause)
    if facts.iam_decision == "implicitDeny":
        says = (
            f"No IAM policy on {short_name(facts.principal)} allows it, but the bucket policy seems to, which is "
            "enough when both are in one account."
        )
        return AccessCheck(4, title, UNKNOWN, says)
    if refused:
        says = f"Allowed, but the bucket policy denies {', '.join(refused)}: check where the request comes from."
        return AccessCheck(4, title, UNKNOWN, says)
    if facts.iam_decision == "allowed":
        says = (
            "IAM and the bucket policy allow it (simulated: a strong hint, not proof; session policies, "
            "permission boundaries and VPC endpoint policies aren't simulated)."
        )
        return AccessCheck(4, title, PASSED, says)
    why = facts.errors.get("simulate", "not simulated")
    return AccessCheck(4, title, UNKNOWN, f"Couldn't simulate the policies ({why}).")


def _key_policy_fix(facts: AccessFacts) -> str:
    statement = {
        "Sid": "AllowDecrypt",
        "Effect": "Allow",
        "Principal": {"AWS": facts.principal},
        "Action": "kms:Decrypt",
        "Resource": "*",
    }
    return json.dumps(statement, indent=2)


def _kms_check(facts: AccessFacts) -> AccessCheck:
    title = "Encryption"
    if not facts.is_object_action:
        return AccessCheck(5, title, SKIPPED, "Listing doesn't decrypt anything.")
    if not facts.kms_key:
        return AccessCheck(5, title, PASSED, "Encrypted with S3's own keys: nothing more to allow.")
    key = facts.kms_key
    is_other_account = facts.account is not None and facts.account not in facts.principal
    if AWS_MANAGED_S3_KEY in key and is_other_account:
        says = "The file uses the AWS managed key aws/s3, which another account can never use."
        return AccessCheck(5, title, FAILED, says, fix="Encrypt with a customer managed key that trusts that account.")
    trust = key_policy_trust(facts.key_policy, facts.principal, facts.account)
    is_refused = facts.kms_decision in ("implicitDeny", "explicitDeny") or "kms:decrypt" in facts.denied_message.lower()
    if trust == "none" or is_refused:
        says = f"The file uses KMS key {short_name(key)}, and {short_name(facts.principal)} can't use it to decrypt."
        return AccessCheck(5, title, FAILED, says, fix="Add to the key's policy:", fix_code=_key_policy_fix(facts))
    if trust is None:
        why = facts.errors.get("kms", "not read")
        says = f"The file uses KMS key {short_name(key)}, whose policy couldn't be read ({why})."
        return AccessCheck(5, title, UNKNOWN, says)
    says = f"KMS key {short_name(key)} lets {short_name(facts.principal)} decrypt."
    return AccessCheck(5, title, PASSED, says)


def _object_check(facts: AccessFacts) -> AccessCheck:
    title = "Owner and Requester Pays"
    if facts.requester_pays:
        says = "The bucket is Requester Pays: every request must say it pays, or S3 answers 403."
        fix = "Add --request-payer requester (RequestPayer='requester' in boto3)."
        return AccessCheck(6, title, FAILED, says, fix=fix)
    if facts.owner_differs:
        says = (
            "Another account owns this file (uploaded with ACLs on), so the bucket policy's Allow doesn't cover it."
        )
        fix = "Set Object Ownership to Bucket owner enforced, which makes the bucket own every file."
        return AccessCheck(6, title, FAILED, says, fix=fix)
    if facts.requester_pays is None and facts.owner_differs is None:
        return AccessCheck(6, title, UNKNOWN, "Couldn't read the bucket's payment setting or the file's owner.")
    return AccessCheck(6, title, PASSED, "The bucket owns the file and Requester Pays is off.")


def _verdict(facts: AccessFacts, checks: list[AccessCheck]) -> tuple[str, int | None]:
    wants = ACTIONS.get(facts.action, facts.action)
    if facts.tried == ALLOWED:
        return f"You can {wants} right now: S3 allowed it a moment ago, so the 403 came from another caller.", None
    failed = next((check for check in checks if check.state == FAILED), None)
    if failed:
        return failed.says, failed.step
    unknown = [check.title.lower() for check in checks if check.state == UNKNOWN]
    if unknown:
        return f"Nothing found yet: these couldn't be checked: {'; '.join(unknown)}.", None
    return (
        "None of the six checks found the cause: look at session policies, permission boundaries and the VPC "
        "endpoint's policy, which can't be read from here.",
        None,
    )


def access_report(facts: AccessFacts) -> AccessReport:
    """
    The six checks on what was read, and the verdict: the first that failed is the cause.
    """
    checks = [
        _who_check(facts),
        _exists_check(facts),
        _guards_check(facts),
        _policies_check(facts),
        _kms_check(facts),
        _object_check(facts),
    ]
    verdict, cause = _verdict(facts, checks)
    return AccessReport(facts=facts, checks=checks, verdict=verdict, cause=cause)
