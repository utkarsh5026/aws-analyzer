"""
A DynamoDB table's page as data (src/aws_analyzer/server/ddb_pages.py, ddb_items.py and their routes, over the pure
dynamodb/overview.py), on tables in moto: the verdict for a healthy, a throttled and an unprotected table, the ways to
ask for its items, a page of items scanned, queried and filtered, carried on where the last stopped, one item whole,
and how a missing table, a missing item and bad input come back.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.dynamodb import (
    DYNAMODB_PRICES, DynamoDBAnalyzer, DynamoDBView, TableInfo, TableMetrics, table_overview, to_dynamo,
)
from aws_analyzer.dynamodb.analysis import units_per_hour
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.ddb_items import ITEMS_PER_PAGE, key_text, read_key
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"
EXPIRES = 1_900_000_000
BIG_NUMBER = 2**60 + 1
ORDERS = 60


def _put(table: str, item: dict) -> None:
    boto3.client("dynamodb", REGION).put_item(TableName=table,
                                              Item={name: to_dynamo(value) for name, value in item.items()})


def _orders_table() -> None:
    client = boto3.client("dynamodb", REGION)
    client.create_table(
        TableName="orders", BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
        AttributeDefinitions=[{"AttributeName": name, "AttributeType": "S"} for name in ("pk", "sk", "status")],
        GlobalSecondaryIndexes=[{"IndexName": "by-status", "Projection": {"ProjectionType": "KEYS_ONLY"},
                                 "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"}]}])
    client.update_time_to_live(TableName="orders",
                               TimeToLiveSpecification={"Enabled": True, "AttributeName": "expires"})
    for number in range(ORDERS):
        _put("orders", {"pk": "USER#1", "sk": f"ORDER#{number:03d}", "status": "failed" if number < 3 else "paid",
                        "total": number * 1.5, "code": str(number), "flag": number % 2 == 0})
    _put("orders", {"pk": "USER#2", "sk": "PROFILE", "address": {"city": "Pune"}, "tags": {"new", "vip"},
                    "expires": EXPIRES, "account": BIG_NUMBER, "note": "x" * 1000})


@pytest.fixture
def client():
    with mock_aws():
        _orders_table()
        boto3.client("dynamodb", REGION).create_table(
            TableName="counters", BillingMode="PROVISIONED",
            ProvisionedThroughput={"ReadCapacityUnits": 100, "WriteCapacityUnits": 50},
            KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
            AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "N"}])
        _put("counters", {"id": 7, "count": 70})
        view = DynamoDBView(DynamoDBAnalyzer(region=REGION), mode="html", progress="off")
        runner = ReportRunner(Settings(region=REGION), views={"dynamodb": view})
        yield TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, what: str, table: str, **params: object):
    return client.get(f"/api/dynamodb/{what}/{table}", params=params, headers={TOKEN_HEADER: TOKEN})


def _items(client: TestClient, table: str = "orders", **params: object) -> dict:
    answer = _get(client, "items", table, **params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _sort_keys(page: dict) -> list[str]:
    return [row["cells"]["sk"]["text"] for row in page["rows"]]


def test_a_tables_page_says_whats_wrong_and_how_to_ask_for_its_items(client):
    page = _get(client, "tables", "orders").json()
    assert page["table"]["name"] == "orders" and page["table"]["region"] == REGION
    assert page["verdict"]["tone"] == "warn"
    assert page["verdict"]["headline"] == "Point-in-time recovery is off"
    table, index = page["paths"]
    assert (table["index"], table["partition_key"], table["partition_type"], table["sort_key"]) == (
        "", "pk", "string", "sk")
    assert (index["index"], index["partition_key"], index["projection"]) == ("by-status", "status", "keys only")
    settings = {each["label"]: each["value"] for each in page["settings"]}
    assert page["table"]["ttl_attribute"] == "expires"
    assert settings["Billing"] == "on-demand" and settings["Time to live"] == "on: items expire by expires"
    assert page["findings"][0]["level"] == "warn"


def test_a_page_is_kept_until_its_read_again(client):
    first = _get(client, "tables", "orders").json()["read_at"]
    assert _get(client, "tables", "orders").json()["read_at"] == first
    assert _get(client, "tables", "orders", refresh=True).json()["read_at"] != first


def test_items_come_a_page_at_a_time_and_carry_on(client):
    first = _items(client, partition="USER#1")
    assert first["operation"] == "query" and first["columns"][:2] == ["pk", "sk"]
    assert len(first["rows"]) == ITEMS_PER_PAGE and first["next"]
    rest = _items(client, partition="USER#1", start=first["next"])
    assert _sort_keys(first) + _sort_keys(rest) == [f"ORDER#{number:03d}" for number in range(ORDERS)]
    assert rest["next"] == ""


def test_a_scan_reads_every_item_and_cuts_long_values(client):
    first = _items(client)
    rest = _items(client, start=first["next"])
    rows = first["rows"] + rest["rows"]
    assert first["operation"] == "scan" and len(rows) == ORDERS + 1
    profile = next(row for row in rows if row["cells"]["sk"]["text"] == "PROFILE")
    assert len(profile["cells"]["note"]["text"]) < 200
    assert profile["cells"]["address"] == {"type": "M", "text": '{"city": "Pune"}'}


def test_a_sort_key_and_an_index_narrow_a_query(client):
    page = _items(client, partition="USER#1", op="begins_with", sort="ORDER#00", descending=True)
    assert _sort_keys(page)[0] == "ORDER#009" and len(page["rows"]) == 10
    assert page["call"] == "ui.query('orders', 'USER#1', sort=('begins_with', 'ORDER#00'), descending=True)"
    failed = _items(client, index="by-status", partition="failed")
    assert len(failed["rows"]) == 3 and failed["keys"] == ["status", "pk", "sk"]


@pytest.mark.parametrize(("filters", "expected"), [
    ([["status", "=", "failed"]], 3),
    ([["total", ">", "85"]], 3),
    ([["code", "=", "42"]], 1),
    ([["total", "=", "1.5"]], 1),
    ([["flag", "=", "true"], ["status", "!=", "paid"]], 2),
    ([["account", "exists", ""]], 1),
    ([["account", "not_exists", ""], ["code", "=", "'7'"]], 1),
    ([["tags", "contains", "vip"]], 1),
    ([["address.city", "begins_with", "Pu"]], 1),
])
def test_filters_match_whichever_type_the_attribute_holds(client, filters, expected):
    page = _items(client, where=json.dumps(filters))
    assert len(page["rows"]) == expected
    assert page["scanned"] == ORDERS + 1


def test_a_filtered_scan_is_written_as_a_call(client):
    page = _items(client, where=json.dumps([["total", ">", "85"], ["status", "=", "paid"]]))
    assert page["call"] == "ui.scan('orders', where={'total': ('>', 85), 'status': 'paid'})"
    twice = _items(client, where=json.dumps([["total", ">", "85"], ["total", "<", "88"]]))
    assert twice["call"] == "" and len(twice["rows"]) == 2


def test_an_item_opens_whole_from_a_row_of_an_index(client):
    row = _items(client, index="by-status", partition="failed")["rows"][0]
    item = _get(client, "item", "orders", key=row["key"]).json()
    assert [(each["name"], each["role"]) for each in item["fields"]][:2] == [
        ("pk", "partition key"), ("sk", "sort key")]
    assert {"total", "code", "flag"} <= {each["name"] for each in item["fields"]}
    assert item["paths"] == [{"index": "", "attribute": "pk", "value": "USER#1"},
                             {"index": "by-status", "attribute": "status", "value": "failed"}]
    assert item["call"].startswith("ui.get('orders', 'USER#1', 'ORDER#")


def test_an_open_item_keeps_big_numbers_exact(client):
    key = key_text({"pk": {"S": "USER#2"}, "sk": {"S": "PROFILE"}})
    fields = {each["name"]: each for each in _get(client, "item", "orders", key=key).json()["fields"]}
    assert fields["expires"]["value"] == EXPIRES
    assert fields["account"]["value"] == str(BIG_NUMBER)
    assert fields["tags"]["value"] == ["new", "vip"] and fields["tags"]["type"] == "string set"


def test_a_number_key_is_read_from_text(client):
    assert len(_items(client, "counters", partition="7")["rows"]) == 1
    answer = _get(client, "items", "counters", partition="seven")
    assert answer.status_code == 400 and "number key" in answer.json()["message"]


def test_what_isnt_there_and_what_cant_be_read_come_back_in_words(client):
    assert _get(client, "tables", "nope").status_code == 404
    assert _get(client, "items", "nope").status_code == 404
    gone = _get(client, "item", "orders", key=key_text({"pk": {"S": "x"}, "sk": {"S": "y"}}))
    assert gone.status_code == 404 and "isn't there any more" in gone.json()["message"]
    assert _get(client, "item", "orders", key="nonsense").status_code == 400
    assert _get(client, "items", "orders", where="{").status_code == 400
    assert _get(client, "items", "orders", where='[["a", "like", "b"]]').status_code == 400
    assert _get(client, "items", "orders", sort="ORDER#1").status_code == 400
    assert _get(client, "items", "orders", partition="USER#1", op="contains", sort="1").status_code == 400
    assert client.get("/api/dynamodb/tables/orders").status_code in (401, 403)


def test_binary_keys_survive_the_trip():
    key = {"id": {"B": b"\x00\xff"}, "n": {"N": "12345678901234567890"}}
    assert read_key(key_text(key)) == key


def _metrics(**numbers: object) -> TableMetrics:
    return TableMetrics("orders", 24, 300, read_units=10.0, write_units=5.0, **numbers)


def _table(**settings: object) -> TableInfo:
    return TableInfo("orders", "ACTIVE", partition_key="pk", billing_mode="PAY_PER_REQUEST", item_count=10,
                     size_bytes=1000, **{"pitr": True, "deletion_protection": True, **settings})


def test_throttles_lead_the_verdict_and_a_sound_table_passes_its_checks():
    throttled = table_overview(_table(pitr=False), _metrics(read_throttles=1, write_throttles=11), DYNAMODB_PRICES)
    assert throttled.verdict.tone == "bad"
    assert throttled.verdict.headline == "12 requests throttled in the last 24 hours"
    assert throttled.verdict.detail.startswith("1 read and 11 writes were rejected")
    assert "throttle events" in throttled.findings[0][1]
    writes_only = table_overview(_table(), _metrics(write_throttles=1), DYNAMODB_PRICES)
    assert writes_only.verdict.detail.startswith("1 write was rejected")
    sound = table_overview(_table(), _metrics(), DYNAMODB_PRICES)
    assert sound.verdict.tone == "ok" and not sound.findings
    assert sound.passing[0] == "No throttles in 24h" and "Deletion protection on" in sound.passing
    unread = table_overview(_table(), None, DYNAMODB_PRICES)
    assert unread.verdict.tone == "" and "CloudWatch wasn't read" in unread.verdict.detail


def test_units_are_added_up_by_hour():
    start = datetime(2026, 12, 1, tzinfo=timezone.utc)
    points = [(start + timedelta(minutes=5), 2.0), (start + timedelta(minutes=50), 3.0),
              (start + timedelta(hours=3), 7.0)]
    assert units_per_hour(points, start, 3) == [5.0, 0.0, 7.0]
    assert units_per_hour([], start, 3) == []
