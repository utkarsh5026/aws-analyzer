"""
IAMAnalyzer: the reads behind the IAM pages. It lists every role with its policies, reads one role on its own, asks IAM
which services a role has used, and has IAM's policy simulator say whether a role may do something. Every call only reads.
"""

from __future__ import annotations

import threading
import time
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.analyzer import _BaseAnalyzer
from .._kit.errors import _error_code, _error_name, _Hint
from .._kit.names import close_names, did_you_mean, same_name

from .analysis.checks import check_of
from .analysis.parsing import (
    attached_policy, fill_policy, inline_policy, managed_documents, parse_listed_role, parse_role, parse_service_use,
)
from .helpers import parse_actions, parse_resource, parse_role_ref
from .models import AWS_MANAGED, AccountRoles, ActionCheck, Policy, Role, ServiceUse

USAGE_WAIT_SECONDS = 30.0
_FIRST_LOOK_SECONDS = 0.4
_LONGEST_PAUSE_SECONDS = 3.0
_IN_PROGRESS, _FAILED = "IN_PROGRESS", "FAILED"
_USES_PER_PAGE = 1000
_NO_SUCH_ROLE = "NoSuchEntity"

PERMISSIONS = {
    "roles": "iam:GetAccountAuthorizationDetails", "policies": "iam:GetPolicy and iam:GetPolicyVersion",
    "attached": "iam:ListAttachedRolePolicies", "inline": "iam:ListRolePolicies and iam:GetRolePolicy",
}


class IAMAnalyzer(_BaseAnalyzer):
    """
    Reads the account's IAM roles: every one (roles, then add_policies), one of them (role), the services it has used
    (service_uses) and whether it may do something (check). Returns dataclasses, never prints.
    """

    def __init__(self, session: Any = None, *, region: str | None = None, profile: str | None = None,  # noqa: PLR0913
                 client: Any = None, clients: dict[str, Any] | None = None, prices: dict[str, float] | None = None):
        super().__init__(session, region=region, profile=profile, prices=prices)
        self._clients = dict(clients or {})
        self._lock = threading.Lock()
        self.max_workers = 8
        self._documents: dict[str, Any] = {}
        self.client = client or self._clients.get("iam") or self.session.client("iam", config=self._config)

    @staticmethod
    def _try(errors: dict[str, str], section: str, read: Callable[[], Any], otherwise: Any) -> Any:
        """
        What `read` returns, or `otherwise` with the refusal noted under `section`.
        """
        try:
            return read()
        except (ClientError, BotoCoreError) as exc:
            errors[section] = _error_name(exc)
            return otherwise

    def role_names(self) -> list[Role]:
        """
        Every role's name, path and age, from the list alone (ListRoles): none of its policies.
        """
        return [parse_role(raw, []) for raw in self._paginate("list_roles", "Roles")]

    def roles(self) -> AccountRoles:
        """
        Every role with its trust policy, its own policies and the account's managed ones, and when it was last used, a
        thousand things to a request. AWS's managed policies come by name; add_policies() reads them.
        """
        details, documents = [], {}
        pages = self.client.get_paginator("get_account_authorization_details").paginate(
            Filter=["Role", "LocalManagedPolicy"])
        for page in pages:
            details += page.get("RoleDetailList", [])
            documents.update(managed_documents(page.get("Policies", [])))
        return AccountRoles([parse_listed_role(raw, documents) for raw in details])

    def add_policies(self, found: AccountRoles) -> None:
        """
        Fills in the AWS managed policies on the account's own roles, each read once. A refusal is noted in `errors`.
        """
        unread = [policy for role in found.roles if not role.is_service_linked for policy in role.unread]
        self._try(found.errors, "policies", lambda: self._read_policies(unread), None)

    def _read_policies(self, policies: list[Policy]) -> None:
        arns = list(dict.fromkeys(policy.arn for policy in policies))
        documents = dict(zip(arns, self._map(self._managed_document, arns)))
        for policy in policies:
            fill_policy(policy, documents[policy.arn])

    def _managed_document(self, arn: str) -> Any:
        """
        A managed policy's text in use. AWS's own are kept, since they change a few times a year.
        """
        if arn in self._documents:
            return self._documents[arn]
        version = self.client.get_policy(PolicyArn=arn)["Policy"]["DefaultVersionId"]
        document = self.client.get_policy_version(PolicyArn=arn, VersionId=version)["PolicyVersion"]["Document"]
        if attached_policy({"PolicyName": "", "PolicyArn": arn}, {}).kind == AWS_MANAGED:
            self._documents[arn] = document
        return document

    def _inline_policies(self, name: str) -> list[Policy]:
        written = self._paginate("list_role_policies", "PolicyNames", RoleName=name)
        return [inline_policy(self.client.get_role_policy(RoleName=name, PolicyName=policy)) for policy in written]

    def _closest(self, name: str, missing: ClientError) -> str:
        """
        The role whose name differs from `name` only by case, else a _Hint with the closest names.
        """
        try:
            names = [role.name for role in self.role_names()]
        except (ClientError, BotoCoreError):
            names = []
        real = same_name(name, names)
        if real not in (None, name):
            return real
        raise _Hint(f"There's no role called {name} in this account."
                    f"{did_you_mean(close_names(name, names))}") from missing

    def role(self, ref: str) -> tuple[Role, dict[str, str]]:
        """
        One role (its name or ARN) with every policy on it, and the parts that couldn't be read, by section. Raises
        _Hint when there's no such role.
        """
        name, errors = parse_role_ref(ref), {}
        try:
            raw = self.client.get_role(RoleName=name)["Role"]
        except ClientError as exc:
            if _error_code(exc) != _NO_SUCH_ROLE:
                raise
            name = self._closest(name, exc)
            raw = self.client.get_role(RoleName=name)["Role"]
        attached = self._try(errors, "attached", lambda: [attached_policy(each, {}) for each in self._paginate(
            "list_attached_role_policies", "AttachedPolicies", RoleName=name)], [])
        self._try(errors, "policies", lambda: self._read_policies(attached), None)
        inline = self._try(errors, "inline", lambda: self._inline_policies(name), [])
        return parse_role(raw, [*attached, *inline]), errors

    def service_uses(self, role_arn: str, *, wait: float = USAGE_WAIT_SECONDS) -> list[ServiceUse]:
        """
        Every service the role's policies allow, with when it last used it. IAM writes that report when it's asked, in a
        few seconds; raises _Hint when it takes longer than `wait`.
        """
        job = self.client.generate_service_last_accessed_details(  # read-only: IAM writes a report, changes nothing
            Arn=role_arn)["JobId"]
        deadline, pause = time.monotonic() + wait, _FIRST_LOOK_SECONDS
        answer = self.client.get_service_last_accessed_details(JobId=job, MaxItems=_USES_PER_PAGE)
        while answer["JobStatus"] == _IN_PROGRESS:
            if time.monotonic() >= deadline:
                raise _Hint("IAM is still working out what the role has used. Read it again in a minute.")
            time.sleep(pause)
            pause = min(pause * 2, _LONGEST_PAUSE_SECONDS)
            answer = self.client.get_service_last_accessed_details(JobId=job, MaxItems=_USES_PER_PAGE)
        if answer["JobStatus"] == _FAILED:
            raise _Hint("IAM couldn't work out what the role has used. Read it again in a minute.")
        found = list(answer.get("ServicesLastAccessed", []))
        while answer.get("IsTruncated"):
            answer = self.client.get_service_last_accessed_details(JobId=job, MaxItems=_USES_PER_PAGE,
                                                                   Marker=answer["Marker"])
            found += answer.get("ServicesLastAccessed", [])
        return [parse_service_use(raw) for raw in found]

    def check(self, role: Role, actions: str, resource: str = "") -> list[ActionCheck]:
        """
        Whether the role may do `actions` ('s3:GetObject, s3:PutObject') to `resource` (an ARN, an s3:// path, or '' for
        anything), as IAM's policy simulator says. It judges the role's own policies, its boundary and the
        organization's, not a bucket's or a key's. Raises ValueError for something that isn't an action or an ARN.
        """
        asked, on = parse_actions(actions), parse_resource(resource)
        answer = self.client.simulate_principal_policy(  # read-only: IAM's policy simulator evaluates, changes nothing
            PolicySourceArn=role.arn, ActionNames=asked, ResourceArns=[on])
        results = {result["EvalActionName"].lower(): result for result in answer["EvaluationResults"]}
        return [check_of(role, action, on, results.get(action.lower(), {})) for action in asked]
