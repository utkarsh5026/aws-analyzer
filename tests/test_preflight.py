"""
The check before a job that changes something (_kit/preflight.py) and S3's use of it before an upload or a copy: what
IAM's simulator answers in words, the buckets' and keys' own policies, tags, and that every write says what it needs.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import boto3
import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

from aws_analyzer._kit.preflight import (
    ALLOWED, BLOCKED, DENIED, MISSING, READY, REFUSED, UNKNOWN, UNSURE, PermissionNeed, PolicyAnswer, PolicyReader,
    SignedIn, check_permission, policy_answer, preflight_of, without_path,
)
from aws_analyzer.bedrock_kb.analysis.sync_access import SYNC_PERMISSIONS
from aws_analyzer.lambda_functions.analysis.invoke_access import INVOKE_PERMISSIONS
from aws_analyzer.s3 import S3Analyzer
from aws_analyzer.s3.analysis.arrivals import PIECE_BYTES, Incoming
from aws_analyzer._kit.resource_policy import policy_says
from aws_analyzer.s3.analysis.write_needs import WRITE_PERMISSIONS, WriteKeys, arrival_needs, sampled
from aws_analyzer.stepfunctions.analysis.start_access import START_PERMISSIONS

SOURCE = Path(__file__).resolve().parents[1] / "src" / "aws_analyzer"
WRITE_LINE = re.compile(r"\.(\w+)\(\*\*\w+\).*(?:writes|runs)-on-request:")
ASKED_ABOUT = {**WRITE_PERMISSIONS, **INVOKE_PERMISSIONS, **START_PERMISSIONS, **SYNC_PERMISSIONS}
ROLE = "arn:aws:iam::123456789012:role/etl"
USER = "arn:aws:sts::123456789012:user/moto"
LAKE, MODELS = "acme-lake", "acme-models"
FILE = f"arn:aws:s3:::{LAKE}/raw/a.csv"
KEY = "arn:aws:kms:us-east-1:123456789012:key/k1"


def test_every_write_says_which_permissions_it_needs():
    """
    A new `# writes-on-request:` or `# runs-on-request:` call fails here until its service says which permissions it
    needs, so they're asked about before it runs.
    """
    lines = [line for path in SOURCE.rglob("*.py") for line in path.read_text(encoding="utf-8").splitlines()
             if re.search(r"\S  # (writes|runs)-on-request:", line)]
    calls = [match[1] for line in lines if (match := WRITE_LINE.search(line))]
    assert len(calls) == len(lines), "a marked call isn't written as client.operation(**params)"
    assert set(calls) == set(ASKED_ABOUT)


def _result(decision: str, **more: object) -> dict:
    return {"EvalActionName": "s3:PutObject", "EvalDecision": decision, **more}


def test_iams_answers_in_words():
    assert policy_answer(_result("allowed")).decision == ALLOWED
    assert policy_answer(_result("implicitDeny")).decision == MISSING
    denied = policy_answer(_result("explicitDeny", MatchedStatements=[{"SourcePolicyId": "NoWrites"}]))
    assert denied.decision == REFUSED and denied.why.startswith("NoWrites denies it")
    organization = policy_answer(_result("implicitDeny", OrganizationsDecisionDetail={"AllowedByOrganizations": False}))
    boundary = policy_answer(_result(
        "implicitDeny", PermissionsBoundaryDecisionDetail={"AllowedByPermissionsBoundary": False}))
    assert organization.decision == boundary.decision == REFUSED
    depends = policy_answer(_result("implicitDeny", MissingContextValues=["aws:SourceIp"]))
    assert depends.decision == UNKNOWN and "aws:SourceIp" in depends.why
    specific = _result("implicitDeny", ResourceSpecificResults=[{"EvalResourceDecision": "allowed"}])
    assert policy_answer(specific).decision == ALLOWED


def _need(action: str = "s3:PutObject", *places: str, if_missing: str = "") -> PermissionNeed:
    return PermissionNeed(action, "put the files there", places or (FILE,), f"arn:aws:s3:::{LAKE}/raw/*", if_missing)


def test_a_permission_missing_in_one_place_names_it():
    answers = [PolicyAnswer(ALLOWED), PolicyAnswer(MISSING, "None allows it.")]
    check = check_permission(_need("s3:PutObject", FILE, f"arn:aws:s3:::{LAKE}/hr/b.csv"), answers)
    assert check.decision == DENIED and check.why == f"For {LAKE}/hr/b.csv, though not everywhere: None allows it."


def test_what_the_job_can_go_without_never_stops_it():
    signed_in = SignedIn(ROLE, ROLE, "123456789012")
    fine = check_permission(_need(), [PolicyAnswer(ALLOWED)])
    lost = check_permission(_need("s3:AbortMultipartUpload", if_missing="Pieces stay."), [PolicyAnswer(MISSING, "No.")])
    refused = check_permission(_need(), [PolicyAnswer(REFUSED, "Denied.")])
    assert preflight_of(signed_in, [fine]).state == READY
    unsure = preflight_of(signed_in, [fine, lost])
    assert unsure.state == UNSURE and unsure.checks[0].why == "No. Pieces stay." and unsure.who == "the role etl"
    assert json.loads(unsure.policy)["Statement"] == [
        {"Effect": "Allow", "Action": ["s3:AbortMultipartUpload"], "Resource": f"arn:aws:s3:::{LAKE}/raw/*"}]
    blocked = preflight_of(signed_in, [fine, refused])
    assert blocked.state == BLOCKED and blocked.policy == ""


class _Iam:
    """
    An IAM that knows one role, in a path, and answers the simulator from a list of what's allowed.
    """

    def get_role(self, RoleName: str) -> dict:
        return {"Role": {"Arn": f"arn:aws:iam::123456789012:role/service-role/{RoleName}"}}

    def simulate_principal_policy(self, PolicySourceArn: str, ActionNames: list, ResourceArns: list) -> dict:
        assert PolicySourceArn == "arn:aws:iam::123456789012:role/service-role/etl"
        return {"EvaluationResults": [{"EvalActionName": name, "EvalDecision": "allowed"} for name in ActionNames]}


def test_a_roles_path_is_looked_up_since_a_sessions_arn_leaves_it_out():
    reader = PolicyReader(iam=_Iam(), sts=None)
    role = reader.role_with_path("arn:aws:sts::123456789012:assumed-role/etl/i-0abc")
    assert role == "arn:aws:iam::123456789012:role/service-role/etl" and without_path(role) == ROLE
    elsewhere = reader.role_with_path("arn:aws:sts::210987654321:assumed-role/etl/i-0abc")
    assert elsewhere == "arn:aws:iam::210987654321:role/etl"
    assert reader.answers(role, ["s3:GetObject"], FILE)["s3:GetObject"].decision == ALLOWED
    assert reader.answers("arn:aws:iam::123456789012:root", ["s3:GetObject"], FILE)["s3:GetObject"].decision == ALLOWED


def _statement(effect: str, **more: object) -> dict:
    return {"Statement": {"Effect": effect, "Principal": {"AWS": ROLE}, "Action": "s3:Put*",
                          "Resource": f"arn:aws:s3:::{LAKE}/raw/*", **more}}


@pytest.mark.parametrize("policy, says", [
    (None, ""),
    (_statement("Allow"), "allows"),
    (_statement("Deny"), "denies"),
    (_statement("Allow", Principal={"AWS": "arn:aws:iam::123456789012:root"}), ""),
    (_statement("Deny", Principal={"AWS": "arn:aws:iam::123456789012:root"}), "denies"),
    (_statement("Deny", Resource=f"arn:aws:s3:::{LAKE}/hr/*"), ""),
    (_statement("Deny", Principal="*", Condition={"Bool": {"aws:SecureTransport": "false"}}), ""),
    (_statement("Deny", Principal="*", Condition={"StringNotEquals": {"aws:SourceVpce": "vpce-1"}}), "may deny"),
    ({"Statement": [{"Effect": "Deny", "NotPrincipal": {"AWS": ROLE}, "Action": "*", "Resource": "*"}]}, "may deny"),
    ({"Statement": [{"Effect": "Deny", "Principal": "*", "NotAction": "s3:PutObject", "Resource": "*"}]}, ""),
])
def test_what_a_bucket_policy_says_of_a_caller(policy, says):
    assert policy_says(policy, ROLE, "s3:PutObject", FILE) == says


@pytest.fixture
def aws():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        for bucket in (LAKE, MODELS):
            s3.create_bucket(Bucket=bucket)
        s3.put_object(Bucket=LAKE, Key="raw/a.csv", Body=b"1")
        s3.put_object(Bucket=LAKE, Key="raw/b.csv", Body=b"22")
        yield s3


class _Asked:
    """
    An S3Analyzer whose IAM allows everything but `missing`, and what it was asked.
    """

    def __init__(self, *missing: str):
        self.core = S3Analyzer(region="us-east-1")
        self.missing = missing
        self.asked: set[tuple[str, str]] = set()
        self.core._simulate = self._simulate

    def _simulate(self, principal: str, actions: list[str], resource: str) -> dict[str, PolicyAnswer]:
        assert principal == USER
        self.asked |= {(action, resource) for action in actions}
        return {action: PolicyAnswer(MISSING, "None allows it.") if action in self.missing else PolicyAnswer(ALLOWED)
                for action in actions}

    def copy(self):
        core = self.core
        plan = core.plan_arrivals(f"s3://{MODELS}/in/", core.copy_sources([f"s3://{LAKE}/raw/"], 100), kind="copy")
        return core.arrival_access(plan, "copy")

    def upload(self, size: int = 1):
        plan = self.core.plan_arrivals(f"s3://{MODELS}/in/", [Incoming("x.csv", size)])
        return self.core.arrival_access(plan)


def _decisions(access) -> dict[str, str]:
    return {check.action: check.decision for check in access.checks}


def test_an_upload_asks_about_the_very_key_it_writes(aws):
    small, big = _Asked(), _Asked("s3:AbortMultipartUpload")
    assert small.upload().state == READY and small.asked == {("s3:PutObject", f"arn:aws:s3:::{MODELS}/in/x.csv")}
    access = big.upload(PIECE_BYTES + 1)
    assert access.state == UNSURE and "pieces behind" in access.checks[0].why


def test_a_copy_that_would_stop_half_way_is_stopped_first(aws):
    access = _Asked("s3:PutObject").copy()
    assert access.state == BLOCKED and access.who == "the user moto"
    assert _decisions(access)["s3:PutObject"] == DENIED and _decisions(access)["s3:GetObject"] == ALLOWED
    assert json.loads(access.policy)["Statement"][0]["Resource"] == f"arn:aws:s3:::{MODELS}/in/*"


def test_the_tag_permissions_matter_only_when_a_file_has_tags(aws):
    assert _Asked("s3:PutObjectTagging").copy().state == READY
    aws.put_object_tagging(Bucket=LAKE, Key="raw/b.csv", Tagging={"TagSet": [{"Key": "team", "Value": "ml"}]})
    access = _Asked("s3:PutObjectTagging").copy()
    assert access.state == BLOCKED and access.checks[0].why.startswith("1 of the files has tags.")

    blind = _Asked("s3:GetObjectTagging")

    def refuse(**_: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "GetObjectTagging")

    blind.core.client.get_object_tagging = refuse
    access = blind.copy()
    assert access.state == UNSURE and "can't see whether" in access.checks[0].why


def test_the_buckets_own_policy_has_its_say(aws):
    everyone = {"Effect": "Deny", "Principal": "*", "Action": "s3:PutObject", "Resource": f"arn:aws:s3:::{MODELS}/*"}
    aws.put_bucket_policy(Bucket=MODELS, Policy=json.dumps({"Version": "2012-10-17", "Statement": [everyone]}))
    denied = _Asked().upload()
    assert denied.state == BLOCKED and "bucket's own policy denies" in denied.checks[0].why and not denied.policy
    everyone["Effect"] = "Allow"
    aws.put_bucket_policy(Bucket=MODELS, Policy=json.dumps({"Version": "2012-10-17", "Statement": [everyone]}))
    assert _Asked("s3:PutObject").upload().state == UNSURE


def _encrypt(aws, key: str) -> None:
    rule = {"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "aws:kms", "KMSMasterKeyID": key}}
    aws.put_bucket_encryption(Bucket=MODELS, ServerSideEncryptionConfiguration={"Rules": [rule]})


def test_a_bucket_with_its_own_key_needs_the_key_too(aws):
    _encrypt(aws, KEY)
    asked = _Asked("kms:GenerateDataKey")
    asked.core._key_policy = lambda key, bucket: {"Statement": [
        {"Effect": "Allow", "Principal": {"AWS": "arn:aws:iam::123456789012:root"}, "Action": "kms:*"}]}
    access = asked.upload()
    assert access.state == BLOCKED and access.checks[0].grant == KEY

    asked.core._key_policy = lambda key, bucket: {"Statement": [
        {"Effect": "Allow", "Principal": {"AWS": ROLE}, "Action": "kms:*"}]}
    distrusted = asked.upload()
    assert distrusted.state == BLOCKED and "doesn't trust you" in distrusted.checks[0].why

    def unreadable(key: str, bucket: str) -> dict:
        raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "GetKeyPolicy")

    asked.core._key_policy = unreadable
    assert asked.upload().state == UNSURE


def test_awss_own_key_needs_nothing_more(aws):
    _encrypt(aws, "alias/aws/s3")
    assert _decisions(_Asked().upload()) == {"s3:PutObject": ALLOWED}


def test_not_being_allowed_to_ask_warns_and_never_blocks(aws):
    asked = _Asked()

    def refuse(*_: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "SimulatePrincipalPolicy")

    asked.core._simulate = refuse
    access = asked.copy()
    assert access.state == UNSURE and "needs iam:SimulatePrincipalPolicy" in access.problem
    assert set(_decisions(access).values()) == {UNKNOWN}


def test_an_encryption_setting_that_cant_be_read_is_said(aws):
    asked = _Asked()

    def refuse(**_: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDenied"}}, "GetBucketEncryption")

    asked.core.client.get_bucket_encryption = refuse
    access = asked.upload()
    assert access.state == UNSURE and "s3:GetEncryptionConfiguration" in access.problem


def test_a_file_for_each_folder_and_ending_is_asked_about():
    assert sampled(["a/1.csv", "a/2.csv", "a/3.json", "b/1.csv"]) == ["a/1.csv", "a/3.json", "b/1.csv"]


def test_the_policy_to_add_names_only_the_buckets_the_files_are_in(aws):
    aws.create_bucket(Bucket="acme-raw")
    aws.put_object(Bucket="acme-raw", Key="c.csv", Body=b"3")
    core = _Asked("s3:GetObject").core
    sources = core.copy_sources([f"s3://{LAKE}/raw/", "s3://acme-raw/c.csv"], 100)
    access = core.arrival_access(core.plan_arrivals(f"s3://{MODELS}/", sources, kind="copy"), "copy")
    named = [statement["Resource"] for statement in json.loads(access.policy)["Statement"]]
    assert named == [f"arn:aws:s3:::{LAKE}/raw/*", "arn:aws:s3:::acme-raw/*"]


def test_every_permission_a_write_needs_is_asked_about(aws):
    core = _Asked().core
    plan = core.plan_arrivals(f"s3://{MODELS}/", core.copy_sources([f"s3://{LAKE}/raw/"], 100), kind="copy")
    plan.parts_over = 0
    asked = {need.action for need in arrival_needs(plan, "copy", WriteKeys((KEY,), KEY.replace("k1", "k2")))}
    assert asked == {action for actions in WRITE_PERMISSIONS.values() for action in actions}
