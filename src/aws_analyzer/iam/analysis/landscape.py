"""
Where a role sits on the account's map, pure: who can get in (`exposure_of`) against how much they can do once they're in
(`power_of`). One problem alone is often fine (an administrator only your own people can become); it's the two together,
an open door on a powerful role, that needs closing first.
"""

from __future__ import annotations

from ..models import Role
from .reach import CHANGE, FULL, ServiceReach, escalating_actions, is_admin
from .trust import ACCOUNT, ANYONE, FEDERATED, OTHER_ACCOUNT, PERSON, SERVICE, Trusted

NOBODY, SERVICES, PEOPLE, OUTSIDE, WORLD = "nobody", "services", "people", "outside", "anyone"
LOOK, EDIT, WHOLE_SERVICE, UNLIMITED = "look", "change", "service", "anything"
_EXPOSURE_OF_KIND = {SERVICE: SERVICES, ACCOUNT: PEOPLE, PERSON: PEOPLE, FEDERATED: PEOPLE, OTHER_ACCOUNT: OUTSIDE,
                     ANYONE: WORLD}
_EXPOSURES = (NOBODY, SERVICES, PEOPLE, OUTSIDE, WORLD)


def _exposure(trusted: Trusted) -> str:
    if trusted.tone == "bad":
        return WORLD
    return _EXPOSURE_OF_KIND.get(trusted.kind, NOBODY)


def exposure_of(trusted: list[Trusted]) -> str:
    """
    The widest group that can use a role: NOBODY, SERVICES (AWS's, running your code), PEOPLE (users, roles and sign-ins
    of this account), OUTSIDE (another account) or WORLD (anyone).
    """
    return max((_exposure(each) for each in trusted), key=_EXPOSURES.index, default=NOBODY)


def power_of(role: Role, reach: list[ServiceReach]) -> str:
    """
    How much a role can do at most: UNLIMITED (an administrator, or one that can make itself one), WHOLE_SERVICE
    (everything in a service, to everything there), EDIT (change something) or LOOK (read, run, or nothing).
    """
    if is_admin(role) or escalating_actions(role):
        return UNLIMITED
    if any(each.level == FULL and each.is_everywhere and not each.only for each in reach):
        return WHOLE_SERVICE
    return EDIT if any(each.level in (CHANGE, FULL) for each in reach) else LOOK
