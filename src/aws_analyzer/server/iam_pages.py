"""
An IAM role's page as data, read with IAMAnalyzer and turned into what the page draws with the pure analysis in
iam/analysis/:

    GET /api/iam/role?name=                     the role: a sentence on whether it's all right, who can use it, what it
                                                can do (a line per service), its policies as written, what to fix and
                                                the checks it passed
    GET /api/iam/usage?name=                    which services it used and which it never does, and what to take away:
                                                slower, since IAM writes that report when it's asked
    GET /api/iam/check?name=&actions=&resource= whether it may do something, as IAM's policy simulator says, with what
                                                stops it and the policy that would let it

A role is kept for PAGE_KEPT seconds, so moving between its tabs reads nothing, and its usage for USAGE_KEPT. Nothing here
writes to AWS: every fix is a command to copy.
"""

from __future__ import annotations

import json
import threading
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .._kit.fmt import _utcnow
from ..iam.analysis.answers import role_answers
from ..iam.analysis import (
    RoleStatus, ServiceReach, Verdict, allow_command, allow_document, is_admin, reach_words, role_overview, usage_story,
)
from ..iam.helpers import ANYTHING, parse_role_ref, resource_words
from ..iam.models import ActionCheck, Policy, Role, ServiceUse
from .iam_parts import PageTrusted, owner_of, page_trusted, unread_notes
from .page_parts import PageAnswer, PageFinding, page_answers, page_findings
from .runner import ReportRunner

SERVICE = "iam"
PAGE_KEPT = 60
USAGE_KEPT = 600
_NOT_SEEN = ("The simulator reads the role's own policies, its boundary and your organization's. A bucket's, queue's or "
             "key's own policy can still let it in or keep it out.")


@dataclass
class PageRole:
    """
    Which role the page is about, and how it's set up.
    """

    name: str
    arn: str
    path: str
    owner: str
    description: str
    created: datetime | None
    last_used: datetime | None
    last_used_region: str
    max_session: int | None
    boundary: str
    tags: dict[str, str]
    is_admin: bool


@dataclass
class PageReach:
    """
    What the role may do in one service: `level` is 'read', 'use', 'change' or 'everything', `where` the resources in
    short, `only` its conditions, `policies` which policies give it.
    """

    prefix: str
    title: str
    level: str
    where: list[str]
    is_everywhere: bool
    actions: list[str]
    resources: list[str]
    only: list[str]
    policies: list[str]
    all_but: list[str]


@dataclass
class PagePolicy:
    """
    One policy on the role as it's written, `kind` 'inline', 'yours' or "AWS's"; `document` None when it wasn't read.
    """

    name: str
    kind: str
    arn: str
    document: dict[str, Any] | None


@dataclass
class RolePage:
    """
    The page (see the module's docstring).
    """

    role: PageRole
    read_at: datetime
    status: RoleStatus
    verdict: Verdict
    trusted: list[PageTrusted]
    can: str
    reach: list[PageReach]
    policies: list[PagePolicy]
    trust_document: dict[str, Any]
    findings: list[PageFinding]
    answers: list[PageAnswer]
    passing: list[str]
    notes: list[str]


def _page_role(role: Role) -> PageRole:
    return PageRole(
        name=role.name, arn=role.arn, path=role.path, owner=owner_of(role), description=role.description,
        created=role.created, last_used=role.last_used, last_used_region=role.last_used_region,
        max_session=role.max_session, boundary=role.boundary, tags=role.tags, is_admin=is_admin(role),
    )


def _page_reach(each: ServiceReach) -> PageReach:
    return PageReach(each.prefix, each.title, each.level, each.where, each.is_everywhere, each.actions, each.resources,
                     each.only, each.policies, each.all_but)


def _page_policy(policy: Policy) -> PagePolicy:
    return PagePolicy(policy.name, policy.kind, policy.arn, policy.document)


def role_page(role: Role, errors: dict[str, str], now: datetime) -> RolePage:
    """
    The page of one role, from what was read about it.
    """
    overview = role_overview(role, now)
    return RolePage(
        role=_page_role(role), read_at=now, status=overview.status, verdict=overview.verdict,
        trusted=page_trusted(overview), can=reach_words(overview.reach),
        reach=[_page_reach(each) for each in overview.reach], policies=[_page_policy(each) for each in role.policies],
        trust_document=role.trust_document, findings=page_findings(overview.findings),
        answers=page_answers(role_answers(overview, now)), passing=overview.passing,
        notes=unread_notes(errors, "it may be able to do more than the page says"),
    )


@dataclass
class UsagePage:
    """
    What the role used of what it may, in a sentence, and what to take away.
    """

    headline: str
    detail: str
    tone: str
    used: list[ServiceUse]
    unused: list[ServiceUse]
    findings: list[PageFinding]


def usage_page(role: Role, uses: list[ServiceUse], now: datetime) -> UsagePage:
    """
    A role's usage as the page draws it.
    """
    story = usage_story(role, uses, now)
    return UsagePage(story.headline, story.detail, story.tone, story.used, story.unused, page_findings(story.findings))


@dataclass
class PageCheck:
    """
    The simulator's answer about one action (see ActionCheck), with where it may do it instead in short.
    """

    action: str
    decision: str
    why: str
    by: list[str]
    allowed_on: list[str]


@dataclass
class CheckPage:
    """
    The answers about each action asked on one resource, the policy that would allow the ones a policy could, the
    command that adds it, and what the simulator doesn't see.
    """

    resource: str
    checks: list[PageCheck]
    policy: str
    command: str
    note: str


def _page_check(check: ActionCheck) -> PageCheck:
    return PageCheck(check.action, check.decision, check.why, check.by,
                     [resource_words(each) for each in check.allowed_on])


def check_page(role: Role, checks: list[ActionCheck]) -> CheckPage:
    """
    The simulator's answers as the page draws them. A role AWS looks after gets no policy to add.
    """
    resource = checks[0].resource
    fixable = [check.action for check in checks if check.is_fixable] if role.is_yours else []
    return CheckPage(
        resource=resource, checks=[_page_check(check) for check in checks],
        policy=json.dumps(allow_document(fixable, resource), indent=2) if fixable else "",
        command=allow_command(role.name, fixable, resource) if fixable else "",
        note=_NOT_SEEN if resource != ANYTHING else f"Asked about any resource: paste an ARN to ask about one. {_NOT_SEEN}",
    )


@dataclass
class _KeptRole:
    role: Role
    page: RolePage
    seconds_at: float


class RolePages:
    """
    The roles' pages, each kept for PAGE_KEPT seconds, and what they used, for USAGE_KEPT.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._roles: dict[str, _KeptRole] = {}
        self._usage: dict[str, tuple[float, UsagePage]] = {}
        self._lock = threading.Lock()

    def _read(self, ref: str, refresh: bool = False) -> _KeptRole:
        name = parse_role_ref(ref)
        with self._lock:
            kept = self._roles.get(name)
            if kept is None or refresh or time.monotonic() - kept.seconds_at >= PAGE_KEPT:
                role, errors = self.runner.core(SERVICE).role(name)
                kept = _KeptRole(role, role_page(role, errors, _utcnow()), time.monotonic())
                self._roles[name] = kept
            return kept

    def page(self, ref: str, *, refresh: bool = False) -> RolePage:
        """
        The page of a role, by its name or ARN. Raises ValueError for something that isn't one, and _Hint when there's no
        such role.
        """
        return self._read(ref, refresh).page

    def usage(self, ref: str, *, refresh: bool = False) -> UsagePage:
        """
        Which services the role used, IAM's report about it read once in USAGE_KEPT seconds.
        """
        role = self._read(ref).role
        read_at, page = self._usage.get(role.name, (0.0, None))
        if page is None or refresh or time.monotonic() - read_at >= USAGE_KEPT:
            page = usage_page(role, self.runner.core(SERVICE).service_uses(role.arn), _utcnow())
            self._usage[role.name] = (time.monotonic(), page)
        return page

    def check(self, ref: str, actions: str, resource: str) -> CheckPage:
        """
        Whether the role may do `actions` to `resource`. Raises ValueError for something that isn't an action or an ARN.
        """
        role = self._read(ref).role
        return check_page(role, self.runner.core(SERVICE).check(role, actions, resource))
