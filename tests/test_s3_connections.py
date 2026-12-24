"""
What a bucket is connected to: the map as pure functions, S3Analyzer's read of the settings behind it, and the page's
GET /api/s3/buckets/<bucket>/connections on moto, where each target is there, gone, or keeps the bucket out.
"""

from __future__ import annotations

import io
import json
import zipfile

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer
from aws_analyzer.s3.analysis.connections import (
    HERE_KEY, LOCKED, MISSING, OK, READS, REFUSED, WRITES, BucketLinks, EventRule, TargetCheck, bucket_map,
    policy_services, rule_takes,
)
from aws_analyzer.s3.analysis.notifications import EventNotification
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

BUCKET = "acme-raw"
ACCOUNT = "123456789012"
ETL = f"arn:aws:lambda:us-east-1:{ACCOUNT}:function:orders-etl"
QUEUE = f"arn:aws:sqs:us-east-1:{ACCOUNT}:uploads"
TOPIC = f"arn:aws:sns:us-east-1:{ACCOUNT}:new-files"
CREATED = ["s3:ObjectCreated:*"]
TOKEN = "t0ken-for-tests"


def _node(drawn, name: str):
    return next(node for node in drawn.nodes if node.name == name)


def _links(*sent: EventNotification, **settings) -> BucketLinks:
    return BucketLinks(BUCKET, "us-east-1", list(sent), **settings)


def test_a_function_notified_twice_is_one_thing_on_the_map():
    links = _links(EventNotification("Lambda function", ETL, CREATED, prefix="raw/"),
                   EventNotification("Lambda function", ETL, ["s3:ObjectRemoved:*"]))
    drawn = bucket_map(links, {ETL: TargetCheck(OK)}, [])
    assert [node.key for node in drawn.nodes] == [HERE_KEY, f"target:{ETL}"]
    assert _node(drawn, "orders-etl").says == "Runs each time the bucket has new objects under 'raw/' and deletions."
    assert drawn.headline == "What happens here reaches 1 other place"
    assert not drawn.findings


@pytest.mark.parametrize(("check", "note", "says"), [
    (TargetCheck(MISSING), "Isn't there any more", "isn't there any more: the bucket still sends it"),
    (TargetCheck(REFUSED, fix="aws lambda add-permission x"), "Doesn't let this bucket in", "aws lambda add-permission x"),
    (TargetCheck(LOCKED), "Its encryption key keeps S3 out", "customer managed key"),
])
def test_a_target_that_loses_events_is_the_headline_and_a_warning(check, note, says):
    drawn = bucket_map(_links(EventNotification("Lambda function", ETL, CREATED)), {ETL: check}, [])
    assert drawn.headline == "orders-etl isn't getting this bucket's events"
    assert (_node(drawn, "orders-etl").tone, _node(drawn, "orders-etl").note) == ("bad", note)
    [(level, message)] = drawn.findings
    assert level == "warn" and says in message
    assert drawn.wires[0].tone == "bad"


def test_a_target_that_couldnt_be_checked_isnt_called_broken():
    drawn = bucket_map(_links(EventNotification("SQS queue", QUEUE, CREATED)),
                       {QUEUE: TargetCheck(why="AccessDenied")}, [])
    assert _node(drawn, "uploads").note == "Couldn't be checked (AccessDenied)"
    assert _node(drawn, "uploads").tone == "" and not drawn.findings


@pytest.mark.parametrize(("pattern", "is_taken"), [
    ({"source": ["aws.s3"]}, True),
    ({"source": ["aws.s3"], "detail": {"bucket": {"name": [BUCKET]}}}, True),
    ({"source": ["aws.s3"], "detail": {"bucket": {"name": [{"prefix": "acme-"}]}}}, True),
    ({"source": ["aws.s3"], "detail": {"bucket": {"name": ["another"]}}}, False),
    ({"source": ["aws.s3"], "detail": {"bucket": {"name": [{"anything-but": [BUCKET]}]}}}, False),
    ({"source": ["aws.s3"], "detail-type": ["AWS API Call via CloudTrail"]}, False),
    ({"source": ["aws.ec2"]}, False),
    (None, False),
])
def test_which_eventbridge_rules_take_the_buckets_events(pattern, is_taken):
    assert rule_takes(pattern, BUCKET) is is_taken


def test_eventbridge_leads_to_its_rules_or_says_none_picks_the_events():
    links = _links(EventNotification("EventBridge"))
    rules = [EventRule("s3-upload", {"source": ["aws.s3"]}, targets=["report-api"]), EventRule("nightly", None)]
    drawn = bucket_map(links, {}, rules)
    assert [(wire.start, wire.end) for wire in drawn.wires] == [(HERE_KEY, "eventbridge"), ("eventbridge", "rule:s3-upload")]
    unheard = bucket_map(links, {}, [])
    assert _node(unheard, "EventBridge").note == "No rule picks these events"
    assert unheard.findings[0][0] == "info"
    assert _node(bucket_map(links, {}, None), "EventBridge").note == "Its rules couldn't be read"


def test_the_policys_services_write_or_read_and_a_deny_is_left_out():
    policy = {"Statement": [
        {"Effect": "Allow", "Principal": {"Service": "cloudtrail.amazonaws.com"}, "Action": "s3:GetBucketAcl"},
        {"Effect": "Allow", "Principal": {"Service": "cloudtrail.amazonaws.com"}, "Action": "s3:PutObject"},
        {"Effect": "Allow", "Principal": {"Service": "cloudfront.amazonaws.com"}, "Action": ["s3:GetObject"]},
        {"Effect": "Allow", "Principal": {"Service": "logging.s3.amazonaws.com"}, "Action": "s3:PutObject",
         "Condition": {"ArnLike": {"aws:SourceArn": "arn:aws:s3:::acme-site"}}},
        {"Effect": "Deny", "Principal": {"Service": "ses.amazonaws.com"}, "Action": "s3:*"},
        {"Effect": "Allow", "Principal": "*", "Action": "s3:GetObject"},
    ]}
    found = policy_services(policy)
    assert [(node.name, node.lane) for node in found] == [
        ("CloudTrail", WRITES), ("CloudFront", READS), ("S3 access logs", WRITES)]
    assert found[2].opens[0].target == "acme-site"


def test_copies_and_logs_are_drawn_and_what_couldnt_be_read_is_said():
    rule = {"Status": "Disabled", "Filter": {"Prefix": "raw/"}, "Destination": {"Bucket": "arn:aws:s3:::acme-copy"}}
    drawn = bucket_map(_links(replication=[rule], logging="s3://acme-logs/raw/", errors={"policy": "AccessDenied"}), {}, [])
    assert _node(drawn, "acme-copy").note == "Replication is turned off"
    assert "files under raw/" in _node(drawn, "acme-copy").says
    assert _node(drawn, "acme-logs").facts[0].value == "raw/"
    assert "s3:GetBucketPolicy" in drawn.notes[0]


QUEUE_POLICY = json.dumps({"Statement": [{
    "Effect": "Allow", "Principal": {"Service": "s3.amazonaws.com"}, "Action": "sqs:SendMessage", "Resource": QUEUE,
    "Condition": {"ArnLike": {"aws:SourceArn": f"arn:aws:s3:::{BUCKET}"}}}]})


def _package() -> bytes:
    body = io.BytesIO()
    with zipfile.ZipFile(body, "w") as archive:
        archive.writestr("app.py", "def handler(event, context): pass")
    return body.getvalue()


@pytest.fixture
def scene(monkeypatch):
    """
    acme-raw, notifying a function that doesn't let it in, a queue whose policy does, a topic nobody hears and
    EventBridge, whose one rule takes its events (moto never says EventBridge is on, so its notification is added).
    """
    read = S3Analyzer.notifications
    monkeypatch.setattr(S3Analyzer, "notifications",
                        lambda core, bucket: [*read(core, bucket), EventNotification("EventBridge")])
    with mock_aws():
        s3, lam, sqs = (boto3.client(name) for name in ("s3", "lambda", "sqs"))
        role = boto3.client("iam").create_role(RoleName="etl", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
        lam.create_function(FunctionName="orders-etl", Runtime="python3.13", Role=role, Handler="app.handler",
                            Code={"ZipFile": _package()}, Timeout=60)
        url = sqs.create_queue(QueueName="uploads")["QueueUrl"]
        sqs.set_queue_attributes(QueueUrl=url, Attributes={"Policy": QUEUE_POLICY})
        boto3.client("sns").create_topic(Name="new-files")
        events = boto3.client("events")
        events.put_rule(Name="s3-upload", EventPattern=json.dumps({"source": ["aws.s3"]}))
        events.put_targets(Rule="s3-upload", Targets=[{"Id": "1", "Arn": QUEUE}])
        s3.create_bucket(Bucket=BUCKET)
        s3.put_bucket_notification_configuration(Bucket=BUCKET, NotificationConfiguration={
            "LambdaFunctionConfigurations": [{"LambdaFunctionArn": ETL, "Events": CREATED}],
            "QueueConfigurations": [{"QueueArn": QUEUE, "Events": CREATED}],
            "TopicConfigurations": [{"TopicArn": TOPIC, "Events": CREATED}],
        })
        yield TestClient(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN))


def _read(client: TestClient, bucket: str = BUCKET):
    return client.get(f"/api/s3/buckets/{bucket}/connections", headers={TOKEN_HEADER: TOKEN})


def test_each_target_is_looked_at_with_its_own_service(scene):
    page = _read(scene).json()
    nodes = {node["name"]: node for node in page["nodes"]}
    assert page["headline"] == "orders-etl isn't getting this bucket's events"
    assert (nodes["uploads"]["tone"], nodes["uploads"]["opens"][0]["kind"]) == ("", "queue")
    assert nodes["new-files"]["note"] == "Nobody is subscribed"
    assert nodes["s3-upload"]["facts"][0]["value"] == "uploads"
    fix = page["findings"][0]["message"]
    assert "add-permission --function-name orders-etl --statement-id s3-acme-raw" in fix
    assert f"--source-arn arn:aws:s3:::{BUCKET} --source-account {ACCOUNT}" in fix


def test_the_command_shown_lets_the_bucket_in(scene):
    boto3.client("lambda").add_permission(
        FunctionName="orders-etl", StatementId="s3-acme-raw", Action="lambda:InvokeFunction",
        Principal="s3.amazonaws.com", SourceArn=f"arn:aws:s3:::{BUCKET}", SourceAccount=ACCOUNT)
    page = _read(scene).json()
    assert page["headline"] == "What happens here reaches 4 other places"
    assert [finding["level"] for finding in page["findings"]] == ["info"]


def test_a_target_thats_gone_or_refuses_the_bucket(scene):
    boto3.client("lambda").delete_function(FunctionName="orders-etl")
    sqs = boto3.client("sqs")
    sqs.set_queue_attributes(QueueUrl=sqs.get_queue_url(QueueName="uploads")["QueueUrl"], Attributes={"Policy": ""})
    page = _read(scene).json()
    assert page["headline"] == "2 of the places it sends events to aren't getting them"
    messages = " ".join(finding["message"] for finding in page["findings"])
    assert "Lambda function orders-etl isn't there any more" in messages
    assert "aws sqs set-queue-attributes" in messages


def test_a_queue_encrypted_with_awss_own_key_keeps_s3_out(scene):
    sqs = boto3.client("sqs")
    sqs.set_queue_attributes(QueueUrl=sqs.get_queue_url(QueueName="uploads")["QueueUrl"],
                             Attributes={"KmsMasterKeyId": "alias/aws/sqs", "Policy": QUEUE_POLICY})
    nodes = {node["name"]: node for node in _read(scene).json()["nodes"]}
    assert nodes["uploads"]["note"] == "Its encryption key keeps S3 out"


def test_a_bucket_that_isnt_there_is_a_404(scene):
    answer = _read(scene, "nobody-has-this")
    assert answer.status_code == 404
    assert "nobody-has-this" in answer.json()["message"]


def test_a_buckets_links_come_from_its_settings():
    with mock_aws():
        s3 = boto3.client("s3")
        for name in (BUCKET, "acme-logs"):
            s3.create_bucket(Bucket=name)
        s3.put_bucket_acl(Bucket="acme-logs", ACL="log-delivery-write")
        s3.put_bucket_logging(Bucket=BUCKET, BucketLoggingStatus={
            "LoggingEnabled": {"TargetBucket": "acme-logs", "TargetPrefix": "raw/"}})
        links = S3Analyzer().bucket_links(f"s3://{BUCKET}/any/folder/")
    assert (links.bucket, links.logging, links.errors) == (BUCKET, "s3://acme-logs/raw/", {})
