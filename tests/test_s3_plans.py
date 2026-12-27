"""
The S3 page's plans: the share link's real lifetime, the archive restore planner, the empty-bucket planner and Why
403?, as pure functions, on moto, and through the server's routes. Nothing in them writes to S3: a test checks the
bucket is the same after every plan is read.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer._kit.preflight import ALLOWED, MISSING, NOTHING_ALLOWS, PolicyAnswer
from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.s3.analysis.access import (
    FAILED,
    GET_OBJECT,
    LIST_BUCKET,
    PASSED,
    PUT_OBJECT,
    UNKNOWN,
    AccessFacts,
    access_report,
    deny_conditions,
    key_policy_trust,
    principal_arn,
    resource_mistakes,
)
from aws_analyzer.s3.analysis.emptying import DELETE_NOW, LIFECYCLE, UploadCount, empty_plan, empty_rules
from aws_analyzer.s3.analysis.restore import (
    ARCHIVED,
    RESTORED,
    RESTORING,
    parse_restore_header,
    restore_findings,
    restore_plan,
    restore_script,
)
from aws_analyzer.s3.analysis.sharing import LONGEST_SECONDS, link_lifetime, quick_picks
from aws_analyzer.s3.helpers import GB
from aws_analyzer.s3.models import BucketConfig, BucketMetrics, ObjectInfo
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

NOW = datetime(2026, 12, 1, 14, 0, tzinfo=timezone.utc)
BUCKET = "acme-lake"
TOKEN = "t0ken-for-tests"
ROLE = "arn:aws:iam::123456789012:role/etl"


def _object(key: str, size: int, storage_class: str = "STANDARD") -> ObjectInfo:
    return ObjectInfo(BUCKET, key, size, NOW, storage_class)




def test_a_link_signed_with_a_role_stops_a_minute_before_its_credentials():
    ends = NOW + timedelta(minutes=48)
    lifetime = link_lifetime(LONGEST_SECONDS, now=NOW, credentials_end=ends, is_temporary=True)
    assert lifetime.seconds == 47 * 60
    assert lifetime.is_cut_short
    assert lifetime.ends_at == NOW + timedelta(minutes=47)
    assert "temporary credentials" in lifetime.why_shorter


def test_a_long_term_key_gets_what_was_asked_up_to_seven_days():
    asked = link_lifetime(3600, now=NOW, credentials_end=None, is_temporary=False)
    assert asked.seconds == 3600 and not asked.is_cut_short and asked.why_shorter == ""
    longest = link_lifetime(30 * 86400, now=NOW, credentials_end=None, is_temporary=False)
    assert longest.seconds == LONGEST_SECONDS
    assert longest.why_shorter == "S3 links last at most 7 days."


def test_credentials_about_to_end_give_no_link_and_say_sign_in_again():
    lifetime = link_lifetime(900, now=NOW, credentials_end=NOW + timedelta(seconds=30), is_temporary=True)
    assert lifetime.seconds == 0
    assert "sign in again" in lifetime.why_shorter


def test_each_quick_pick_says_what_it_really_gets():
    picks = quick_picks(now=NOW, credentials_end=NOW + timedelta(hours=2), is_temporary=True)
    gets = {pick.label: pick.seconds for pick in picks}
    assert gets["15 min"] == 900
    assert gets["7 days"] == 2 * 3600 - 60




def test_restore_prices_each_speed_in_full():
    objects = [_object(f"archive/{n}.gz", 10 * GB, "GLACIER") for n in range(100)] + [_object("a.csv", 5)]
    plan = restore_plan(f"s3://{BUCKET}/archive/", objects, days=7)
    options = {option.tier: option for option in plan.options}
    assert plan.files == 100 and plan.size == 1000 * GB and plan.other_files == 1
    assert options["Expedited"].retrieval_usd == pytest.approx(30.0)
    assert options["Expedited"].requests_usd == pytest.approx(1.0)
    assert options["Bulk"].retrieval_usd == 0
    assert options["Bulk"].copy_usd == pytest.approx(1000 * 0.023 * 7 / 30)
    assert plan.cheapest.tier == "Bulk"


def test_deep_archive_has_no_expedited_and_is_slower():
    objects = [_object("a.gz", GB, "GLACIER"), _object("b.gz", GB, "DEEP_ARCHIVE")]
    plan = restore_plan(f"s3://{BUCKET}/", objects)
    options = {option.tier: option for option in plan.options}
    assert not options["Expedited"].available
    assert "Deep Archive" in options["Expedited"].why_not
    assert options["Bulk"].wait == "within 48 hours"
    assert any("48 hours" in message for _, message in restore_findings(plan))


def test_nothing_archived_says_so():
    plan = restore_plan(f"s3://{BUCKET}/", [_object("a.csv", 10)])
    assert plan.files == 0 and plan.options == []
    assert restore_findings(plan) == [("info", f"Nothing under s3://{BUCKET}/ is archived: every file can be read as it is.")]


@pytest.mark.parametrize(
    ("header", "state"),
    [
        (None, ARCHIVED),
        ('ongoing-request="true"', RESTORING),
        ('ongoing-request="false", expiry-date="Fri, 25 Dec 2026 00:00:00 GMT"', RESTORED),
        ('ongoing-request="false", expiry-date="Fri, 27 Nov 2026 00:00:00 GMT"', ARCHIVED),
    ],
)
def test_the_restore_header_says_where_a_file_is(header, state):
    assert parse_restore_header(header, now=NOW).state == state


def test_the_restore_script_has_a_line_per_archived_file_and_quotes_keys():
    objects = [_object("archive/a b.gz", 1, "GLACIER"), _object("archive/c.csv", 1)]
    script = restore_script(objects, tier="Bulk", days=3)
    lines = [line for line in script.splitlines() if line.startswith("aws ")]
    assert len(lines) == 1
    assert "--key 'archive/a b.gz'" in lines[0]
    assert '"Days": 3' in lines[0] and '"Tier": "Bulk"' in lines[0]




def _config(**settings) -> BucketConfig:
    return BucketConfig(name=BUCKET, **settings)


def test_a_small_bucket_is_emptied_now_and_a_big_one_by_a_rule():
    small = empty_plan(_config(versioning="Enabled"), BucketMetrics(BUCKET, object_count=1200), uploads=UploadCount())
    big = empty_plan(_config(versioning="Enabled"), BucketMetrics(BUCKET, object_count=14_000_000), uploads=UploadCount())
    assert small.suggested == DELETE_NOW and "object_versions.delete()" in small.delete_code
    assert big.suggested == LIFECYCLE
    assert big.list_requests == 14_000


def test_the_rules_expire_versions_and_markers_only_when_versioned():
    versioned = empty_rules(is_versioned=True)
    assert [rule["ID"] for rule in versioned] == ["empty-bucket", "clear-delete-markers"]
    assert versioned[0]["NoncurrentVersionExpiration"] == {"NoncurrentDays": 1}
    plain = empty_rules(is_versioned=False)
    assert len(plain) == 1 and "NoncurrentVersionExpiration" not in plain[0]


def test_the_plan_warns_about_trails_locks_and_rules_it_replaces():
    cfg = _config(versioning="Enabled", object_lock=True, lifecycle_rules=[{"ID": "logs"}])
    plan = empty_plan(cfg, BucketMetrics(BUCKET, object_count=10**7), uploads=UploadCount(), trails=["audit"])
    messages = [message for _, message in plan.checks]
    assert messages[0].startswith("CloudTrail writes here (audit)")
    assert any("Object Lock" in message for message in messages)
    assert any("replaces this bucket's 1 lifecycle rule" in message for message in messages)
    assert "frees its name" in messages[-1]




def _facts(**read) -> AccessFacts:
    defaults = {"bucket": BUCKET, "key": "raw/a.csv", "action": GET_OBJECT, "principal": ROLE}
    return AccessFacts(**{**defaults, **read})


def test_an_assumed_roles_session_is_its_role():
    session = "arn:aws:sts::123456789012:assumed-role/etl/i-0abc"
    assert principal_arn(session) == ROLE
    assert principal_arn(ROLE) == ROLE


def test_the_classic_resource_mistake_is_found():
    policy = {"Statement": [{"Sid": "Read", "Effect": "Allow", "Principal": "*", "Action": "s3:GetObject",
                             "Resource": f"arn:aws:s3:::{BUCKET}"}]}
    assert resource_mistakes(policy, BUCKET, GET_OBJECT) == [
        f"Read allows s3:GetObject on arn:aws:s3:::{BUCKET}, but it needs arn:aws:s3:::{BUCKET}/*"
    ]
    folder = {"Statement": [{"Effect": "Allow", "Action": "s3:*", "Resource": f"arn:aws:s3:::{BUCKET}/raw/*"}]}
    assert resource_mistakes(folder, BUCKET, GET_OBJECT) == []
    assert resource_mistakes(folder, BUCKET, LIST_BUCKET) != []


def test_deny_conditions_are_said_in_words():
    policy = {"Statement": [{"Effect": "Deny", "Action": "s3:*", "Resource": "*",
                             "Condition": {"Bool": {"aws:SecureTransport": "false"}}}]}
    assert deny_conditions(policy, GET_OBJECT) == ["requests over plain HTTP"]


def test_a_key_policy_trusts_a_role_directly_or_through_the_account():
    direct = {"Statement": [{"Effect": "Allow", "Action": "kms:Decrypt", "Principal": {"AWS": ROLE}}]}
    account = {"Statement": [{"Effect": "Allow", "Action": "kms:*",
                              "Principal": {"AWS": "arn:aws:iam::123456789012:root"}}]}
    other = {"Statement": [{"Effect": "Allow", "Action": "kms:Decrypt",
                            "Principal": {"AWS": "arn:aws:iam::123456789012:role/ingest"}}]}
    assert key_policy_trust(direct, ROLE, "123456789012") == "direct"
    assert key_policy_trust(account, ROLE, "123456789012") == "account"
    assert key_policy_trust(other, ROLE, "123456789012") == "none"
    assert key_policy_trust(None, ROLE, "123456789012") is None


def test_the_bucket_policy_can_let_a_role_in_that_iam_doesnt():
    report = access_report(_facts(caller=ROLE, iam_decision="implicitDeny", policy_says="allows", key_exists=True))
    assert report.checks[3].state == UNKNOWN and "bucket policy seems to" in report.checks[3].says
    denied = access_report(_facts(caller=ROLE, iam_decision="implicitDeny", policy_says="denies", key_exists=True))
    assert denied.checks[3].state == FAILED and "bucket policy explicitly denies" in denied.checks[3].says
    assert not denied.checks[3].fix_code


def test_awss_own_key_lets_the_whole_account_in():
    managed = {"Statement": [{"Effect": "Allow", "Principal": {"AWS": "*"},
                              "Action": ["kms:Encrypt", "kms:Decrypt", "kms:GenerateDataKey*"],
                              "Condition": {"StringEquals": {"kms:CallerAccount": "123456789012"}}}]}
    assert key_policy_trust(managed, ROLE, "123456789012", "kms:GenerateDataKey") == "direct"
    assert key_policy_trust(managed, ROLE, "210987654321") == "account"


def test_the_kms_key_is_the_cause_when_its_policy_leaves_the_role_out():
    key_policy = {"Statement": [{"Effect": "Allow", "Action": "kms:Decrypt",
                                 "Principal": {"AWS": "arn:aws:iam::123456789012:role/ingest"}}]}
    report = access_report(_facts(caller=ROLE, account="123456789012", key_exists=True, iam_decision="allowed",
                                  kms_key="arn:aws:kms:us-east-1:123456789012:key/k1", key_policy=key_policy,
                                  requester_pays=False, owner_differs=False))
    assert report.cause == 5
    assert report.checks[4].state == FAILED
    assert json.loads(report.checks[4].fix_code)["Principal"] == {"AWS": ROLE}
    assert report.verdict == report.checks[4].says


def test_a_missing_file_without_list_bucket_cant_be_told_from_a_denial():
    report = access_report(_facts(caller=ROLE, account="123456789012", tried="denied"))
    assert report.checks[1].state == UNKNOWN
    assert "s3:ListBucket" in report.checks[1].says


def test_s3s_own_words_name_an_organization_policy():
    message = ("User: arn:aws:sts::123456789012:assumed-role/etl/x is not authorized to perform: s3:GetObject "
               "with an explicit deny in a service control policy")
    report = access_report(_facts(caller=ROLE, tried="denied", denied_message=message, key_exists=True))
    assert report.cause == 3


def test_allowed_as_you_says_the_403_came_from_someone_else():
    report = access_report(_facts(caller=ROLE, tried="allowed", key_exists=True))
    assert report.is_allowed and report.cause is None
    assert report.verdict.startswith("You can download it right now")
    assert report.checks[2].state == PASSED


def test_nothing_allows_comes_with_the_policy_to_add():
    report = access_report(_facts(caller="arn:aws:iam::123456789012:user/me", iam_decision="implicitDeny",
                                  key_exists=True))
    check = report.checks[3]
    assert check.state == FAILED
    assert json.loads(check.fix_code)["Statement"][0]["Resource"] == f"arn:aws:s3:::{BUCKET}/*"




@pytest.fixture
def lake():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket=BUCKET)
        s3.put_bucket_versioning(Bucket=BUCKET, VersioningConfiguration={"Status": "Enabled"})
        s3.put_object(Bucket=BUCKET, Key="raw/a.csv", Body=b"id\n1\n")
        for year in (2021, 2022):
            s3.put_object(Bucket=BUCKET, Key=f"archive/{year}.gz", Body=b"x" * 1000, StorageClass="GLACIER")
        s3.create_multipart_upload(Bucket=BUCKET, Key="tmp/big.parquet")
        yield s3


def _versions(s3) -> list:
    answer = s3.list_object_versions(Bucket=BUCKET)
    return sorted((each["Key"], each["VersionId"]) for each in answer.get("Versions", []))


@pytest.fixture
def client(lake):
    core = S3Analyzer(region="us-east-1")
    core._simulate = lambda principal, actions, resource: dict.fromkeys(actions, PolicyAnswer(ALLOWED))
    runner = ReportRunner(Settings(region="us-east-1"), views={"s3": S3View(core, mode="html", progress="off")})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, address: str):
    return client.get(address, headers={TOKEN_HEADER: TOKEN})


def test_the_restore_planner_reads_the_folder_and_each_files_state(client):
    page = _get(client, f"/api/s3/buckets/{BUCKET}/restore?prefix=archive/&days=3").json()
    assert page["files"] == 2 and page["days"] == 3
    assert [tier["tier"] for tier in page["tiers"]] == ["Expedited", "Standard", "Bulk"]
    assert page["cheapest"] == "Bulk"
    assert {state["state"] for state in page["states"]} == {"archived"}
    script = _get(client, f"/api/s3/buckets/{BUCKET}/restore/script?prefix=archive/&tier=Bulk&days=3").json()
    assert script["name"] == f"restore-{BUCKET}-archive.sh"
    assert script["text"].count("aws s3api restore-object") == 2


def test_the_empty_planner_counts_uploads_and_reads_trails(client):
    page = _get(client, f"/api/s3/buckets/{BUCKET}/empty").json()
    plan = page["plan"]
    assert plan["is_versioned"] and plan["uploads"] == 1
    assert "put-bucket-lifecycle-configuration" in plan["lifecycle_command"]
    assert page["checks"][-1]["level"] == "info"


def test_a_share_link_and_why_403_are_served(client):
    share = _get(client, f"/api/s3/share?uri=s3://{BUCKET}/raw/a.csv&seconds=900").json()
    assert share["url"].startswith(f"https://{BUCKET}.s3")
    assert share["asked_seconds"] == 900 and len(share["picks"]) == 4
    why = _get(client, f"/api/s3/why403?uri=s3://{BUCKET}/raw/a.csv").json()
    assert why["is_allowed"] and len(why["checks"]) == 6
    missing = _get(client, f"/api/s3/why403?uri=s3://{BUCKET}/raw/nope.csv").json()
    assert missing["cause"] == 2


def test_a_bad_ask_is_refused_in_words(client):
    assert _get(client, f"/api/s3/why403?uri=s3://{BUCKET}/a&action=s3:DeleteObject").status_code == 400
    assert _get(client, f"/api/s3/buckets/{BUCKET}/restore/script?tier=Fast").status_code == 400
    assert _get(client, f"/api/s3/buckets/{BUCKET}/restore?days=0").status_code == 400
    assert client.get(f"/api/s3/buckets/{BUCKET}/empty").status_code == 403


def test_reading_every_plan_changes_nothing_in_the_bucket(client, lake):
    before = _versions(lake)
    uploads = lake.list_multipart_uploads(Bucket=BUCKET).get("Uploads", [])
    for address in (
        f"/api/s3/buckets/{BUCKET}/restore?prefix=archive/",
        f"/api/s3/buckets/{BUCKET}/restore/script?prefix=archive/&tier=Expedited",
        f"/api/s3/buckets/{BUCKET}/empty",
        f"/api/s3/share?uri=s3://{BUCKET}/raw/a.csv",
        f"/api/s3/why403?uri=s3://{BUCKET}/raw/a.csv",
    ):
        assert _get(client, address).status_code == 200, address
    assert _versions(lake) == before
    assert lake.list_multipart_uploads(Bucket=BUCKET).get("Uploads", []) == uploads
    with pytest.raises(lake.exceptions.ClientError):
        lake.get_bucket_lifecycle_configuration(Bucket=BUCKET)


class _Refusing:
    """
    moto's S3 client, but for the operations refused: each raises the error code given for it.
    """

    def __init__(self, client, refused: dict[str, str]):
        self._client, self._refused = client, refused

    def __getattr__(self, name: str):
        code = self._refused.get(name)
        if code is None:
            return getattr(self._client, name)

        def refuse(**_params):
            raise ClientError({"Error": {"Code": code, "Message": f"{name} was refused"}}, name)

        return refuse


@pytest.fixture
def asking(lake, monkeypatch):
    """
    An analyzer to ask why_denied() of, whose IAM allows everything, and a way to have S3 refuse some of its calls.
    """
    core = S3Analyzer(region="us-east-1")
    core._simulate = lambda principal, actions, resource: dict.fromkeys(actions, PolicyAnswer(ALLOWED))
    client_for = core._client_for

    def refuse(**codes: str) -> S3Analyzer:
        monkeypatch.setattr(core, "_client_for", lambda bucket: _Refusing(client_for(bucket), codes))
        return core

    return refuse


def test_a_refused_try_keeps_s3s_own_words(asking):
    report = asking(get_object="AccessDenied").why_denied(f"s3://{BUCKET}/raw/a.csv")
    assert report.facts.tried == "denied" and report.facts.denied_message == "get_object was refused"
    assert not report.is_allowed


def test_a_throttled_try_isnt_taken_for_a_denial(asking):
    report = asking(get_object="SlowDown").why_denied(f"s3://{BUCKET}/raw/a.csv")
    assert report.facts.tried is None and report.facts.errors["try"] == "SlowDown"


def test_what_couldnt_be_read_is_kept_and_the_six_checks_still_answer(asking):
    core = asking(list_objects_v2="AccessDenied", head_object="AccessDenied", get_bucket_request_payment="AccessDenied")
    report = core.why_denied(f"s3://{BUCKET}/raw/a.csv")
    assert {"list", "head", "payer"} <= set(report.facts.errors)
    assert report.facts.key_exists is None and report.facts.requester_pays is None
    assert [check.step for check in report.checks] == [1, 2, 3, 4, 5, 6] and all(check.says for check in report.checks)


def test_a_folder_is_tried_by_listing_and_an_upload_never_is(asking):
    listed = asking(get_object="AccessDenied").why_denied(f"s3://{BUCKET}/raw/", action=LIST_BUCKET)
    assert listed.is_allowed
    upload = asking(put_object="AccessDenied").why_denied(f"s3://{BUCKET}/raw/new.csv", action=PUT_OBJECT)
    assert upload.facts.tried is None and "try" not in upload.facts.errors


def test_another_role_is_judged_by_its_policies_and_never_tried(asking):
    core = asking(get_object="AccessDenied")
    core._simulate = lambda principal, actions, resource: dict.fromkeys(actions, PolicyAnswer(MISSING, NOTHING_ALLOWS))
    report = core.why_denied(f"s3://{BUCKET}/raw/a.csv", principal=ROLE)
    assert report.facts.tried is None and report.facts.iam_decision == "implicitDeny"
    assert report.cause == 4 and "s3:GetObject" in report.checks[3].fix_code


def test_a_simulator_you_may_not_use_leaves_iam_unknown(asking):
    def refuse(*_asked):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "SimulatePrincipalPolicy")

    core = asking()
    core._simulate = refuse
    report = core.why_denied(f"s3://{BUCKET}/raw/a.csv", principal=ROLE)
    assert "simulate" in report.facts.errors and report.checks[3].state == UNKNOWN


def test_an_action_it_doesnt_know_is_refused_in_words(asking):
    with pytest.raises(ValueError, match="action must be one of s3:GetObject"):
        asking().why_denied(f"s3://{BUCKET}/raw/a.csv", action="s3:DeleteObject")
