"""
Whether a job that changes something would be allowed, asked before its first request: AWS checks each request only
when it arrives, so a job missing its last permission would stop half done. A write lists its needs (each action, on
what, and what for), PolicyReader asks IAM's policy simulator about them, which tries nothing, and preflight_of puts
the answers together: ready, blocked, or not sure. What a service's own resource policies say (a bucket's, a KMS
key's) is the service's to add, since the simulator reads only the caller's side.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .errors import _error_name, _why

ALLOWED, DENIED, UNKNOWN = "allowed", "denied", "unknown"
MISSING, REFUSED = "missing", "refused"
READY, BLOCKED, UNSURE = "ready", "blocked", "unsure"
_ASSUMED_ROLE = re.compile(r"^arn:(aws[a-z-]*):sts::(\d{12}):assumed-role/([^/]+)/.+$")
_ROOT_USER = re.compile(r"^arn:aws[a-z-]*:iam::\d{12}:root$")
_POLICY_VERSION = "2012-10-17"


@dataclass(frozen=True)
class PolicyAnswer:
    """
    What policies say about one action on one resource: ALLOWED, MISSING (nothing allows it, so adding a permission
    fixes it), REFUSED (something denies it, which no added permission undoes) or UNKNOWN; and why, in a sentence.
    """

    decision: str
    why: str = ""


@dataclass(frozen=True)
class PermissionNeed:
    """
    One permission a job needs: the action, what it's for ('put the files there'), the ARNs to ask about (real ones,
    since a policy may allow one folder and not another) and the ARN a policy would name. `if_missing` is for one the
    job runs without: what's lost then.
    """

    action: str
    purpose: str
    resources: tuple[str, ...]
    grant: str
    if_missing: str = ""


@dataclass
class PermissionCheck:
    """
    A PermissionNeed with its answer: 'allowed', 'denied' or 'unknown', why, whether adding the permission would fix
    it, and whether the job can't go without it.
    """

    action: str
    purpose: str
    decision: str
    why: str
    grant: str
    is_fixable: bool = False
    is_essential: bool = True


@dataclass
class Preflight:
    """
    Every permission a job needs, the refused ones first: `state` is READY, BLOCKED (one it can't go without is
    refused) or UNSURE. `who` is who AWS would refuse, `problem` why IAM couldn't be asked, and `policy` the IAM
    policy, as JSON, that adds what's missing ('' when none would help).
    """

    state: str
    who: str
    account: str
    checks: list[PermissionCheck]
    problem: str = ""
    policy: str = ""


@dataclass(frozen=True)
class SignedIn:
    """
    Who is signed in: the ARN STS gives, the IAM ARN policies are attached to, and the account.
    """

    arn: str
    principal: str
    account: str

    @property
    def words(self) -> str:
        """
        'the role notebook-role', 'the user bo'.
        """
        kind, _, path = self.principal.rsplit(":", 1)[-1].partition("/")
        return f"the {kind} {path.rsplit('/', 1)[-1]}" if path else f"the {kind} user"


def principal_arn(caller: str) -> str:
    """
    The IAM ARN that policies name for a caller: an assumed role's session ARN
    ('arn:aws:sts::123456789012:assumed-role/etl/i-0abc') -> its role ('arn:aws:iam::123456789012:role/etl'). The
    session's ARN leaves out a role's path ('service-role/'), which PolicyReader.role_with_path looks up.
    """
    match = _ASSUMED_ROLE.match(caller)
    if not match:
        return caller
    partition, account, role = match.groups()
    return f"arn:{partition}:iam::{account}:role/{role}"


def without_path(arn: str) -> str:
    """
    'arn:aws:iam::123456789012:role/service-role/etl' -> 'arn:aws:iam::123456789012:role/etl'.
    """
    start, _, name = arn.rpartition(":")
    kind, _, path = name.partition("/")
    return f"{start}:{kind}/{path.rsplit('/', 1)[-1]}" if path else arn


def _denied_by(result: dict[str, Any]) -> str:
    """
    The policies whose statements deny it, as IAM names them, or '' when it doesn't say.
    """
    names = dict.fromkeys(each.get("SourcePolicyId", "") for each in result.get("MatchedStatements") or [])
    return ", ".join(name for name in names if name)


def policy_answer(result: dict[str, Any]) -> PolicyAnswer:
    """
    One of SimulatePrincipalPolicy's EvaluationResults, asked about one resource, as a PolicyAnswer.
    """
    specific = (result.get("ResourceSpecificResults") or [{}])[0]
    decision = specific.get("EvalResourceDecision") or result.get("EvalDecision", "")
    missing = list(specific.get("MissingContextValues") or result.get("MissingContextValues") or [])
    boundary = (specific.get("PermissionsBoundaryDecisionDetail") or result.get("PermissionsBoundaryDecisionDetail")
                or {})
    organization = result.get("OrganizationsDecisionDetail") or {}
    if decision == "allowed":
        return PolicyAnswer(ALLOWED)
    if organization.get("AllowedByOrganizations") is False:
        return PolicyAnswer(REFUSED, "Your organization's policies don't allow it, which nothing in this account can "
                                     "change. Ask whoever runs the organization.")
    if boundary.get("AllowedByPermissionsBoundary") is False:
        return PolicyAnswer(REFUSED, "Your permissions boundary doesn't allow it, so it has to be changed first.")
    if decision == "explicitDeny":
        named = _denied_by(specific) or _denied_by(result) or "One of your IAM policies"
        return PolicyAnswer(REFUSED, f"{named} denies it, and a denial wins over any permission.")
    if missing or not decision:
        depends = f"It depends on {', '.join(missing)}, known only when the request is made." if missing else ""
        return PolicyAnswer(UNKNOWN, depends or "IAM gave no answer.")
    return PolicyAnswer(MISSING, "None of your IAM policies allows it.")


class PolicyReader:
    """
    Who is signed in, and what IAM's policy simulator says they may do, over an iam and an sts client.
    """

    def __init__(self, iam: Any, sts: Any):
        self.iam = iam
        self.sts = sts

    def caller(self) -> SignedIn:
        """
        Who is signed in. Raises ClientError or BotoCoreError when STS doesn't say.
        """
        identity = self.sts.get_caller_identity()
        arn = identity.get("Arn", "")
        return SignedIn(arn, self.role_with_path(arn), identity.get("Account", ""))

    def role_with_path(self, arn: str) -> str:
        """
        principal_arn(arn), with the role's path when IAM gives it: SageMaker's roles are usually in 'service-role/',
        and the simulator finds none without it.
        """
        match = _ASSUMED_ROLE.match(arn)
        if not match:
            return arn
        guessed = principal_arn(arn)
        try:
            found = self.iam.get_role(RoleName=match[3])["Role"]["Arn"]
        except (ClientError, BotoCoreError):
            return guessed
        return found if without_path(found) == guessed else guessed

    def answers(self, principal: str, actions: list[str], resource: str) -> dict[str, PolicyAnswer]:
        """
        Whether `principal` may do each action to `resource`, by its own policies. Nothing is tried. Raises
        ClientError or BotoCoreError when IAM can't be asked.
        """
        if _ROOT_USER.match(principal):
            return dict.fromkeys(actions, PolicyAnswer(ALLOWED))
        answer = self.iam.simulate_principal_policy(  # read-only: IAM's simulator evaluates, changes nothing
            PolicySourceArn=principal, ActionNames=actions, ResourceArns=[resource])
        found = {result["EvalActionName"].lower(): policy_answer(result) for result in answer["EvaluationResults"]}
        return {action: found.get(action.lower(), policy_answer({})) for action in actions}


def cant_ask_words(exc: ClientError | BotoCoreError) -> str:
    """
    Why IAM couldn't be asked, and what would let it be.
    """
    name = _error_name(exc)
    if name == "NoSuchEntity":
        return "IAM can't find your role by its name alone: the check needs iam:GetRole to look up its full ARN."
    return f"IAM couldn't be asked ({_why(name, 'iam:SimulatePrincipalPolicy')})."


def _resource_words(arn: str) -> str:
    """
    'arn:aws:s3:::lake/raw/a.csv' -> 'lake/raw/a.csv'.
    """
    return arn.split(":", 5)[-1]


def check_permission(need: PermissionNeed, answers: list[PolicyAnswer]) -> PermissionCheck:
    """
    A PermissionNeed's answer from the answer for each of its resources, in their order: refused when any of them is,
    naming the first when others are allowed.
    """
    by_decision = {answer.decision: (answer, _resource_words(resource))
                   for resource, answer in reversed(list(zip(need.resources, answers, strict=True)))}
    worst = next((by_decision[each] for each in (REFUSED, MISSING, UNKNOWN) if each in by_decision), None)
    check = PermissionCheck(need.action, need.purpose, ALLOWED, "", need.grant, is_essential=not need.if_missing)
    if worst is None:
        return check
    answer, place = worst
    check.decision = UNKNOWN if answer.decision == UNKNOWN else DENIED
    check.is_fixable = answer.decision == MISSING
    where = f"For {place}, though not everywhere: " if ALLOWED in by_decision else ""
    check.why = " ".join(part for part in (where + answer.why, need.if_missing) if part)
    return check


def policy_for(checks: Iterable[PermissionCheck]) -> str:
    """
    The IAM policy that adds every permission that's only missing, a statement per resource, as JSON; '' for none.
    """
    by_grant: dict[str, list[str]] = {}
    for check in checks:
        if check.is_fixable:
            by_grant.setdefault(check.grant, []).append(check.action)
    if not by_grant:
        return ""
    statements = [{"Effect": "Allow", "Action": sorted(set(actions)), "Resource": grant}
                  for grant, actions in by_grant.items()]
    return json.dumps({"Version": _POLICY_VERSION, "Statement": statements}, indent=2)


def preflight_of(caller: SignedIn | None, checks: list[PermissionCheck], problem: str = "") -> Preflight:
    """
    The checks put together, what stops the job first. One the job can go without never blocks it.
    """
    order = {DENIED: 0, UNKNOWN: 1, ALLOWED: 2}
    ordered = sorted(checks, key=lambda check: (order[check.decision], not check.is_essential))
    is_blocked = any(check.decision == DENIED and check.is_essential for check in checks)
    is_unsure = bool(problem) or any(check.decision != ALLOWED for check in checks)
    state = BLOCKED if is_blocked else UNSURE if is_unsure else READY
    who, account = (caller.words, caller.account) if caller else ("", "")
    return Preflight(state, who, account, ordered, problem, policy_for(ordered))
