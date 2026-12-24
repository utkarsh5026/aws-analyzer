"""
acme's log groups in moto, for the CloudWatch Logs tests, the demo and the web page's tests: a checkout API and the
payments worker behind it, whose lines share request IDs (one failed order's payment goes by an ID of its own), a card
tokenizer that began to fail half an hour ago, a Postgres database, a nightly import that fails with a
traceback and a build, a day of lines each, and CloudWatch's numbers for what they were sent over the last week.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta

import boto3
from moto.core import DEFAULT_ACCOUNT_ID
from moto.logs.models import logs_backends

REGION = "us-east-1"
GB = 1024 ** 3
MB = 1024 ** 2
CHECKOUT, PAYMENTS, POSTGRES = "/ecs/checkout-api", "/ecs/payments-worker", "/aws/rds/instance/acme-prod/postgresql"
IMPORT, BUILD = "/acme/nightly-import", "/aws/codebuild/deploy-web"
LINES_PER_PUT = 5_000
FAILED_REQUEST = "5b0c9d1e-7a34-4f0e-9c55-0a1b2c3d4e5f"
FAILED_PAYMENT = "c71f2a60-3d18-4b7e-8a92-6e5d4c3b2a10"
NEW_ERRORS = 14

Line = tuple[datetime, str]


@dataclass
class Sent:
    """
    A log group's settings and size: what it keeps, for how many days (None: for ever), and the lines and bytes it's
    sent a day.
    """

    stored: int
    retention: int | None
    lines_a_day: float
    bytes_a_day: float


GROUPS = {
    CHECKOUT: Sent(212 * GB, None, 410_000, 1.9 * GB),
    PAYMENTS: Sent(38 * GB, None, 96_000, 310 * MB),
    POSTGRES: Sent(9 * GB, 90, 22_000, 60 * MB),
    IMPORT: Sent(700 * MB, None, 900, 2 * MB),
    BUILD: Sent(40 * MB, 14, 300, 1 * MB),
}


def _request(number: int) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"acme/checkout/{number}"))


def _json(moment: datetime, level: str, message: str, **fields: object) -> Line:
    return moment, json.dumps({"time": moment.isoformat(), "level": level, "message": message, **fields})


def _checkout_lines(now: datetime) -> Iterable[Line]:
    for number in range(400):
        at = now - timedelta(minutes=2 + number * 3.4)
        request = FAILED_REQUEST if number == 7 else _request(number)
        yield _json(at, "INFO", "POST /checkout", requestId=request, cart_items=1 + number % 6)
        if number % 14 == 7:
            yield _json(at + timedelta(seconds=30), "ERROR", f"Payment provider timed out after {30 + number % 3}.0 s",
                        requestId=request, path="/checkout", status=504)
        elif number % 9 == 4:
            yield _json(at + timedelta(seconds=2), "WARN", "Retrying payment, attempt 2", requestId=request)
        else:
            yield _json(at + timedelta(seconds=1), "INFO", "Order placed", requestId=request, status=200)


def tokenizer_error(vault: int) -> str:
    """
    The line the payments worker writes each time its card tokenizer fails, which began half an hour ago.
    """
    return f"ERROR TokenizerError: certificate expired for vault-{vault}.acme.internal"


def _payments_lines(now: datetime) -> Iterable[Line]:
    for number in range(200):
        at = now - timedelta(minutes=3 + number * 6.8)
        yield at, f"INFO charge accepted for request {_request(number * 2)}"
        if number % 25 == 3:
            yield at, f"ERROR ConnectionResetError: provider closed the connection (request {_request(number)})"
    began = now - timedelta(minutes=2 + 7 * 3.4)
    failed = began + timedelta(seconds=30)
    yield failed, f"ERROR provider answered 504 for request {FAILED_REQUEST}"
    yield _json(began + timedelta(milliseconds=240), "INFO", "Charging the card", correlation_id=FAILED_REQUEST,
                requestId=FAILED_PAYMENT, provider="cardlink")
    yield _json(began + timedelta(milliseconds=610), "WARN", "Provider is slow, waiting", requestId=FAILED_PAYMENT,
                provider="cardlink")
    for number in range(NEW_ERRORS):
        yield now - timedelta(minutes=1.5 + number * 2), tokenizer_error(number % 3)


def _postgres_lines(now: datetime) -> Iterable[Line]:
    for number in range(120):
        at = now - timedelta(minutes=5 + number * 11)
        yield at, f"{at:%Y-%m-%d %H:%M:%S} UTC:10.0.1.{number % 40}:app@acme:[{4000 + number}]:LOG:  checkpoint complete"
        if number % 40 == 6:
            yield at, (f"{at:%Y-%m-%d %H:%M:%S} UTC:10.0.1.9:app@acme:[{4000 + number}]:ERROR:  deadlock detected")


def _import_lines(now: datetime) -> Iterable[Line]:
    for number in range(3):
        at = now - timedelta(hours=5 + number * 8)
        yield at, f"INFO Starting import of suppliers-{number}.csv"
        yield at + timedelta(seconds=42), (
            'Traceback (most recent call last):\n  File "/app/import.py", line 88, in load\n    price = float(row["price"])'
            "\nValueError: could not convert string to float: 'N/A'")


def _build_lines(now: datetime) -> Iterable[Line]:
    for number, said in enumerate(("Entering phase BUILD", "npm run build", "Phase complete: BUILD State: SUCCEEDED")):
        at = now - timedelta(hours=2, seconds=-20 * number)
        yield at, f"[Container] {at:%Y/%m/%d %H:%M:%S} {said}"


_WRITERS = {CHECKOUT: _checkout_lines, PAYMENTS: _payments_lines, POSTGRES: _postgres_lines, IMPORT: _import_lines,
            BUILD: _build_lines}


def put_lines(group: str, stream: str, lines: Iterable[Line]) -> None:
    """
    Lines into a stream of a log group that's there, in time order as PutLogEvents wants them.
    """
    logs = boto3.client("logs", region_name=REGION)
    logs.create_log_stream(logGroupName=group, logStreamName=stream)
    events = [{"timestamp": int(at.timestamp() * 1000), "message": text} for at, text in sorted(lines)]
    for start in range(0, len(events), LINES_PER_PUT):
        logs.put_log_events(logGroupName=group, logStreamName=stream, logEvents=events[start:start + LINES_PER_PUT])


def _put_sent(now: datetime) -> None:
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    cloudwatch = boto3.client("cloudwatch", region_name=REGION)
    for name, sent in GROUPS.items():
        named = [{"Name": "LogGroupName", "Value": name}]
        data = [{"MetricName": metric, "Dimensions": named, "Timestamp": today - timedelta(days=day) if day else today,
                 "Value": amount * (0.85 + 0.05 * (day % 5))}
                for day in range(7) for metric, amount in (("IncomingLogEvents", sent.lines_a_day),
                                                           ("IncomingBytes", sent.bytes_a_day))]
        cloudwatch.put_metric_data(Namespace="AWS/Logs", MetricData=data)


def count_other_lines(now: datetime, lines_a_day: float = 4_000) -> None:
    """
    Gives every log group another seeder made (Lambda's, API Gateway's) a day of CloudWatch's IncomingLogEvents, so
    they count among the busy ones.
    """
    logs = boto3.client("logs", region_name=REGION)
    names = [group["logGroupName"] for page in logs.get_paginator("describe_log_groups").paginate()
             for group in page["logGroups"] if group["logGroupName"] not in GROUPS]
    cloudwatch = boto3.client("cloudwatch", region_name=REGION)
    for name in names:
        cloudwatch.put_metric_data(Namespace="AWS/Logs", MetricData=[
            {"MetricName": "IncomingLogEvents", "Dimensions": [{"Name": "LogGroupName", "Value": name}],
             "Timestamp": now.replace(hour=0, minute=0, second=0, microsecond=0), "Value": lines_a_day}])


def seed(now: datetime) -> None:
    """
    Makes the log groups, their lines and a week of their numbers in the moto mock that's running.
    """
    logs = boto3.client("logs", region_name=REGION)
    for name, sent in GROUPS.items():
        logs.create_log_group(logGroupName=name)
        if sent.retention:
            logs.put_retention_policy(logGroupName=name, retentionInDays=sent.retention)
        put_lines(name, f"{name.rsplit('/', 1)[-1]}/main", _WRITERS[name](now))
        kept = logs_backends[DEFAULT_ACCOUNT_ID][REGION].groups[name]
        next(iter(kept.streams.values())).stored_bytes = sent.stored
    _put_sent(now)
