"""
What the role list (iam_list.py) and a role's page (iam_pages.py) share: who can use a role as both draw it.
"""

from __future__ import annotations

from dataclasses import dataclass

from .._kit.errors import _why
from ..iam.analysis import RoleOverview, Trusted
from ..iam.analyzer import PERMISSIONS
from ..iam.models import Role

YOURS, RESERVED, LINKED = "yours", "sign-on", "aws"
_PART_WORDS = {"policies": "what AWS's managed policies allow", "attached": "which managed policies it has",
               "inline": "the policies written on it", "roles": "the roles"}


@dataclass
class PageTrusted:
    """
    One thing that can use the role: its kind, its name as written, that in words, what narrows it and what it means.
    """

    kind: str
    name: str
    words: str
    only: list[str]
    tone: str
    means: str


def page_trusted(overview: RoleOverview) -> list[PageTrusted]:
    """
    Who can use a role, the ones to worry about first.
    """
    return [_page_trusted(each) for each in overview.trusted]


def _page_trusted(each: Trusted) -> PageTrusted:
    return PageTrusted(each.kind, each.name, each.words, each.only, each.tone, each.means)


def owner_of(role: Role) -> str:
    """
    Who looks after a role: YOURS, RESERVED (single sign-on made it) or LINKED (an AWS service did).
    """
    if role.is_service_linked:
        return LINKED
    return RESERVED if role.is_reserved else YOURS


def unread_notes(errors: dict[str, str], consequence: str) -> list[str]:
    """
    A sentence per part that couldn't be read, with the permission it needs and what that leaves out.
    """
    return [f"Couldn't read {_PART_WORDS.get(section, section)} ({_why(code, PERMISSIONS[section])}), so {consequence}."
            for section, code in errors.items()]
