"""
Who can use a role, pure: its trust policy read into the services, accounts, roles and sign-ins it lets in, each in
plain words, with what narrows it and whether it lets in more than it should.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..helpers import ANYTHING, account_of, principal_title
from ..models import Condition, Role, Statement

SERVICE, ACCOUNT, OTHER_ACCOUNT, PERSON, FEDERATED = "service", "account", "other account", "identity", "sign-in"
ANYONE, DELETED = "anyone", "deleted"
_BARE_ACCOUNT = re.compile(r"^\d{12}$")
_ROOT = re.compile(r"^arn:aws[\w-]*:iam::(\d{12}):root$")
_UNIQUE_ID = re.compile(r"^A(?:ROA|IDA)[A-Z0-9]{12,}$")
_IDENTITY = re.compile(r"^arn:aws[\w-]*:(?:iam|sts)::(\d{12}):([\w-]+)/(.+)$")
_GITHUB = "token.actions.githubusercontent.com"
_ANY_REPOSITORY = re.compile(r"^(?:\*|repo:\*.*)$")
_NARROWS_NOTHING = ("Not", "Null", "IfExists", "ForAllValues")
_ANY_ACCOUNT = "::*:"
_NARROWING_KEYS = {
    "aws:principalorgid", "aws:principalorgpaths", "aws:principalarn", "aws:principalaccount", "aws:sourceaccount",
    "aws:sourcearn", "aws:sourceorgid", "sts:externalid", "aws:userid",
}
_KEY_WORDS = {
    "aws:principalorgid": "in the organization", "aws:principalarn": "only as", "aws:principalaccount": "in account",
    "aws:sourceaccount": "for account", "aws:sourcearn": "for", "sts:externalid": "with the external ID",
    "aws:multifactorauthpresent": "signed in with MFA:",
}
_TOKEN_WORDS = {":sub": "signed in as", ":aud": "with a token made for"}


@dataclass
class Trusted:
    """
    One thing the trust policy lets use the role: its kind (SERVICE, ACCOUNT, ...), its name as written, that in words,
    what narrows it (`only`, a few words each) and its tone: 'bad' when it lets in people it shouldn't. `is_loose` is
    another account let in with no external ID or organization asked for.
    """

    kind: str
    name: str
    words: str
    only: list[str] = field(default_factory=list)
    tone: str = ""
    means: str = ""
    is_loose: bool = False


def _narrows(condition: Condition) -> bool:
    """
    Whether a condition really keeps others out: one that's negated, or met when its key is missing, doesn't.
    """
    if any(word in condition.operator for word in _NARROWS_NOTHING):
        return False
    is_any = any(value == ANYTHING or _ANY_ACCOUNT in value for value in condition.values)
    return condition.key.lower() in _NARROWING_KEYS and not is_any


def condition_words(condition: Condition) -> str:
    """
    A condition in a few words: 'with the external ID acme-42', else its key, comparison and values as written.
    """
    values = " or ".join(condition.values)
    known = _KEY_WORDS.get(condition.key.lower())
    if known and "Not" not in condition.operator:
        return f"{known} {values}"
    for ending, words in _TOKEN_WORDS.items():
        if condition.key.lower().endswith(ending) and "Not" not in condition.operator:
            return f"{words} {values}"
    return f"{condition.key} {condition.operator} {values}"


def _github_values(conditions: list[Condition]) -> list[str]:
    return [value for each in conditions if each.key.lower() == f"{_GITHUB}:sub" and "Not" not in each.operator
            for value in each.values]


def _federated(name: str, conditions: list[Condition]) -> Trusted:
    provider = name.rsplit("oidc-provider/", 1)[-1]
    if provider == _GITHUB:
        repositories = _github_values(conditions)
        is_open = not repositories or any(_ANY_REPOSITORY.match(each) for each in repositories)
        means = ("Any repository on GitHub can use it, anyone's: nothing says which one." if is_open else
                 "Workflows in the repositories named use it to deploy or read, with no keys stored in GitHub.")
        return Trusted(FEDERATED, name, "any GitHub repository" if is_open else "GitHub Actions",
                       tone="bad" if is_open else "", means=means)
    if ":saml-provider/" in name:
        return Trusted(FEDERATED, name, f"people signed in through {name.rsplit('/', 1)[-1]}",
                       means="People your company's sign-in lets in.")
    if ".eks." in provider or provider.startswith("oidc.eks"):
        return Trusted(FEDERATED, name, "EKS pods", means="Pods of a Kubernetes cluster, by their service account.")
    return Trusted(FEDERATED, name, provider, means="People or programs signed in there.")


def _other_account(account: str, name: str, is_narrowed: bool, identity: str = "") -> Trusted:
    who = f"{identity} in account {account}" if identity else f"account {account}"
    means = "It's another AWS account, so who gets in is decided there."
    if not is_narrowed:
        means += " Nothing here asks for an external ID or an organization."
    return Trusted(OTHER_ACCOUNT, name, who, means=means, is_loose=not is_narrowed)


def _aws_principal(name: str, home: str, is_narrowed: bool) -> Trusted:
    if name == ANYTHING:
        if is_narrowed:
            return Trusted(ANYONE, name, "anyone the conditions let in", means="Only its conditions keep others out.")
        return Trusted(ANYONE, name, "anyone with an AWS account", tone="bad",
                       means="Any AWS account in the world can use it.")
    if _UNIQUE_ID.match(name):
        return Trusted(DELETED, name, "a deleted user or role", tone="warn",
                       means="IAM shows only an ID because what it named is gone.")
    root = _ROOT.match(name)
    account = root[1] if root else name if _BARE_ACCOUNT.match(name) else ""
    if account:
        if account != home:
            return _other_account(account, name, is_narrowed)
        return Trusted(ACCOUNT, name, "this account", means=(
            "Any user or role here whose own policies allow sts:AssumeRole on it."))
    identity = _IDENTITY.match(name)
    if identity is None:
        return Trusted(PERSON, name, name)
    kind = "role" if identity[2] == "assumed-role" else identity[2]
    who = f"the {kind} {identity[3].rsplit('/', 1)[-1]}"
    return Trusted(PERSON, name, who) if identity[1] == home else _other_account(identity[1], name, is_narrowed, who)


def _trusted(kind: str, name: str, statement: Statement, home: str) -> Trusted:
    if kind == "Service":
        title = principal_title(name)
        found = Trusted(SERVICE, name, title, means=f"{title} uses it to act for you: your code or job runs as it.")
    elif kind == "Federated":
        found = _federated(name, statement.conditions)
    else:
        found = _aws_principal(name, home, any(_narrows(each) for each in statement.conditions))
    found.only = [condition_words(each) for each in statement.conditions]
    return found


def who_can_use(role: Role) -> list[Trusted]:
    """
    Everything the trust policy lets use the role, once each, the ones to worry about first.
    """
    home = account_of(role.arn)
    found: dict[tuple[str, tuple[str, ...]], Trusted] = {}
    for statement in role.trust:
        if statement.is_allow:
            for kind, name in statement.principals:
                trusted = _trusted(kind, name, statement, home)
                found.setdefault((name, tuple(trusted.only)), trusted)
    return sorted(found.values(), key=lambda each: ("bad", "warn", "").index(each.tone))


def runs_code(trusted: list[Trusted]) -> bool:
    """
    Whether an AWS service uses the role: then it's code or a job that gets its permissions, not a person.
    """
    return any(each.kind == SERVICE for each in trusted)
