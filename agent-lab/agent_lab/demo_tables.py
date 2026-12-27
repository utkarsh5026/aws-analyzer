"""
The demo's DynamoDB tables, in the moto mock that's running: the three of aws-analyzer's own demo, and beside them one
whose index is too slow for what's asked of it and one nothing uses any more, so there's more than one thing to find.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from functools import partial
from typing import Any

from aws_analyzer.dynamodb import DynamoDBAnalyzer, item_size

EVENTS, FLAGS = "user-events", "feature-flags"
SLOW_INDEX = "by-kind"
_USERS, _EVENTS_EACH = 12, 25
_KINDS = ("page_view", "add_to_cart", "checkout")
_FIVE_MINUTES = 300


def _seed_events(client: Any, now: datetime) -> None:
    """
    user-events: on-demand and looked after, but for an index on the kind of event, which is one of three.
    """
    client.create_table(
        TableName=EVENTS, BillingMode="PAY_PER_REQUEST", DeletionProtectionEnabled=True,
        KeySchema=[{"AttributeName": "user_id", "KeyType": "HASH"}, {"AttributeName": "sent_at", "KeyType": "RANGE"}],
        AttributeDefinitions=[{"AttributeName": "user_id", "AttributeType": "S"}, {"AttributeName": "sent_at", "AttributeType": "N"},
                              {"AttributeName": "event_kind", "AttributeType": "S"}],
        GlobalSecondaryIndexes=[{"IndexName": SLOW_INDEX, "Projection": {"ProjectionType": "KEYS_ONLY"},
                                 "KeySchema": [{"AttributeName": "event_kind", "KeyType": "HASH"},
                                               {"AttributeName": "sent_at", "KeyType": "RANGE"}]}],
        StreamSpecification={"StreamEnabled": True, "StreamViewType": "NEW_AND_OLD_IMAGES"})
    client.update_time_to_live(TableName=EVENTS, TimeToLiveSpecification={"Enabled": True, "AttributeName": "expires_at"})
    client.update_continuous_backups(TableName=EVENTS, PointInTimeRecoverySpecification={"PointInTimeRecoveryEnabled": True})
    for user in range(_USERS):
        for number in range(_EVENTS_EACH):
            sent = now - timedelta(minutes=user + number * _USERS)
            client.put_item(TableName=EVENTS, Item={
                "user_id": {"S": f"USER#{user}"}, "sent_at": {"N": str(int(sent.timestamp()))},
                "event_kind": {"S": _KINDS[number % len(_KINDS)]},
                "expires_at": {"N": str(int((sent + timedelta(days=30)).timestamp()))}})


def _seed_flags(client: Any) -> None:
    """
    feature-flags: a little table, provisioned, that nothing has read for a while.
    """
    client.create_table(
        TableName=FLAGS, BillingMode="PROVISIONED", ProvisionedThroughput={"ReadCapacityUnits": 25, "WriteCapacityUnits": 25},
        KeySchema=[{"AttributeName": "flag_name", "KeyType": "HASH"}],
        AttributeDefinitions=[{"AttributeName": "flag_name", "AttributeType": "S"}])
    for number in range(6):
        client.put_item(TableName=FLAGS, Item={"flag_name": {"S": f"flag-{number}"}, "is_on": {"BOOL": number % 2 == 0}})


def _count(client: Any, now: datetime, metric: str, units: float, **names: str) -> None:
    """
    The same units every five minutes for the last hours, as CloudWatch would hold them.
    """
    dimensions = [{"Name": name, "Value": value} for name, value in names.items()]
    client.put_metric_data(Namespace="AWS/DynamoDB", MetricData=[
        {"MetricName": metric, "Dimensions": dimensions, "Timestamp": now - timedelta(hours=hour), "Value": units}
        for hour in range(2, 20)])


def _described(describe: Any, size: int, base_key: str = "TableDescription") -> dict[str, Any]:
    """
    A table as moto describes it, with its size, which moto leaves at 0.
    """
    told = describe(base_key)
    told[base_key]["TableSizeBytes"] = size
    return told


def _size_like_dynamodb(region: str) -> None:
    """
    Makes every table say how big it is: what its items add up to.
    """
    from moto.core.models import DEFAULT_ACCOUNT_ID
    from moto.dynamodb.models import dynamodb_backends

    core = DynamoDBAnalyzer(region=region)
    for name, table in dynamodb_backends[DEFAULT_ACCOUNT_ID][region].tables.items():
        table.describe = partial(_described, table.describe, sum(item_size(item) for item in core.iter_items(name)))


def seed_tables(data: Any, region: str) -> None:
    """
    All five. `data` finds a seed's module by name, as aws-analyzer's own demo does.
    """
    import boto3

    data("demo").seed_dynamodb()
    tables, cloudwatch = (boto3.client(service, region_name=region) for service in ("dynamodb", "cloudwatch"))
    now = datetime.now(timezone.utc)
    _seed_events(tables, now)
    _seed_flags(tables)
    _size_like_dynamodb(region)
    _count(cloudwatch, now, "ConsumedReadCapacityUnits", 40.0 * _FIVE_MINUTES, TableName="orders")
    _count(cloudwatch, now, "ConsumedWriteCapacityUnits", 6.0 * _FIVE_MINUTES, TableName="orders")
    _count(cloudwatch, now, "ConsumedWriteCapacityUnits", 90.0 * _FIVE_MINUTES, TableName=EVENTS)
    _count(cloudwatch, now, "ConsumedReadCapacityUnits", 15.0 * _FIVE_MINUTES, TableName=EVENTS,
           GlobalSecondaryIndexName=SLOW_INDEX)
    _count(cloudwatch, now, "WriteThrottleEvents", 7.0, TableName=EVENTS, GlobalSecondaryIndexName=SLOW_INDEX)
