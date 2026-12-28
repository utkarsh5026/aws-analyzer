"""
aws_analyzer.iam: reading policies, who can use a role, what it can do, what's wrong with it, what it never uses, and
IAMAnalyzer over fake_iam's account.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

import fake_iam
import pytest
from fake_iam import ACCOUNT, allow, document, trusts

from aws_analyzer._kit.errors import _Hint
from aws_analyzer.iam import (
    IAMAnalyzer, Role, action_level, allow_command, allowed_resources, escalating_actions, idle_policies, is_admin,
    parse_actions, parse_resource, parse_role_ref, reach_words, role_findings, role_overview, role_reach, role_status,
    usage_story, who_can_use,
)
from aws_analyzer.iam import analyzer as analyzer_module
from aws_analyzer.iam.analysis import may_everywhere, parse_role
from aws_analyzer.iam.analysis.checks import check_of
from aws_analyzer.iam.analysis.landscape import (
    EDIT, LOOK, NOBODY, OUTSIDE, PEOPLE, SERVICES, UNLIMITED, WHOLE_SERVICE, WORLD, exposure_of, power_of,
)
from aws_analyzer.iam.analysis.parsing import attached_policy, inline_policy
from aws_analyzer.iam.helpers import matches, parse_document, resource_words

NOW = datetime(2026, 7, 28, 12, tzinfo=timezone.utc)
ROOT = f"arn:aws:iam::{ACCOUNT}:root"
OTHER = "arn:aws:iam::210987654321:root"


def role_with(*statements: dict[str, Any], trust: dict[str, Any] | None = None, used: float | None = 1,
              age: float = 400, path: str = "/", **more: Any) -> Role:
    """
    A role whose one policy, Main, holds these statements.
    """
    raw = {"RoleName": "etl", "Path": path, "Arn": f"arn:aws:iam::{ACCOUNT}:role{path}etl",
           "CreateDate": NOW - timedelta(days=age), "AssumeRolePolicyDocument": trust or trusts("lambda"), **more}
    if used is not None:
        raw["RoleLastUsed"] = {"LastUsedDate": NOW - timedelta(days=used), "Region": "us-east-1"}
    policies = [inline_policy({"PolicyName": "Main", "PolicyDocument": document(*statements)})] if statements else []
    return parse_role(raw, policies)


def messages(role: Role) -> str:
    return "\n".join(f"{level}: {message}" for level, message in role_findings(role, NOW))


@pytest.fixture
def world() -> fake_iam.World:
    return fake_iam.acme(NOW)


@pytest.fixture
def core(world, monkeypatch) -> IAMAnalyzer:
    monkeypatch.setattr(analyzer_module, "_FIRST_LOOK_SECONDS", 0.001)
    return IAMAnalyzer(clients=fake_iam.clients(world))


@pytest.mark.parametrize("text, name", [
    ("orders-etl", "orders-etl"), (" 'orders-etl' ", "orders-etl"),
    (f"arn:aws:iam::{ACCOUNT}:role/service-role/etl", "etl"), ("service-role/etl", "etl"),
    (f"arn:aws:sts::{ACCOUNT}:assumed-role/etl/session", "etl"), ("arn:aws-cn:iam::1:role/etl", "etl"),
])
def test_role_refs(text, name):
    assert parse_role_ref(text) == name


@pytest.mark.parametrize("text", ["", "arn:aws:s3:::acme-raw", f"arn:aws:iam::{ACCOUNT}:user/ana"])
def test_what_is_not_a_role(text):
    with pytest.raises(ValueError, match="isn't a role"):
        parse_role_ref(text)


def test_documents_in_every_form():
    written = document(allow("s3:GetObject"))
    assert parse_document(written) == parse_document(json.dumps(written)) == written
    assert parse_document(quote(json.dumps(written))) == written
    assert parse_document(None) == {}


def test_patterns():
    assert matches("s3:Get*", "s3:GetObject") and matches("s3:get?bject", "S3:GetObject", any_case=True)
    assert not matches("arn:aws:s3:::Raw/*", "arn:aws:s3:::raw/x")
    assert not matches("s3:Get", "s3:GetObject")


def test_what_to_check_is_read_forgivingly():
    assert parse_actions("s3:GetObject, s3:PutObject\ns3:GetObject") == ["s3:GetObject", "s3:PutObject"]
    assert parse_resource("s3://acme/raw/x") == "arn:aws:s3:::acme/raw/x" and parse_resource("") == "*"
    for wrong in ("", "s3:*", "GetObject", " ".join(f"s3:Get{letter}" for letter in "abcdefghijk")):
        with pytest.raises(ValueError):
            parse_actions(wrong)
    with pytest.raises(ValueError, match="isn't an ARN"):
        parse_resource("acme-raw")


def test_resources_in_short():
    assert resource_words("arn:aws:s3:::acme-raw/*") == "acme-raw/*" and resource_words("*") == "everything"


@pytest.mark.parametrize("trust, words, tone", [
    (trusts("lambda"), "Lambda", ""),
    (trusts("*"), "anyone with an AWS account", "bad"),
    (trusts({"AWS": "*"}), "anyone with an AWS account", "bad"),
    (trusts("*", Condition={"StringEquals": {"aws:PrincipalOrgID": "o-acme"}}), "anyone the conditions let in", ""),
    (trusts("*", Condition={"StringNotEquals": {"aws:PrincipalOrgID": "o-acme"}}), "anyone with an AWS account", "bad"),
    (trusts("*", Condition={"StringEqualsIfExists": {"aws:PrincipalOrgID": "o"}}), "anyone with an AWS account", "bad"),
    (trusts("*", Condition={"StringLike": {"aws:PrincipalArn": "arn:aws:iam::*:role/x"}}),
     "anyone with an AWS account", "bad"),
    (trusts({"AWS": ROOT}), "this account", ""), (trusts({"AWS": OTHER}), "account 210987654321", ""),
    (trusts({"AWS": "210987654321"}), "account 210987654321", ""),
    (trusts({"AWS": f"arn:aws:iam::{ACCOUNT}:user/ana"}), "the user ana", ""),
    (trusts({"AWS": "AIDAEXAMPLE4QJ7XKZ2PL"}), "a deleted user or role", "warn"),
    (trusts({"Federated": f"arn:aws:iam::{ACCOUNT}:saml-provider/Okta"}), "people signed in through Okta", ""),
])
def test_who_can_use(trust, words, tone):
    found, = who_can_use(role_with(trust=trust))
    assert (found.words, found.tone) == (words, tone)


@pytest.mark.parametrize("values, is_open", [
    (None, True), ("repo:*", True), ("*", True), ("repo:acme/*", False), (["repo:acme/web:*", "repo:*:ref"], True),
    ("repo:acme/web:ref:refs/heads/main", False)])
def test_github_needs_a_repository(values, is_open):
    key = "token.actions.githubusercontent.com"
    condition = {"StringLike": {f"{key}:sub": values}} if values else {"StringEquals": {f"{key}:aud": "sts"}}
    provider = {"Federated": f"arn:aws:iam::{ACCOUNT}:oidc-provider/{key}"}
    found, = who_can_use(role_with(trust=trusts(provider, "sts:AssumeRoleWithWebIdentity", Condition=condition)))
    assert (found.tone == "bad") == is_open


@pytest.mark.parametrize("action, level", [
    ("s3:GetObject", "read"), ("s3:List*", "read"), ("bedrock:InvokeModel", "use"), ("logs:PutLogEvents", "use"),
    ("s3:PutObject", "change"), ("s3:*", "everything"), ("*", "everything")])
def test_action_levels(action, level):
    assert action_level(action) == level


def test_reach_is_a_line_per_service():
    role = role_with(allow(["s3:GetObject", "s3:PutObject"], "arn:aws:s3:::raw/*"), allow("s3:ListBucket"),
                     allow("logs:PutLogEvents"), {"Effect": "Deny", "Action": "sqs:*", "Resource": "*"})
    first, second = role_reach(role)
    assert (first.title, first.level, first.is_everywhere, first.policies) == ("S3", "change", True, ["Main"])
    assert second.title == "CloudWatch Logs"
    assert reach_words([first, second]) == "change S3 and use CloudWatch Logs"
    assert reach_words([]) == "nothing"


def test_all_but_some_actions():
    role = role_with({"Effect": "Allow", "NotAction": "iam:*", "Resource": "*"})
    assert reach_words(role_reach(role)) == "anything but iam:*"
    assert may_everywhere(role, "s3:DeleteBucket") and not may_everywhere(role, "iam:PassRole")
    assert not is_admin(role) and not escalating_actions(role)


def test_a_deny_counts_when_it_covers_everything():
    deny = {"Effect": "Deny", "Action": "s3:Delete*", "Resource": "*"}
    role = role_with(allow("s3:*"), deny)
    assert allowed_resources(role, "s3:DeleteObject") == [] and allowed_resources(role, "s3:GetObject") == ["*"]
    assert "It can do everything in S3" not in messages(role)
    guarded = role_with(allow("s3:*"), {**deny, "Condition": {"Bool": {"aws:MultiFactorAuthPresent": "false"}}})
    assert "It can do everything in S3" in messages(guarded)


def test_admins():
    assert is_admin(role_with(allow("*"))) and is_admin(role_with(allow("*:*")))
    assert not is_admin(role_with(allow("*", "arn:aws:s3:::raw/*")))
    named = parse_role({"RoleName": "x", "Arn": f"arn:aws:iam::{ACCOUNT}:role/x", "Path": "/"},
                       [attached_policy({"PolicyName": "AdministratorAccess",
                                         "PolicyArn": "arn:aws:iam::aws:policy/AdministratorAccess"}, {})])
    assert is_admin(named)


def test_an_administrator_run_by_code_is_the_problem_and_one_for_people_is_not():
    assert role_status(role_with(allow("*")), NOW).tone == "bad"
    assert "aws iam delete-role-policy --role-name etl --policy-name Main" in messages(role_with(allow("*")))
    person = role_with(allow("*"), trust=trusts({"AWS": ROOT}))
    assert role_status(person, NOW).tone == "idle" and messages(person).startswith("info: It's an administrator")
    boundary = {"PermissionsBoundary": {"PermissionsBoundaryArn": f"arn:aws:iam::{ACCOUNT}:policy/cap"}}
    assert "policy/cap, caps that" in messages(role_with(allow("*"), **boundary))


@pytest.mark.parametrize("statements, said", [
    ([allow("iam:PutRolePolicy")], "It can make itself an administrator"),
    ([allow("iam:PutRolePolicy", f"arn:aws:iam::{ACCOUNT}:role/*")], "It can make itself an administrator"),
    ([allow(["iam:PassRole", "lambda:CreateFunction"])], "It can hand any role to code it starts"),
    ([allow("secretsmanager:GetSecretValue")], "It can read every secret"),
    ([allow("dynamodb:*")], "It can do everything in DynamoDB"),
    ([], "It has no permissions"),
])
def test_permission_findings(statements, said):
    assert said in messages(role_with(*statements))


@pytest.mark.parametrize("statement", [
    allow("iam:PutRolePolicy", f"arn:aws:iam::{ACCOUNT}:role/etl-worker"), allow("iam:PassRole"),
    allow("dynamodb:*", "arn:aws:dynamodb:us-east-1:1:table/orders"), allow("s3:Get*"),
    allow("secretsmanager:GetSecretValue", "arn:aws:secretsmanager:us-east-1:1:secret:x"),
    allow("s3:*", Condition={"StringEquals": {"aws:ResourceAccount": ACCOUNT}}),
])
def test_what_is_narrow_enough(statement):
    role = role_with(statement)
    assert messages(role) == "" and role_status(role, NOW).label == "Fine"


def test_unused_roles():
    fine = allow("s3:GetObject", "arn:aws:s3:::raw/*")
    assert "nothing has for 91 days" in messages(role_with(fine, used=91))
    assert "no use of it in the 400 days" in messages(role_with(fine, used=None))
    assert messages(role_with(fine, used=None, age=12)) == ""
    assert role_overview(role_with(fine, used=91), NOW).verdict.headline == "Nothing has used this role for 91 days"


def test_sharing_with_another_account():
    fine = allow("s3:GetObject", "arn:aws:s3:::raw/*")
    assert "ask for an external ID" in messages(role_with(fine, trust=trusts({"AWS": OTHER})))
    kept = trusts({"AWS": OTHER}, Condition={"StringEquals": {"sts:ExternalId": "acme-42"}})
    assert messages(role_with(fine, trust=kept)) == ""
    assert who_can_use(role_with(fine, trust=kept))[0].only == ["with the external ID acme-42"]
    mfa = trusts({"AWS": OTHER}, Condition={"Bool": {"aws:MultiFactorAuthPresent": "true"}})
    assert "ask for an external ID" in messages(role_with(fine, trust=mfa))


def test_a_service_linked_role_has_nothing_to_fix():
    role = role_with(allow("ec2:*"), path="/aws-service-role/ecs.amazonaws.com/", used=None)
    overview = role_overview(role, NOW)
    assert (overview.findings, overview.passing, overview.status.label) == ([], [], "AWS's own")


def test_every_role_at_once(core, world):
    account = core.roles()
    unread = {policy.name for role in account.roles for policy in role.unread}
    assert "AdministratorAccess" in unread and "acme-read-raw" not in unread
    core.add_policies(account)
    assert not account.errors and all(not role.unread for role in account.roles if not role.is_service_linked)
    reads = core.client.called("get_policy")
    assert len(reads) == len({params["PolicyArn"] for params in reads})
    core.add_policies(core.roles())
    assert len(core.client.called("get_policy")) == len(reads)


def test_the_worst_role_comes_first(core, world):
    account = core.roles()
    core.add_policies(account)
    ranked = sorted((role_overview(role, NOW) for role in account.roles), key=lambda each: each.rank, reverse=True)
    names = [each.role.name for each in ranked]
    assert names[:3] == [fake_iam.DEPLOY, fake_iam.PLATFORM, fake_iam.REPORTS] and names[-1] == fake_iam.LINKED


def test_a_refused_policy_is_noted(core):
    core.client.denied = {"get_policy"}
    account = core.roles()
    core.add_policies(account)
    assert account.errors == {"policies": "AccessDeniedException"}
    role, errors = core.role(fake_iam.GLUE)
    assert errors == {"policies": "AccessDeniedException"} and len(role.unread) == 3
    assert "Not an administrator" not in role_overview(role, NOW).passing


def test_one_role(core):
    role, errors = core.role(f"arn:aws:iam::{ACCOUNT}:role/{fake_iam.ETL}")
    assert not errors and [policy.name for policy in role.policies] == [
        "AWSLambdaBasicExecutionRole", "acme-read-raw", "OrdersTable", "OldQueue"]
    assert role.description and role.max_session == 3600
    with pytest.raises(_Hint, match="no role called nope"):
        core.role("nope")


def test_what_it_uses(core, world):
    core.client.page = 2
    role, _ = core.role(fake_iam.ETL)
    story = usage_story(role, core.service_uses(role.arn), NOW)
    assert story.headline == "It uses 3 of the 4 services it may use"
    assert [use.prefix for use in story.unused] == ["sqs"]
    assert [policy.name for policy in idle_policies(role, story.used)] == ["OldQueue"]
    assert "--policy-name OldQueue" in story.findings[0][1]


def test_a_new_role_gets_time():
    role = role_with(allow("s3:GetObject"), age=5)
    uses = [analyzer_module.ServiceUse("s3", "Amazon S3")]
    story = usage_story(role, uses, NOW)
    assert not story.findings and "give it time" in story.detail


def test_a_report_that_never_ends(core):
    core.client.checking = 10_000
    with pytest.raises(_Hint, match="still working out"):
        core.service_uses(f"arn:aws:iam::{ACCOUNT}:role/{fake_iam.ETL}", wait=0.01)


def test_checking_an_action(core):
    role, _ = core.role(fake_iam.CHECKOUT)
    orders = f"arn:aws:dynamodb:us-east-1:{ACCOUNT}:table/orders"
    allowed, denied = core.check(role, "dynamodb:PutItem dynamodb:DeleteTable", orders)
    assert (allowed.decision, allowed.why) == ("allowed", "Checkout allows it.")
    assert denied.decision == "denied" and "no Allow can undo a Deny" in denied.why and not denied.is_fixable
    elsewhere, = core.check(role, "sqs:SendMessage", f"arn:aws:sqs:us-east-1:{ACCOUNT}:other")
    assert "allow it on email-jobs, and not on this" in elsewhere.why and elsewhere.is_fixable


@pytest.mark.parametrize("extra, decision, said", [
    ({"OrganizationsDecisionDetail": {"AllowedByOrganizations": False}}, "denied", "Your organization doesn't allow it"),
    ({"PermissionsBoundaryDecisionDetail": {"AllowedByPermissionsBoundary": False}}, "denied", "permissions boundary"),
    ({"MissingContextValues": ["aws:SourceIp"]}, "unknown", "depends on aws:SourceIp"),
    ({}, "denied", "None of its policies allows it."),
])
def test_what_stops_an_action(extra, decision, said):
    check = check_of(role_with(), "s3:GetObject", "*", {"EvalDecision": "implicitDeny", **extra})
    assert check.decision == decision and said in check.why


def test_the_command_that_allows_it():
    command = allow_command("etl", ["s3:GetObject", "s3:PutObject"], "arn:aws:s3:::raw/*")
    assert command.startswith("aws iam put-role-policy --role-name etl --policy-name AllowS3 --policy-document '{")
    assert '"Action":["s3:GetObject","s3:PutObject"]' in command


@pytest.mark.parametrize("trust,exposure", [
    (trusts({"Service": "lambda.amazonaws.com"}), SERVICES), (trusts({"AWS": f"arn:aws:iam::{ACCOUNT}:root"}), PEOPLE),
    (trusts({"AWS": OTHER}), OUTSIDE), (trusts("*"), WORLD),
])
def test_how_open_a_role_is(trust, exposure):
    assert exposure_of(who_can_use(role_with(allow("s3:GetObject"), trust=trust))) == exposure
    assert exposure_of([]) == NOBODY


@pytest.mark.parametrize("statement,power", [
    (allow("*"), UNLIMITED), (allow("iam:AttachRolePolicy"), UNLIMITED), (allow("s3:*"), WHOLE_SERVICE),
    (allow("s3:*", "arn:aws:s3:::acme-raw/*"), EDIT), (allow("s3:PutObject"), EDIT), (allow("s3:GetObject"), LOOK),
])
def test_how_much_a_role_can_do(statement, power):
    role = role_with(statement)
    assert power_of(role, role_reach(role)) == power


def test_a_role_in_another_case_is_found_and_a_typo_gets_the_closest(core):
    name = core.role_names()[0].name
    assert core.role(name.swapcase())[0].name == name
    with pytest.raises(_Hint, match=f"Did you mean.*'{name}'"):
        core.role(name[1:])
