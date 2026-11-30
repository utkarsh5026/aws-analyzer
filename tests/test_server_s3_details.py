"""
The S3 browser's Details tab as data (server/s3_details.py): the words a file's headers become, pure, and
GET /api/s3/details on moto.
"""

from __future__ import annotations

from datetime import datetime, timezone

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.s3_details import (
    expiration_fact, header_pairs, object_details, restore_fact,
)

TOKEN = "t0ken-for-tests"
BUCKET = "acme-claims"
KEY = "claims/claim_metadata.json"


def _facts(details, title: str) -> dict[str, object]:
    group = next(group for group in details.groups if group.title == title)
    return {fact.label: fact for fact in group.facts}


def test_headers_s3_writes_as_pairs_read_back():
    pairs = header_pairs('expiry-date="Fri, 23 Dec 2027 00:00:00 GMT", rule-id="old-claims"')
    assert pairs == {"expiry-date": "Fri, 23 Dec 2027 00:00:00 GMT", "rule-id": "old-claims"}
    assert header_pairs("") == {}


def test_a_lifecycle_deletion_and_a_restore_are_said_in_words():
    deleted = expiration_fact('expiry-date="Fri, 23 Dec 2027 00:00:00 GMT", rule-id="old-claims"')
    assert deleted.time == "2027-12-23T00:00:00+00:00"
    assert "'old-claims'" in deleted.hint
    assert deleted.tone == "warn"
    assert restore_fact('ongoing-request="true"').value == "Under way"
    ready = restore_fact('ongoing-request="false", expiry-date="Fri, 23 Dec 2027 00:00:00 GMT"')
    assert (ready.value, ready.tone) == ("Restored copy ready", "ok")
    assert restore_fact("") is None


def test_a_files_headers_become_three_groups_of_facts():
    details = object_details({
        "uri": f"s3://{BUCKET}/{KEY}", "content_type": "application/json", "storage_class": "GLACIER_IR",
        "etag": "abc-3", "multipart_parts": 3, "version_id": "null", "encryption": "aws:kms",
        "kms_key": "arn:aws:kms:us-east-1:111122223333:key/k1", "bucket_key_enabled": True,
        "object_lock_mode": "COMPLIANCE", "object_lock_retain_until": datetime(2030, 1, 1, tzinfo=timezone.utc),
        "metadata": {"source": "intake", "batch": "7"}, "tags": None,
    })
    assert [group.title for group in details.groups] == ["What it is", "How S3 keeps it", "How it's protected"]
    what = _facts(details, "What it is")
    assert what["Uploaded"].value == "In 3 parts"
    assert what["ETag"].copies
    kept = _facts(details, "How S3 keeps it")
    assert kept["Storage class"].value == "Glacier Instant Retrieval"
    assert "90 days" in kept["Storage class"].hint
    assert kept["Version"].value == "Not versioned"
    protected = _facts(details, "How it's protected")
    assert protected["Encryption"].value == "SSE-KMS"
    assert "kms:Decrypt" in protected["Encryption"].hint
    assert protected["KMS key"].copies
    assert protected["Object lock"].time == "2030-01-01T00:00:00+00:00"
    assert [(pair.key, pair.value) for pair in details.metadata] == [("batch", "7"), ("source", "intake")]
    assert details.tags is None
    assert "s3:GetObjectTagging" in details.tags_note


def test_a_file_with_nothing_said_about_its_encryption_isnt_called_unencrypted():
    details = object_details({"uri": "s3://b/k", "metadata": {}, "tags": {}})
    encryption = _facts(details, "How it's protected")["Encryption"]
    assert encryption.value == "Not reported"
    assert encryption.tone == ""
    assert _facts(details, "What it is")["Content type"].value == "Not set"


@pytest.fixture
def client():
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket=BUCKET)
        s3.put_object(Bucket=BUCKET, Key=KEY, Body=b'{"claim": 1}', ContentType="application/json",
                      Metadata={"source": "intake"}, Tagging="team=claims")
        view = S3View(S3Analyzer(region="us-east-1"), mode="html", progress="off")
        runner = ReportRunner(Settings(region="us-east-1"), views={"s3": view})
        yield TestClient(create_app(runner, TOKEN))


def test_the_details_of_a_file_come_as_data(client):
    answer = client.get("/api/s3/details", params={"uri": f"s3://{BUCKET}/{KEY}"}, headers={TOKEN_HEADER: TOKEN})
    assert answer.status_code == 200
    details = answer.json()
    assert details["groups"][0]["facts"][0] == {
        "label": "Content type", "value": "application/json", "hint": "", "time": "", "tone": "", "copies": False}
    assert details["metadata"] == [{"key": "source", "value": "intake"}]
    assert details["tags"] == [{"key": "team", "value": "claims"}]


def test_a_missing_file_or_a_missing_token_is_refused(client):
    missing = client.get("/api/s3/details", params={"uri": f"s3://{BUCKET}/nope.json"}, headers={TOKEN_HEADER: TOKEN})
    assert missing.status_code == 404
    assert "no file at" in missing.json()["message"]
    assert client.get("/api/s3/details", params={"uri": f"s3://{BUCKET}/{KEY}"}).status_code in (401, 403)


def _info(**fields: object) -> dict[str, object]:
    base = {"uri": f"s3://{BUCKET}/{KEY}", "size": 22, "storage_class": "STANDARD", "content_type": "application/json",
            "version_id": "v1", "encryption": "AES256", "metadata": {}, "tags": {},
            "last_modified": datetime(2026, 11, 30, 9, 0, tzinfo=timezone.utc)}
    return {**base, **fields}


def test_the_tiles_lead_with_size_class_cost_and_encryption():
    small_in_ia = object_details(_info(storage_class="STANDARD_IA"))
    size, storage, cost, lock = small_in_ia.summary
    assert (size.value, size.sub) == ("22 B", "22 bytes")
    assert (storage.value, storage.sub) == ("Standard-IA", "Infrequent access")
    assert cost.value == "<$0.01 / mo"
    assert (cost.sub, cost.tone) == ("Billed as 128 KB", "warn")
    assert (lock.value, lock.sub, lock.tone) == ("Encrypted", "SSE-S3", "ok")
    assert small_in_ia.price_note.startswith("Estimated at us-east-1 list prices")


def test_advice_names_the_command_that_fixes_it():
    small_in_ia = object_details(_info(storage_class="STANDARD_IA", version_id="null", content_type="binary/octet-stream"))
    headlines = [advice.headline for advice in small_in_ia.advice]
    assert headlines == ["Billed as 128 KB, though it's 22 B", "Browsers won't open it in place",
                         "A delete can't be undone"]
    assert small_in_ia.advice[0].level == "warn"
    assert "--storage-class STANDARD" in small_in_ia.advice[0].command
    assert "--content-type application/json --metadata-directive REPLACE" in small_in_ia.advice[1].command
    assert f"put-bucket-versioning --bucket {BUCKET}" in small_in_ia.advice[2].command
    assert object_details(_info()).advice == []


def test_an_archived_file_says_how_to_restore_it_and_a_restore_under_way_says_so():
    archived = object_details(_info(storage_class="DEEP_ARCHIVE", size=10 * 1024 * 1024))
    assert archived.advice[0].headline == "It can't be read until it's restored"
    assert f"restore-object --bucket {BUCKET} --key {KEY}" in archived.advice[0].command
    assert archived.summary[1].tone == "warn"
    restoring = object_details(_info(storage_class="GLACIER", restore='ongoing-request="true"'))
    assert restoring.advice[0].headline == "A restore is under way"
    restored = object_details(_info(storage_class="GLACIER",
                                    restore='ongoing-request="false", expiry-date="Fri, 23 Dec 2027 00:00:00 GMT"'))
    assert not [advice for advice in restored.advice if "restore" in advice.headline.lower()]


def test_the_moments_run_from_the_last_change_to_what_comes():
    details = object_details(_info(lifecycle_expiration='expiry-date="Fri, 23 Dec 2027 00:00:00 GMT", rule-id="r"',
                                   object_lock_mode="GOVERNANCE",
                                   object_lock_retain_until=datetime(2027, 6, 1, tzinfo=timezone.utc)))
    assert [(moment.label, moment.is_future) for moment in details.moments] == [
        ("Last changed", False), ("Lock ends", True), ("Deleted by a lifecycle rule", True)]


def test_the_code_to_use_it_reads_downloads_and_shares_it():
    python, download, share = object_details(_info()).samples
    assert "json.load(f)" in python.code
    assert download.code == f"aws s3 cp s3://{BUCKET}/{KEY} ./claim_metadata.json"
    assert share.code == f"aws s3 presign s3://{BUCKET}/{KEY} --expires-in 3600"
    assert object_details(_info()).console.startswith("https://console.aws.amazon.com/s3/object/acme-claims")
