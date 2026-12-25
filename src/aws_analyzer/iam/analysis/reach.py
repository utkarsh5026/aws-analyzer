"""
What a role can do, pure: its policies' statements added up into a line per AWS service, with how much it may do there
(read, use, change, everything) and to what, and the questions the findings ask of them.

How much is worked out from the actions' names (Get, List and Describe read), as IAM writes no list of what each does.
A Deny is taken into account when it covers an action everywhere and without conditions; IAM's own simulator (`check`)
is what answers for one action on one thing.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..helpers import ANYTHING, matches, resource_words, service_title
from ..models import Policy, Role, Statement
from .trust import condition_words

READ, USE, CHANGE, FULL = "read", "use", "change", "everything"
_LEVELS = (READ, USE, CHANGE, FULL)
_READING = ("get", "list", "describe", "head", "batchget", "query", "scan", "search", "select", "view", "lookup",
            "retrieve", "filter", "partiqlselect", "conditioncheck", "startquery", "stopquery", "simulate", "test",
            "decrypt", "batchcheck")
_USING = ("invoke", "converse", "start", "run", "execute", "apply", "send", "publish", "putevents", "putlogevents",
          "createloggroup", "createlogstream", "putmetricdata", "puttrace")
_HOUSEKEEPING = ("logs", "cloudwatch", "xray", "tag")
_ADMIN_NAME = "AdministratorAccess"

CAN_ESCALATE = (
    "iam:AttachRolePolicy", "iam:PutRolePolicy", "iam:CreatePolicyVersion", "iam:SetDefaultPolicyVersion",
    "iam:UpdateAssumeRolePolicy", "iam:AttachUserPolicy", "iam:PutUserPolicy", "iam:CreateAccessKey",
    "iam:DeleteRolePermissionsBoundary",
)


@dataclass
class ServiceReach:
    """
    What the role may do in one service (`prefix`, '*' for every one): `level` is READ, USE, CHANGE or FULL, `actions` and
    `resources` as its policies write them, `where` the resources in short, `only` the conditions, `policies` which
    policies give it. `all_but` lists what a NotAction leaves out.
    """

    prefix: str
    title: str
    level: str
    actions: list[str] = field(default_factory=list)
    resources: list[str] = field(default_factory=list)
    only: list[str] = field(default_factory=list)
    policies: list[str] = field(default_factory=list)
    all_but: list[str] = field(default_factory=list)

    @property
    def is_everywhere(self) -> bool:
        return ANYTHING in self.resources

    @property
    def where(self) -> list[str]:
        return ["everything"] if self.is_everywhere else [resource_words(each) for each in self.resources]


def action_level(action: str) -> str:
    """
    's3:GetObject' -> 'read', 'bedrock:InvokeModel' -> 'use', 's3:PutObject' -> 'change', 's3:*' -> 'everything'.
    """
    name = (action.partition(":")[2] or action).lower()
    if name == ANYTHING:
        return FULL
    if name.startswith(_READING):
        return READ
    return USE if name.startswith(_USING) else CHANGE


def _add_new(into: list[str], values: list[str]) -> None:
    into.extend(value for value in values if value not in into)


def _prefix(action: str) -> str:
    return ANYTHING if action == ANYTHING else action.partition(":")[0].lower()


def _add_statement(found: dict[str, ServiceReach], statement: Statement, policy: Policy) -> None:
    actions = [ANYTHING] if statement.is_all_but_actions else statement.actions
    resources = [ANYTHING] if statement.is_all_but_resources else statement.resources
    for action in actions:
        prefix = _prefix(action)
        reach = found.setdefault(prefix, ServiceReach(prefix, service_title(prefix), READ))
        reach.level = max(reach.level, action_level(action), key=_LEVELS.index)
        _add_new(reach.actions, [action])
        _add_new(reach.resources, resources)
        _add_new(reach.only, [condition_words(each) for each in statement.conditions])
        _add_new(reach.policies, [policy.name])
        if statement.is_all_but_actions:
            _add_new(reach.all_but, statement.actions)


def role_reach(role: Role) -> list[ServiceReach]:
    """
    A line per service the role's policies let it use, the widest first.
    """
    found: dict[str, ServiceReach] = {}
    for policy in role.policies:
        for statement in policy.statements:
            if statement.is_allow:
                _add_statement(found, statement, policy)
    return sorted(found.values(), key=lambda each: (each.prefix != ANYTHING, -_LEVELS.index(each.level),
                                                    not each.is_everywhere, each.title.lower()))


def _covers_action(statement: Statement, action: str) -> bool:
    is_named = any(matches(pattern, action, any_case=True) for pattern in statement.actions)
    return is_named != statement.is_all_but_actions


def _statements(role: Role) -> list[Statement]:
    return [statement for policy in role.policies for statement in policy.statements]


def is_denied_everywhere(role: Role, action: str) -> bool:
    """
    Whether a Deny without conditions covers the action on everything.
    """
    return any(not each.is_allow and not each.conditions and ANYTHING in each.resources
               and not each.is_all_but_resources and _covers_action(each, action) for each in _statements(role))


def allowed_resources(role: Role, action: str) -> list[str]:
    """
    The resources the role's policies allow an action on, conditions aside.
    """
    if is_denied_everywhere(role, action):
        return []
    found: list[str] = []
    for statement in _statements(role):
        if statement.is_allow and _covers_action(statement, action):
            _add_new(found, [ANYTHING] if statement.is_all_but_resources else statement.resources)
    return found


def may_everywhere(role: Role, action: str) -> bool:
    """
    Whether the role may do an action to anything, with no condition on it.
    """
    if is_denied_everywhere(role, action):
        return False
    return any(each.is_allow and not each.conditions and not each.is_all_but_resources and ANYTHING in each.resources
               and _covers_action(each, action) for each in _statements(role))


def is_admin(role: Role) -> bool:
    """
    Whether it can do anything at all: Allow * on *, or AWS's AdministratorAccess (known by name before it's read).
    """
    if any(policy.name == _ADMIN_NAME and policy.document is None for policy in role.policies):
        return True
    return any(each.is_allow and not each.is_all_but_actions and not each.conditions and ANYTHING in each.resources
               and not each.is_all_but_resources and {ANYTHING, "*:*"} & set(each.actions)
               for each in _statements(role))


def _is_wide(resource: str) -> bool:
    return resource == ANYTHING or resource_words(resource) in ("role/*", "user/*", "policy/*")


def escalating_actions(role: Role) -> list[str]:
    """
    The actions with which it can give itself, or something it controls, more permissions than it has.
    """
    found = []
    for action in CAN_ESCALATE:
        if any(_is_wide(resource) for resource in allowed_resources(role, action)):
            found.append(action)
    return found


def reach_words(reach: list[ServiceReach], most: int = 3) -> str:
    """
    What it can do in a few words: 'everything in S3, change DynamoDB, read Glue and 2 more services'.
    """
    if not reach:
        return "nothing"
    if reach[0].prefix == ANYTHING:
        every = "read everything" if reach[0].level == READ else "anything"
        return f"{every} but {_and(reach[0].all_but, 2)}" if reach[0].all_but else every
    verbs = {READ: "read", USE: "use", CHANGE: "change", FULL: "do everything in"}
    told = sorted(reach, key=lambda each: each.prefix in _HOUSEKEEPING)
    said = [f"{verbs[each.level]} {each.title}" for each in told[:most]]
    more = len(reach) - most
    if more > 0:
        return f"{', '.join(said)} and {more} more service{'' if more == 1 else 's'}"
    return _and(said, most)


def _and(names: list[str], most: int) -> str:
    shown, more = names[:most], len(names) - most
    if more > 0:
        return f"{', '.join(shown)} and {more} more"
    return " and ".join(filter(None, [", ".join(shown[:-1]), shown[-1]])) if shown else ""
