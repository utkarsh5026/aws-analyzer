"""
acme's log groups in moto, for the CloudWatch Logs tests, the demo and the web page's tests: a checkout API and the
payments worker behind it, whose lines share request IDs, a Postgres database, a nightly import that fails with a
traceback and a build, a day of lines each, and CloudWatch's numbers for what they were sent over the last week.
"""

from __future__ import annotations

import json
import threading
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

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


def _payments_lines(now: datetime) -> Iterable[Line]:
    for number in range(200):
        at = now - timedelta(minutes=3 + number * 6.8)
        yield at, f"INFO charge accepted for request {_request(number * 2)}"
        if number % 25 == 3:
            yield at, f"ERROR ConnectionResetError: provider closed the connection (request {_request(number)})"
    failed = now - timedelta(minutes=2 + 7 * 3.4) + timedelta(seconds=30)
    yield failed, f"ERROR provider answered 504 for request {FAILED_REQUEST}"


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


ETL = "/aws/lambda/orders-etl"
NEW_ERROR_AFTER = 20
"""
How many seconds keep_writing() runs before an error nobody has seen begins.
"""


def _second_of_lines(second: int, now: datetime) -> dict[str, list[Line]]:
    """
    What acme writes in one second of keep_writing(): a checkout and its payment, an old error now and then and, from
    NEW_ERROR_AFTER on, a new one.
    """
    request = str(uuid.uuid4())
    checkout = [_json(now, "INFO", "POST /checkout", requestId=request, cart_items=1 + second % 6)]
    payments = [(now, f"INFO charge accepted for request {request}")]
    if second > NEW_ERROR_AFTER and second % 7 == 0:
        checkout.append(_json(now, "ERROR", f"Inventory service refused item {second}", requestId=request, status=500))
    if second % 25 == 5:
        payments.append((now, f"ERROR ConnectionResetError: provider closed the connection (request {request})"))
    return {CHECKOUT: checkout, PAYMENTS: payments}


def _run_lines(began: datetime, second: int, number: int) -> list[Line]:
    """
    The lines a run of orders-etl writes `second` seconds after it began: it takes 7, and every third one fails.
    """
    request = str(uuid.uuid5(uuid.NAMESPACE_URL, f"acme/live/{began.isoformat()}"))
    now = began + timedelta(seconds=second)
    if second == 0:
        return [(now, f"START RequestId: {request} Version: 7"),
                (now, f"[INFO]\t{now:%Y-%m-%dT%H:%M:%S.000Z}\t{request}\treading s3://acme-raw/orders-{number}.csv")]
    if second != 7:
        return []
    failed = [(now, "[ERROR] TypeError: unsupported operand type(s) for +: 'int' and 'str'\nTraceback (most recent call "
                    "last):\n  File \"/var/task/app.py\", line 41, in handler\n    total = rows + skipped")]
    ended = [(now, f"END RequestId: {request}"),
             (now, f"REPORT RequestId: {request}\tDuration: 7012.40 ms\tBilled Duration: 7013 ms\tMemory Size: 512 MB\t"
                   f"Max Memory Used: {180 + number % 40} MB")]
    return (failed if number % 3 == 2 else []) + ended


def keep_writing(stop: threading.Event) -> None:
    """
    Writes new lines to acme's log groups every second until `stop` is set, for Live to follow: seed() first, and run
    it in a thread of the process whose moto is served.
    """
    logs = boto3.client("logs", region_name=REGION)
    for name in (CHECKOUT, PAYMENTS, ETL):
        logs.create_log_stream(logGroupName=name, logStreamName="live")
    began, second = datetime.now(timezone.utc), 0
    while not stop.wait(1):
        now = datetime.now(timezone.utc)
        written = _second_of_lines(second, now)
        if second % 9 == 0:
            began = now
        written[ETL] = _run_lines(began, second % 9, second // 9)
        for name, lines in written.items():
            events = [{"timestamp": int(at.timestamp() * 1000), "message": text} for at, text in lines]
            if events:
                logs.put_log_events(logGroupName=name, logStreamName="live", logEvents=events)
        second += 1
