"""
What's wrong with a role, pure: each problem once, with the words its line in the list, its page's verdict and its fix
all say, so they can't disagree.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from ..._kit.fmt import _plural
from ..helpers import ANYTHING, resource_words
from ..models import Policy, Role
from .commands import delete_command, remove_policy_command, trust_command
from .reach import FULL, escalating_actions, is_admin, may_everywhere, role_reach
from .trust import ANYONE, DELETED, FEDERATED, Trusted, runs_code, who_can_use

Finding = tuple[str, str]
OPEN, ESCALATES, ADMIN, TOO_WIDE, SECRETS, PASSES_ROLES = "open", "escalates", "admin", "wide", "secrets", "passes"
GONE, UNUSED, OUTSIDE, EMPTY = "gone", "unused", "outside", "empty"
UNUSED_DAYS = 90
KEPT_DAYS = 400
_SHOWN = 3
_LAUNCHERS = ("lambda:CreateFunction", "ec2:RunInstances", "ecs:RunTask", "glue:CreateJob", "sagemaker:CreateTrainingJob",
              "sagemaker:CreateNotebookInstance", "cloudformation:CreateStack")
_HOLDS_DATA = {"s3", "dynamodb", "sqs", "sns", "secretsmanager", "kms", "rds", "lambda", "ec2", "glue", "athena",
               "states", "sagemaker", "bedrock", "es", "aoss", "ssm", "ecr", "ecs", "logs", "kinesis", "redshift"}


@dataclass(frozen=True)
class Issue:
    """
    One problem: its kind, its finding ('warn' or 'info', the message), the status it gives the role's line (a label,
    its tone and why, in a few words) and the verdict it gives the page (a sentence and what's behind it).
    """

    kind: str
    level: str
    message: str
    label: str
    tone: str
    why: str
    headline: str
    detail: str


def names_words(names: list[str], most: int = _SHOWN) -> str:
    """
    ['a', 'b', 'c', 'd'] -> 'a, b, c and 1 more'.
    """
    shown, more = names[:most], len(names) - most
    if more > 0:
        return f"{', '.join(shown)} and {more} more"
    return f"{', '.join(shown[:-1])} and {shown[-1]}" if len(shown) > 1 else "".join(shown)


def idle_days(role: Role, now: datetime) -> int | None:
    """
    How many days it's been since anything used the role, or since it was made when nothing has; None when it was used
    or made within UNUSED_DAYS.
    """
    since = role.last_used or role.created
    days = (now - since).days if since else 0
    return days if days >= UNUSED_DAYS else None


def idle_words(role: Role, now: datetime) -> str:
    """
    'not used in 214 days', or 'never used' for one IAM has no use of in the days it keeps.
    """
    days = idle_days(role, now)
    if days is None:
        return ""
    return f"not used in {_plural(days, 'day')}" if role.last_used else "never used"


def _open_issue(role: Role, trusted: list[Trusted]) -> Issue | None:
    opened = [each for each in trusted if each.tone == "bad"]
    if not opened:
        return None
    is_github = opened[0].kind == FEDERATED
    missing = ("a condition on token.actions.githubusercontent.com:sub that names your repository" if is_github else
               "the accounts or services that need it, in place of the *")
    who = "Any GitHub repository" if is_github else "Anyone with an AWS account"
    message = (f"{who} can use this role: its trust policy doesn't say whose. Whoever does gets everything it may do. "
               f"Give its trust policy {missing} ({trust_command(role)}).")
    return Issue(OPEN, "warn", message, "Open to anyone", "bad", f"{who.lower().replace('github', 'GitHub').replace('aws', 'AWS')} can use it",
                 f"{who} can use this role", "Its trust policy doesn't say whose. Close that first.")


def _admin_policies(role: Role) -> list[Policy]:
    return [policy for policy in role.policies if policy.name == "AdministratorAccess" or any(
        each.is_allow and ANYTHING in each.actions and ANYTHING in each.resources for each in policy.statements)]


def _boundary_words(role: Role) -> str:
    return f" Its permissions boundary, {resource_words(role.boundary)}, caps that." if role.boundary else ""


def _admin_issue(role: Role, trusted: list[Trusted]) -> Issue | None:
    if not is_admin(role):
        return None
    policies = _admin_policies(role)
    given = names_words([policy.name for policy in policies]) or "its policies"
    capped = _boundary_words(role)
    if not runs_code(trusted):
        message = (f"It's an administrator: {given} lets it do anything in the account.{capped} That's right for the few "
                   "people who run it, so check who can use it.")
        return Issue(ADMIN, "info", message, "Administrator", "idle", f"through {given}",
                     "Whoever uses this role can do anything in the account",
                     f"{given} gives it everything.{capped} Check that only the people who run the account can use it.")
    users = names_words([each.words for each in trusted if each.kind == "service"])
    fix = remove_policy_command(role, policies[0]) if policies else ""
    message = (f"Code in {users} can do anything in this account: {given} allows every action on everything, so one bug "
               f"or leaked key could delete all of it.{capped} See which services it really uses, give it a policy for "
               f"those, then take this one off ({fix}).")
    level, tone = ("info", "idle") if role.boundary else ("warn", "bad")
    return Issue(ADMIN, level, message, "Administrator", tone, f"{users} can do anything",
                 f"Code in {users} can do anything in this account",
                 f"{given} allows every action on everything.{capped} The next tab shows the few services it really uses.")


def _escalation_issue(role: Role) -> Issue | None:
    actions = [] if is_admin(role) else escalating_actions(role)
    if not actions:
        return None
    listed = names_words(actions)
    message = (f"It can make itself an administrator: with {listed} on any role or policy, it can give itself permissions "
               "nobody meant it to have. Limit those actions to the roles it looks after, by their ARN.")
    return Issue(ESCALATES, "warn", message, "Can become admin", "bad", f"may {actions[0]} on anything",
                 "It can make itself an administrator", f"It may use {listed} on any role or policy.")


def _wide_issue(role: Role) -> Issue | None:
    if is_admin(role):
        return None
    wide = [each for each in role_reach(role) if each.level == FULL and each.is_everywhere and not each.only
            and (each.prefix in _HOLDS_DATA or each.prefix == ANYTHING) and may_everywhere(role, f"{each.prefix}:Delete")]
    if not wide:
        return None
    titles, prefixes = names_words([each.title for each in wide]), [each.prefix for each in wide]
    given = names_words(list(dict.fromkeys(name for each in wide for name in each.policies)))
    message = (f"It can do everything in {titles}, to everything there: it has {names_words([f'{p}:*' for p in prefixes])} on *, "
               f"deleting included, from {given}. Name the actions it needs, and the ARNs it needs them on.")
    return Issue(TOO_WIDE, "warn", message, "Too wide", "warn", f"everything in {titles}",
                 f"It can change or delete everything in {titles}",
                 f"It comes from {given}, on every one there is. Name the things it works on, by their ARN.")


def _secrets_issue(role: Role) -> Issue | None:
    is_wide_already = is_admin(role) or may_everywhere(role, "secretsmanager:Delete")
    if is_wide_already or not may_everywhere(role, "secretsmanager:GetSecretValue"):
        return None
    message = ("It can read every secret in Secrets Manager: passwords and keys it has nothing to do with included. "
               "Allow secretsmanager:GetSecretValue on the ARNs of the secrets it needs only.")
    return Issue(SECRETS, "warn", message, "Too wide", "warn", "can read every secret",
                 "It can read every secret in the account", "Name the secrets it needs, by their ARN.")


def _pass_role_issue(role: Role) -> Issue | None:
    launchers = [action for action in _LAUNCHERS if may_everywhere(role, action)]
    if is_admin(role) or escalating_actions(role) or not launchers or not may_everywhere(role, "iam:PassRole"):
        return None
    message = (f"It can hand any role to code it starts: with iam:PassRole on * and {launchers[0]}, it can run code as "
               "an administrator's role. Allow iam:PassRole on the roles it uses only, by their ARN.")
    return Issue(PASSES_ROLES, "warn", message, "Too wide", "warn", "can pass on any role",
                 "It can run code as any role in the account", "iam:PassRole is allowed on *, so it picks the role.")


def _gone_issue(role: Role, trusted: list[Trusted]) -> Issue | None:
    gone = [each.name for each in trusted if each.kind == DELETED]
    if not gone:
        return None
    message = (f"It trusts a user or role that was deleted: IAM only has the ID left, {names_words(gone)}. One made "
               f"again with the same name doesn't get in. Name the new one, or take it out ({trust_command(role)}).")
    is_only = len(gone) == len(trusted)
    return Issue(GONE, "warn", message, "Trusts someone gone", "warn", "a deleted user or role",
                 "Nobody can use this role any more" if is_only else "It trusts a user or role that was deleted",
                 "What its trust policy names was deleted, and one made again under the same name doesn't get in.")


def _outside_issue(role: Role, trusted: list[Trusted]) -> Issue | None:
    loose = [each for each in trusted if each.is_loose]
    if not loose:
        return None
    who = names_words([each.words for each in loose])
    who = f"{who[0].upper()}{who[1:]}"
    message = (f"{who} can use it, with no external ID asked for: that's fine for an account of yours. If it's a company you "
               f"work with, ask for an external ID in the trust policy, so another of its customers can't get in through it ({trust_command(role)}).")
    return Issue(OUTSIDE, "info", message, "Shared", "idle", who[0].lower() + who[1:], f"{who} can use this role",
                 "Check that you know the account. Nothing else is wrong with it.")


def _unused_issue(role: Role, now: datetime) -> Issue | None:
    words = idle_words(role, now)
    if not words:
        return None
    since = (f"nothing has for {_plural(idle_days(role, now) or 0, 'day')}" if role.last_used else
             f"IAM has no use of it in the {KEPT_DAYS} days it keeps")
    headline = (f"Nothing has used this role for {_plural(idle_days(role, now) or 0, 'day')}" if role.last_used else
                "Nothing seems to use this role")
    removal = f" Once you're sure, take its policies off and delete it ({delete_command(role)})." if role.is_yours else ""
    message = (f"Nothing seems to use it: {since}. A role nobody watches is a way in nobody notices. Something that runs "
               f"once a year may still need it.{removal}")
    return Issue(UNUSED, "info", message, "Unused", "idle", words, headline,
                 "Check for something that runs once a year, then delete it.")


def _empty_issue(role: Role) -> Issue | None:
    if role.policies:
        return None
    message = ("It has no permissions: no policy is attached to it, so whatever uses it can do nothing, unless the "
               "other side (a bucket's or key's policy) lets it in by name.")
    return Issue(EMPTY, "info", message, "No permissions", "idle", "no policy on it", "It can't do anything yet",
                 "No policy is attached to it. A bucket's or a key's own policy may still let it in by name.")


def role_issues(role: Role, now: datetime) -> list[Issue]:
    """
    What's wrong with a role, warnings first, the worst first. None for one an AWS service looks after: it can't be
    changed here.
    """
    if role.is_service_linked:
        return []
    trusted = who_can_use(role)
    found = [_open_issue(role, trusted), _escalation_issue(role), _admin_issue(role, trusted), _wide_issue(role),
             _secrets_issue(role), _pass_role_issue(role), _gone_issue(role, trusted), _unused_issue(role, now),
             _outside_issue(role, trusted), _empty_issue(role)]
    return sorted((issue for issue in found if issue), key=lambda issue: issue.level != "warn")


def role_findings(role: Role, now: datetime) -> list[Finding]:
    """
    What to fix about a role, warnings first: ('warn' | 'info', message) pairs.
    """
    return [(issue.level, issue.message) for issue in role_issues(role, now)]


def is_open(trusted: list[Trusted]) -> bool:
    """
    Whether the trust policy lets in people it can't know: anyone at AWS, or any GitHub repository.
    """
    return any(each.tone == "bad" or each.kind == ANYONE for each in trusted)
