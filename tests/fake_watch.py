"""
The last hour of acme's functions, queues and state machines for Watch, put in moto minute by minute beside what the other seeds made:
orders-etl failing since nine minutes ago with a KeyError, report-api answering as usual, an email-jobs queue
with a few messages waiting and image-resize-express running often. Used by the page's tests, its demo server and the guide's
screenshots.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any

import boto3
from moto.cloudwatch import cloudwatch_backends
from moto.core import DEFAULT_ACCOUNT_ID

from fake_stepfunctions import FakeRun, FakeStepFunctions, History, Try, lambda_error, machine_arn

REGION = "us-east-1"
FAILING_FOR = 9
MINUTES = 60
WAITING = 4
AHEAD_MINUTES = 240
FAILING_ON = 6


def _points(name: str, dimension: str, thing: str, now: datetime, values: list[float]) -> list[dict[str, Any]]:
    """
    A metric's values, the newest last, as PutMetricData takes them.
    """
    return [{"MetricName": name, "Dimensions": [{"Name": dimension, "Value": thing}], "Value": value,
             "Timestamp": now - timedelta(minutes=len(values) - 1 - place)} for place, value in enumerate(values)]


def _wave(middle: float, height: float, minutes: int = MINUTES) -> list[float]:
    return [round(middle + height * math.sin(minute / 5) + (minute * 7) % 3) for minute in range(minutes)]


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _forget_days(now: datetime) -> None:
    """
    Takes out of moto what the other seeds put in the last hour: a whole day's calls in one minute, which CloudWatch
    never shows.
    """
    since = now - timedelta(minutes=MINUTES)
    backend = cloudwatch_backends[DEFAULT_ACCOUNT_ID][REGION]
    backend.metric_data = [point for point in backend.metric_data if _aware(point.timestamp) < since]


def _log_errors(group: str, now: datetime) -> None:
    logs = boto3.client("logs", region_name=REGION)
    stream = f"{now:%Y/%m/%d}/[$LATEST]watch"
    logs.create_log_stream(logGroupName=group, logStreamName=stream)
    lines = [{"timestamp": int((now - timedelta(minutes=minute)).timestamp() * 1000),
              "message": "[ERROR] KeyError: 'customer_id'\nTraceback (most recent call last):\n"
                         "  File \"/var/task/etl.py\", line 41, in handler\n    row = order['customer_id']"}
             for minute in range(FAILING_FOR, 0, -1)]
    logs.put_log_events(logGroupName=group, logStreamName=stream, logEvents=lines)


def seed_minutes(now: datetime) -> None:
    """
    The hour before `now` for orders-etl, report-api, image-resize-express and the email-jobs queue.
    """
    _forget_days(now)
    cloudwatch = boto3.client("cloudwatch", region_name=REGION)
    calls = _wave(9, 3)
    failed = [round(count * 0.55) if place >= MINUTES - FAILING_FOR else 0 for place, count in enumerate(calls)]
    cloudwatch.put_metric_data(Namespace="AWS/Lambda", MetricData=[
        *_points("Invocations", "FunctionName", "orders-etl", now, calls),
        *_points("Errors", "FunctionName", "orders-etl", now, failed),
        *_points("Duration", "FunctionName", "orders-etl", now, _wave(4000, 900)),
        *_points("Invocations", "FunctionName", "report-api", now, _wave(24, 8)),
        *_points("Duration", "FunctionName", "report-api", now, _wave(320, 60))])
    waiting = [max(0, 240 - 4 * minute) for minute in range(MINUTES)]
    cloudwatch.put_metric_data(Namespace="AWS/SQS", MetricData=[
        *_points("ApproximateNumberOfMessagesVisible", "QueueName", "email-jobs", now, waiting),
        *_points("ApproximateAgeOfOldestMessage", "QueueName", "email-jobs", now, _wave(40, 20)),
        *_points("NumberOfMessagesSent", "QueueName", "email-jobs", now, _wave(9, 3))])
    cloudwatch.put_metric_data(Namespace="AWS/States", MetricData=_points(
        "ExecutionsSucceeded", "StateMachineArn", machine_arn("image-resize-express"), now, _wave(18, 6)))
    _log_errors("/aws/lambda/orders-etl", now)
    sqs = boto3.client("sqs", region_name=REGION)
    url = sqs.create_queue(QueueName="email-jobs")["QueueUrl"]
    for number in range(WAITING):
        sqs.send_message(QueueUrl=url, MessageBody=str(number))


def seed_ahead(now: datetime) -> None:
    """
    The AHEAD_MINUTES after `now`, for a demo that's left open: CloudWatch tells each minute once it has come.
    orders-etl fails for FAILING_ON more minutes, then works again.
    """
    end = now + timedelta(minutes=AHEAD_MINUTES)
    calls = _wave(9, 3, AHEAD_MINUTES)
    failed = [round(count * 0.55) if minute < FAILING_ON else 0 for minute, count in enumerate(calls)]
    cloudwatch = boto3.client("cloudwatch", region_name=REGION)
    cloudwatch.put_metric_data(Namespace="AWS/Lambda", MetricData=[
        *_points("Invocations", "FunctionName", "orders-etl", end, calls),
        *_points("Errors", "FunctionName", "orders-etl", end, failed),
        *_points("Duration", "FunctionName", "orders-etl", end, _wave(4000, 900, AHEAD_MINUTES)),
        *_points("Invocations", "FunctionName", "report-api", end, _wave(24, 8, AHEAD_MINUTES)),
        *_points("Duration", "FunctionName", "report-api", end, _wave(320, 60, AHEAD_MINUTES))])
    cloudwatch.put_metric_data(Namespace="AWS/States", MetricData=_points(
        "ExecutionsSucceeded", "StateMachineArn", machine_arn("image-resize-express"), end,
        _wave(18, 6, AHEAD_MINUTES)))


def fail_order_pipeline(states: FakeStepFunctions, now: datetime) -> None:
    """
    Ends one more order-pipeline execution, just now, at LoadOrders with a KeyError.
    """
    cause = lambda_error("KeyError", "'customer_id'", "8f5ce35b-0000-4000-8000-000000000471")
    history = History(now - timedelta(minutes=1)).lambda_task("LoadOrders", "orders-etl", [Try(5.1, "KeyError", cause)])
    boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace="AWS/States", MetricData=_points(
        "ExecutionsFailed", "StateMachineArn", machine_arn("order-pipeline"), now - timedelta(minutes=1), [1.0]))
    states.runs.append(FakeRun("order-pipeline", "ord-c471", "FAILED", history.failed("KeyError", cause)))
