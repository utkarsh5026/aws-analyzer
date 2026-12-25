"""
What IAMAnalyzer returns: a role with its trust policy and its permission policies, each read into statements, when it
was last used, and which services it has used.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

ALLOW, DENY = "Allow", "Deny"
INLINE, CUSTOMER, AWS_MANAGED = "inline", "yours", "AWS's"
SERVICE_LINKED_PATH = "/aws-service-role/"
RESERVED_PATH = "/aws-reserved/"


@dataclass(frozen=True)
class Condition:
    """
    One condition of a statement: how it compares ('StringEquals'), what (the key) and with which values.
    """

    operator: str
    key: str
    values: tuple[str, ...]


@dataclass
class Statement:
    """
    One statement of a policy. `actions` and `resources` are what it covers; with `is_all_but_actions` /
    `is_all_but_resources` (NotAction, NotResource), everything but them. `principals` is (kind, name) pairs, only in a
    trust policy.
    """

    effect: str
    actions: list[str]
    resources: list[str] = field(default_factory=list)
    conditions: list[Condition] = field(default_factory=list)
    principals: list[tuple[str, str]] = field(default_factory=list)
    is_all_but_actions: bool = False
    is_all_but_resources: bool = False
    sid: str = ""

    @property
    def is_allow(self) -> bool:
        return self.effect == ALLOW


@dataclass
class Policy:
    """
    A permission policy on a role: `kind` is INLINE (written on the role itself), CUSTOMER (a managed policy of the
    account's own) or AWS_MANAGED. `document` is None until it's read, or when it couldn't be.
    """

    name: str
    kind: str
    arn: str = ""
    document: dict[str, Any] | None = None
    statements: list[Statement] = field(default_factory=list)


@dataclass
class Role:
    """
    An IAM role. `last_used` is None when nothing used it in the 400 days IAM keeps; `max_session` (seconds) and
    `description` are only known once the role is read on its own.
    """

    name: str
    arn: str
    path: str
    created: datetime | None
    trust: list[Statement]
    trust_document: dict[str, Any]
    policies: list[Policy] = field(default_factory=list)
    last_used: datetime | None = None
    last_used_region: str = ""
    boundary: str = ""
    description: str = ""
    max_session: int | None = None
    tags: dict[str, str] = field(default_factory=dict)

    @property
    def is_service_linked(self) -> bool:
        """
        Whether an AWS service made it and looks after it: nobody here can change it.
        """
        return self.path.startswith(SERVICE_LINKED_PATH)

    @property
    def is_reserved(self) -> bool:
        """
        Whether IAM Identity Center (single sign-on) made it, from a permission set.
        """
        return self.path.startswith(RESERVED_PATH)

    @property
    def is_yours(self) -> bool:
        return not (self.is_service_linked or self.is_reserved)

    @property
    def unread(self) -> list[Policy]:
        """
        The policies whose text hasn't been read.
        """
        return [policy for policy in self.policies if policy.document is None]


@dataclass
class AccountRoles:
    """
    Every role of the account; `errors` holds the parts that couldn't be read, by section, with AWS's error code.
    """

    roles: list[Role]
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class ServiceUse:
    """
    One service a role's policies let it use, and when it last did (None: not in the 400 days IAM keeps).
    """

    prefix: str
    name: str
    last_used: datetime | None = None
    region: str = ""


@dataclass
class ActionCheck:
    """
    What IAM's policy simulator says about one action on one resource: 'allowed', 'denied' or 'unknown', and why.
    `by` names the policies that decided it, `allowed_on` where the role may do it instead, `missing` the condition keys
    the answer hangs on.
    """

    action: str
    resource: str
    decision: str
    why: str
    by: list[str] = field(default_factory=list)
    allowed_on: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    is_fixable: bool = False
