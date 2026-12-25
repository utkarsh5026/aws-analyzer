"""
The account's IAM roles for the web page (GET /api/iam/roles), read in two steps as the ECS list is (ecs_list.py), so
the list shows at once and fills in:

    list      every role with who can use it, its own policies and when it was last used (roles()), a request or two
    policies  the text of the AWS managed policies on them (add_policies()), each read once, which says how much they give

Each step answers the whole list as far as it's read, each line worked out by the same pure analysis the role's page
draws (role_overview), so a line and its page say the same. What's read is kept for LIST_KEPT seconds. IAM has no
regions: it's the whole account's.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .._kit.blockjson import _prose_parts
from .._kit.fmt import _utcnow
from ..iam.analysis import idle_words, is_admin, reach_words, role_overview
from ..iam.analysis.landscape import exposure_of, power_of
from ..iam.analysis.trust import ANYONE, OTHER_ACCOUNT
from ..iam.helpers import account_of
from ..iam.models import AccountRoles, Role
from .iam_parts import PageTrusted, owner_of, page_trusted, unread_notes
from .page_parts import PageFinding, page_findings

STEPS = ("list", "policies")
LIST_KEPT = 120.0


@dataclass
class ListedReach:
    """
    How much a role may do in one service, for its mark in the list.
    """

    prefix: str
    title: str
    level: str
    is_everywhere: bool


@dataclass
class ListedRole:
    """
    One role's line in the list. `status` / `tone` / `why` are its pill and the few words under it, `can` what it may
    do in a few words and `reach` by service, `exposure` and `power` its place on the map (landscape.py), `owner` who looks after it ('yours', 'sign-on' or 'aws'), and `rank` its place in a "problems
    first" order (higher first).
    """

    name: str
    arn: str
    path: str
    owner: str
    trusted: list[PageTrusted]
    can: str
    reach: list[ListedReach]
    exposure: str
    power: str
    policies: list[str]
    status: str
    tone: str
    why: str
    findings: list[PageFinding]
    last_used: datetime | None
    created: datetime | None
    is_admin: bool
    is_unused: bool
    is_shared: bool
    is_partly_read: bool
    rank: list[int]


@dataclass
class ListNote:
    """
    A note above the list (a part that couldn't be read), its level and its words as parts.
    """

    level: str
    message: str
    parts: list[dict[str, Any]]


@dataclass
class RoleListing:
    """
    The account's roles as far as `steps` have read them, the notes above them, and when they were read.
    """

    account: str
    steps: list[str]
    roles: list[ListedRole]
    notes: list[ListNote]
    read_at: datetime


def listed_role(role: Role, now: datetime) -> ListedRole:
    """
    What the list says about one role.
    """
    overview = role_overview(role, now)
    status = overview.status
    return ListedRole(
        name=role.name, arn=role.arn, path=role.path, owner=owner_of(role), trusted=page_trusted(overview),
        can=reach_words(overview.reach),
        reach=[ListedReach(each.prefix, each.title, each.level, each.is_everywhere) for each in overview.reach],
        exposure=exposure_of(overview.trusted), power=power_of(role, overview.reach),
        policies=[policy.name for policy in role.policies], status=status.label,
        tone=status.tone, why=status.why, findings=page_findings(overview.findings), last_used=role.last_used,
        created=role.created, is_admin=is_admin(role) and not role.is_service_linked,
        is_unused=bool(idle_words(role, now)) and not role.is_service_linked,
        is_shared=any(each.kind in (OTHER_ACCOUNT, ANYONE) for each in overview.trusted),
        is_partly_read=bool(role.unread), rank=list(overview.rank),
    )


@dataclass
class _Kept:
    """
    The roles as far as they're read, the steps done, and when.
    """

    found: AccountRoles
    steps: list[str]
    seconds_at: float
    read_at: datetime


class RoleLister:
    """
    The role list's two steps, kept for LIST_KEPT seconds; one read at a time, so two tabs asking at once read once.
    """

    def __init__(self) -> None:
        self._kept: _Kept | None = None
        self._lock = threading.Lock()

    def read(self, core: Any, *, step: str = "list", refresh: bool = False) -> RoleListing:
        """
        The account's roles read up to `step` ('list' or 'policies'), the list made first when it wasn't; refresh=True
        reads them again. Raises ValueError for a step there isn't.
        """
        if step not in STEPS:
            raise ValueError(f"step= is one of {', '.join(STEPS)}; got {step!r}")
        with self._lock:
            kept = self._kept
            if kept is None or refresh or time.monotonic() - kept.seconds_at >= LIST_KEPT:
                kept = self._kept = _Kept(core.roles(), ["list"], time.monotonic(), _utcnow())
            if step == "policies" and step not in kept.steps:
                core.add_policies(kept.found)
                kept.steps.append(step)
            return self._answer(kept)

    @staticmethod
    def _answer(kept: _Kept) -> RoleListing:
        roles, words = kept.found.roles, unread_notes(kept.found.errors, "some roles may be able to do more than it says")
        return RoleListing(
            account=account_of(roles[0].arn) if roles else "", steps=list(kept.steps),
            roles=[listed_role(role, kept.read_at) for role in roles],
            notes=[ListNote("warn", message, _prose_parts(message)) for message in words], read_at=kept.read_at,
        )
