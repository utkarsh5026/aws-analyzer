"""
The region's tables as data (src/aws_analyzer/server/ddb_list.py and its route, over DynamoDBAnalyzer.table_reports()
and add_metrics() and the pure dynamodb/listing.py): the two steps, what each line says, how long a read is kept, and
what comes back when a part can't be read.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.dynamodb import (
    DYNAMODB_PRICES, DynamoDBAnalyzer, DynamoDBView, TableInfo, TableMetrics, table_findings, table_status,
)
from aws_analyzer.dynamodb.listing import busiest_share, leading_finding
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.ddb_list import METRICS_PER_TABLE, TableLister
from aws_analyzer.server.runner import ReportRunner, Settings

REGION = "us-east-1"
TOKEN = "t0ken-for-tests"


def _make_table(name: str, *, provisioned: bool = False) -> None:
    dynamodb = boto3.client("dynamodb", region_name=REGION)
    billing = ({"BillingMode": "PROVISIONED",
                "ProvisionedThroughput": {"ReadCapacityUnits": 10, "WriteCapacityUnits": 10}}
               if provisioned else {"BillingMode": "PAY_PER_REQUEST"})
    dynamodb.create_table(TableName=name, KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}],
                          AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}], **billing)


def _put_metric(table: str, metric: str, value: float) -> None:
    moment = datetime.now(timezone.utc) - timedelta(hours=2)
    boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace="AWS/DynamoDB", MetricData=[{
        "MetricName": metric, "Dimensions": [{"Name": "TableName", "Value": table}], "Timestamp": moment,
        "Value": value}])


@pytest.fixture
def core():
    with mock_aws():
        _make_table("quiet")
        _make_table("busy", provisioned=True)
        _put_metric("busy", "ConsumedReadCapacityUnits", 400.0)
        _put_metric("busy", "WriteThrottleEvents", 7.0)
        boto3.client("dynamodb", region_name=REGION).update_continuous_backups(
            TableName="quiet", PointInTimeRecoverySpecification={"PointInTimeRecoveryEnabled": True})
        yield DynamoDBAnalyzer(region=REGION)


@pytest.fixture
def client(core):
    views = {"dynamodb": DynamoDBView(core, mode="html", progress="off")}
    runner = ReportRunner(Settings(region=REGION), views=views)
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _list(client: TestClient, **params: object) -> dict:
    answer = client.get("/api/dynamodb/tables", params=params, headers={TOKEN_HEADER: TOKEN})
    assert answer.status_code == 200, answer.text
    return {**answer.json(), "by_name": {table["name"]: table for table in answer.json()["tables"]}}


def test_the_first_step_lists_the_tables_without_reading_cloudwatch(client, core, monkeypatch):
    monkeypatch.setattr(core, "add_metrics", lambda reports: pytest.fail("CloudWatch was read"))
    listing = _list(client)
    assert listing["steps"] == ["list"] and listing["metrics_read"] == 0 and not listing["notes"]
    quiet, busy = listing["by_name"]["quiet"], listing["by_name"]["busy"]
    assert (quiet["status"], quiet["tone"]) == ("Active", "") and quiet["has_backups"] is True
    assert (busy["status"], busy["tone"]) == ("No backups", "warn") and busy["has_backups"] is False
    assert busy["headline"] == "Point-in-time recovery is off"
    assert quiet["read_units"] is None and quiet["throttled"] is None and quiet["capacity"] == ""


def test_the_numbers_step_says_what_was_throttled_and_whats_unused(client):
    listing = _list(client, step="numbers")
    assert listing["steps"] == ["list", "numbers"] and listing["metrics_read"] == 2 * METRICS_PER_TABLE
    quiet, busy = listing["by_name"]["quiet"], listing["by_name"]["busy"]
    assert (busy["status"], busy["why"]) == ("Throttled", "7 requests in 24h") and busy["throttled"] == 7
    assert "throttle events" in busy["headline"]
    assert busy["read_units"] == 400.0 and sum(busy["trend"]) == 400.0
    assert (quiet["status"], quiet["tone"]) == ("Unused", "idle")
    assert busy["rank"] > quiet["rank"]


def test_a_line_says_what_the_tables_page_says(client):
    line = _list(client, step="numbers")["by_name"]["busy"]
    page = client.get("/api/dynamodb/tables/busy", headers={TOKEN_HEADER: TOKEN}).json()
    assert line["monthly_cost"] == pytest.approx(page["monthly"])
    assert {finding["message"] for finding in line["findings"]} <= {each["message"] for each in page["findings"]}


def test_a_list_is_kept_until_its_read_again(client):
    assert not _list(client)["from_memory"]
    _make_table("new")
    assert _list(client)["from_memory"] and "new" not in _list(client)["by_name"]
    assert "new" in _list(client, refresh="true")["by_name"]
    with pytest.raises(ValueError, match="step="):
        TableLister().read(None, step="everything")


def test_a_part_that_cant_be_read_is_a_note_with_its_permission(client, core, monkeypatch):
    def refuse(**_: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "GetMetricData")

    monkeypatch.setattr(core._cloudwatch(), "get_metric_data", refuse)
    listing = _list(client, step="numbers")
    assert ["cloudwatch:GetMetricData" in note["message"] for note in listing["notes"]] == [True]
    assert listing["by_name"]["busy"]["read_units"] is None and listing["steps"] == ["list", "numbers"]


def _status(info: TableInfo, metrics: TableMetrics | None) -> tuple[str, str]:
    status = table_status(info, metrics, table_findings(info, metrics, DYNAMODB_PRICES))
    return status.label, status.tone


def _info(**settings: object) -> TableInfo:
    return TableInfo("t", **{"status": "ACTIVE", "billing_mode": "PAY_PER_REQUEST", "pitr": True, **settings})


def test_a_status_is_the_worst_thing_about_the_table():
    used = TableMetrics("t", 24, 300, read_units=5.0, write_units=1.0)
    provisioned = {"billing_mode": "PROVISIONED", "read_capacity": 10, "write_capacity": 10}
    assert _status(_info(errors={"describe": "AccessDenied"}), None) == ("Not known", "warn")
    assert _status(_info(status="CREATING"), used) == ("Creating", "warn")
    assert _status(_info(pitr=False), TableMetrics("t", 24, 300, read_throttles=1)) == ("Throttled", "bad")
    assert _status(_info(**provisioned), TableMetrics("t", 24, 300, read_units=9.0, write_units=1.0, peak_reads=9.0)) == ("Near its limit", "warn")
    assert _status(_info(pitr=False), used) == ("No backups", "warn")
    assert _status(_info(), used) == ("Healthy", "ok")
    assert busiest_share(_info(), used) is None
    assert leading_finding([("info", "fine")], used) == ""
