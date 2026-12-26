"""
Answers to what someone asks next once a role's page says something's wrong with it, pure: who can get in, how bad that
is (how open the role is against how much it can do), what closing it breaks and whether it can be deleted. A sentence
that answers the question, then the facts it rests on. A role with nothing wrong has none.
"""

from __future__ import annotations

from datetime import datetime

from ..._kit.answers import SERIOUS, QuickAnswer
from ..._kit.fmt import human_age
from ..models import Role
from .commands import delete_command, remove_policy_command
from .issues import GONE, KEPT_DAYS, OPEN, OUTSIDE, UNUSED, idle_days
from .landscape import NOBODY, SERVICES, UNLIMITED, WORLD, exposure_of, power_of
from .overview import RoleOverview
from .reach import reach_words
from .trust import FEDERATED, Trusted

ENTRY = "Who can get in?"
CLOSING = "What breaks if I close it?"
DELETING = "Can I delete it?"
_SHOWN = 4
_POLICIES_SHOWN = 3


def _capital(words: str) -> str:
    return f"{words[:1].upper()}{words[1:]}"


def _kinds(overview: RoleOverview) -> set[str]:
    return {issue.kind for issue in overview.issues}


def _is_worrying(overview: RoleOverview) -> bool:
    return any(issue.level == "warn" for issue in overview.issues)


def _entry_points(trusted: list[Trusted]) -> list[str]:
    points = []
    for each in trusted[:_SHOWN]:
        means = each.means or "Its trust policy names it."
        narrowed = f" It has to be {', '.join(each.only)}." if each.only else ""
        points.append(f"{'' if len(trusted) == 1 else f'{_capital(each.words)}: '}{means}{narrowed}")
    return points


def _can_words(overview: RoleOverview) -> str:
    can = reach_words(overview.reach)
    if can == "anything":
        return "do anything in the account"
    return f"do {can}" if can.startswith(("anything", "nothing")) else can


def entry_answer(overview: RoleOverview) -> QuickAnswer | None:
    """
    Who its trust policy lets in, each with what that means and what narrows it.
    """
    trusted = overview.trusted
    if not trusted or not (_is_worrying(overview) or OUTSIDE in _kinds(overview)):
        return None
    is_open = exposure_of(trusted) == WORLD
    if is_open:
        headline = f"{_capital(trusted[0].words)}."
    elif GONE in _kinds(overview) and exposure_of(trusted) == NOBODY:
        headline = "Nobody any more: who it names was deleted."
    else:
        headline = f"{_capital(overview.users_words)}, and nobody else."
    return QuickAnswer(ENTRY, headline, _entry_points(trusted), "bad" if is_open else "")


def _last_use(role: Role, now: datetime) -> str:
    if role.last_used is None:
        return f"IAM has no use of it in the {KEPT_DAYS} days it keeps."
    return f"It was last used {human_age(role.last_used, now)}."


def _open_seriousness(overview: RoleOverview, now: datetime) -> QuickAnswer:
    points = [f"Whoever gets in can {_can_words(overview)}.", _last_use(overview.role, now)]
    if power_of(overview.role, overview.reach) == UNLIMITED:
        return QuickAnswer(SERIOUS, "Yes, close it now: anyone can get in, and nothing limits them once they're in.",
                           points, "bad")
    return QuickAnswer(SERIOUS, "Yes: a stranger can use it, and it works in your account.", points, "bad")


def serious_answer(overview: RoleOverview, now: datetime) -> QuickAnswer | None:
    """
    How bad it is: the two together, who can get in and how much they can do. None without a warning.
    """
    if not _is_worrying(overview):
        return None
    role, exposure = overview.role, exposure_of(overview.trusted)
    if exposure == WORLD:
        return _open_seriousness(overview, now)
    if exposure == NOBODY:
        return QuickAnswer(SERIOUS, "No: nobody can use it as it is.",
                           ["Whatever used it before gets AccessDenied, so check that nothing still needs it.",
                            _last_use(role, now)], "warn")
    can, users = _can_words(overview), overview.users_words
    is_unlimited = power_of(role, overview.reach) == UNLIMITED
    how = "One bug or leaked key there" if exposure == SERVICES else "One stolen sign-in there"
    points = [f"{how} is enough to {can}.", _last_use(role, now)]
    if role.boundary:
        points.append("Its permissions boundary still caps what that comes to.")
    if is_unlimited and not role.boundary:
        return QuickAnswer(SERIOUS, f"Yes, though only through {users}: from there it reaches the whole account.",
                           points, "bad")
    return QuickAnswer(SERIOUS, f"Not by itself: only {users} can use it.", points, "warn")


def _caller_lookup(trusted: list[Trusted]) -> str:
    event = "AssumeRoleWithWebIdentity" if trusted[0].kind == FEDERATED else "AssumeRole"
    return ("CloudTrail names who used it in the last 90 days, to look for this role in: aws cloudtrail lookup-events "
            f"--lookup-attributes 'AttributeKey=EventName,AttributeValue={event}'")


def closing_answer(overview: RoleOverview, now: datetime) -> QuickAnswer | None:
    """
    What stops working when a role open to anyone is closed: whoever really uses it, unless they're named.
    """
    if OPEN not in _kinds(overview):
        return None
    role = overview.role
    if idle_days(role, now) is not None:
        return QuickAnswer(CLOSING, "Probably nothing: nobody seems to use it.",
                           [_last_use(role, now), _caller_lookup(overview.trusted)], "ok")
    if role.last_used is None:
        return QuickAnswer(CLOSING, "Nothing that IAM knows of: it's new, and nothing has used it yet.",
                           [_caller_lookup(overview.trusted)], "ok")
    return QuickAnswer(CLOSING, "Only what you forget to name: something does use it.",
                       [_last_use(role, now), "Find out who that is, name them in the trust policy, and nobody else "
                                              "gets in.", _caller_lookup(overview.trusted)], "warn")


def deleting_answer(overview: RoleOverview, now: datetime) -> QuickAnswer | None:
    """
    Whether a role nothing seems to use can go, and in which order.
    """
    role, idle = overview.role, idle_days(overview.role, now)
    if UNUSED not in _kinds(overview) or not role.is_yours:
        return None
    points = ["Something that runs once a year would only show it's missing then. To try it out first, take its "
              "policies off and wait: that can be undone, deleting can't."]
    points += [f"Take {policy.name} off: {remove_policy_command(role, policy)}"
               for policy in role.policies[:_POLICIES_SHOWN]]
    points.append(f"Then delete it, which IAM refuses while it has policies: {delete_command(role)}")
    return QuickAnswer(DELETING, f"Probably: nothing has used it in {idle or KEPT_DAYS} days.", points, "ok")


def role_answers(overview: RoleOverview, now: datetime) -> list[QuickAnswer | None]:
    """
    Everything Nim can say about a role, None where its facts don't answer the question.
    """
    if overview.role.is_service_linked:
        return []
    return [entry_answer(overview), serious_answer(overview, now), closing_answer(overview, now),
            deleting_answer(overview, now)]
