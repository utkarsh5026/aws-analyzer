"""
What a bucket is connected to, as data: GET /api/s3/buckets/<bucket>/connections (its Connected to tab). The bucket's own
settings name the functions, queues, topics, rules and buckets; each function, queue and topic is then looked at with its
own service's analyzer, to say whether it's there and lets the bucket in. The map is pure, in s3/analysis/connections.py.
Nothing here writes to AWS: what would fix a connection is a command to copy.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from starlette.concurrency import run_in_threadpool

from .._kit.connections import ConnectionNode, ConnectionWire, ConnectionFact, Opening
from .._kit.errors import _aws_refusal, _error_code, _error_name
from .._kit.fmt import _duration, _utcnow
from ..s3.analysis.connections import (
    ELSEWHERE, LOCKED, MISSING, OK, REFUSED, S3_PRINCIPAL, BucketLinks, EventRule, TargetCheck, bucket_arn, bucket_map,
    notified_targets,
)
from .page_parts import PageFinding, page_findings, page_json
from .runner import ReportRunner

CHECKS_AT_ONCE = 8
_ACCOUNT_PART = 4
_GONE = {"ResourceNotFoundException", "AWS.SimpleQueueService.NonExistentQueue", "QueueDoesNotExist", "NotFound",
         "NotFoundException"}
_AWS_SNS_KEY = "alias/aws/sns"


@dataclass
class BucketConnections:
    """
    A bucket's map: see s3/analysis/connections.py's BucketMap.
    """

    bucket: str
    headline: str
    nodes: list[ConnectionNode]
    wires: list[ConnectionWire]
    findings: list[PageFinding]
    notes: list[str]
    read_at: datetime


def _without_qualifier(arn: str) -> str:
    return ":".join(arn.split(":")[:7])


class S3Connections:
    """
    Reads a bucket's settings on the runner's S3 analyzer, and each target on its own service's.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner

    def _function(self, arn: str, bucket: str) -> TargetCheck:
        from ..lambda_functions import parse_function_ref
        from ..messaging.analysis.policy import INVOKE_ACTION, allows, lambda_permission_command

        core = self.runner.core("lambda_functions")
        name, qualifier, region = parse_function_ref(arn)
        function = core.function(arn)
        facts = [ConnectionFact("Runs for at most", _duration(function.timeout))] if function.timeout else []
        target = name if region == core.region else _without_qualifier(arn)
        found = TargetCheck(OK, facts=facts, opens=[Opening("Open the function", "function", target)])
        policy = core.policy(name, region, qualifier=qualifier)
        if not allows(policy, service=S3_PRINCIPAL, action=INVOKE_ACTION, source_arn=bucket_arn(bucket)):
            command = lambda_permission_command(arn, service=S3_PRINCIPAL, source_arn=bucket_arn(bucket))
            options = f" --qualifier {qualifier}" if qualifier else ""
            found.state = REFUSED
            found.fix = (f"{command} --source-account {arn.split(':')[_ACCOUNT_PART]}{options}"
                         + (f" --region {region}" if region else ""))
        return found

    def _queue(self, arn: str, bucket: str) -> TargetCheck:
        from ..messaging.analysis.policy import (
            SEND_ACTION, allows, blocks_services, queue_policy_command, queue_policy_with, queue_statement,
        )

        core = self.runner.core("messaging")
        name = arn.rsplit(":", 1)[-1]
        queue = core.read_queue(core.client.get_queue_url(QueueName=name)["QueueUrl"])
        found = TargetCheck(OK, facts=[ConnectionFact("Waiting now", f"{queue.visible:,}")],
                            opens=[Opening("Open the queue", "queue", name)])
        if not allows(queue.policy, service=S3_PRINCIPAL, action=SEND_ACTION, source_arn=bucket_arn(bucket)):
            statement = queue_statement(arn, service=S3_PRINCIPAL, source_arn=bucket_arn(bucket))
            found.state = REFUSED
            found.fix = queue_policy_command(queue.url, queue_policy_with(queue.policy, statement))
        elif blocks_services(queue.kms_key):
            found.state = LOCKED
            found.fix = (f"aws sqs set-queue-attributes --queue-url {queue.url} --attributes "
                         '\'{"KmsMasterKeyId":"","SqsManagedSseEnabled":"true"}\'')
        return found

    def _topic(self, arn: str, bucket: str) -> TargetCheck:
        from ..messaging.analysis.policy import PUBLISH_ACTION, allows, topic_policy_command

        topic = self.runner.core("messaging").read_topic(arn)
        found = TargetCheck(OK, facts=[ConnectionFact("Subscribers", f"{len(topic.subscriptions):,}")],
                            opens=[Opening("Open the topic", "topic", topic.name)],
                            is_unheard=not topic.subscriptions)
        if not allows(topic.policy, service=S3_PRINCIPAL, action=PUBLISH_ACTION, source_arn=bucket_arn(bucket)):
            found.state = REFUSED
            found.fix = topic_policy_command(arn, topic.policy, service=S3_PRINCIPAL, source_arn=bucket_arn(bucket))
        elif topic.kms_key.lower().endswith(_AWS_SNS_KEY):
            found.state = LOCKED
        return found

    def _check(self, arn: str, kind: str, bucket: str) -> TargetCheck:
        """
        How a target stands. Lambda's analyzer reads any region; the queue and topic reads keep to the server's.
        """
        looks = {"Lambda function": self._function, "SQS queue": self._queue, "SNS topic": self._topic}
        is_messaging = kind != "Lambda function"
        if is_messaging and arn.split(":")[3] != self.runner.core("messaging").region:
            return TargetCheck(ELSEWHERE)
        try:
            return looks[kind](arn, bucket)
        except ClientError as exc:
            code = _error_code(exc)
            return TargetCheck(MISSING) if code in _GONE else TargetCheck(why=code)
        except BotoCoreError as exc:
            return TargetCheck(why=_error_name(exc))

    def _rules(self, links: BucketLinks) -> list[EventRule] | None:
        """
        The default event bus's rules, None when they can't be read (or are in a region this doesn't read).
        """
        from ..messaging.helpers import arn_name

        core = self.runner.core("messaging")
        if links.region != core.region:
            return None
        try:
            rules = core.rules(bus="default")
        except (ClientError, BotoCoreError):
            return None
        return [EventRule(rule.name, rule.pattern, rule.is_enabled, [arn_name(each.arn) for each in rule.targets])
                for rule in rules]

    def read(self, bucket: str) -> BucketConnections:
        """
        The bucket's map, its targets looked at side by side.
        """
        links = self.runner.core("s3").bucket_links(bucket)
        targets = {arn: sent[0].target for arn, sent in notified_targets(links.notifications).items()}
        has_bus = any(each.target == "EventBridge" for each in links.notifications)
        with ThreadPoolExecutor(max_workers=CHECKS_AT_ONCE) as pool:
            waiting = pool.submit(self._rules, links) if has_bus else None
            found = pool.map(lambda arn: self._check(arn, targets[arn], links.bucket), targets)
            checks = dict(zip(targets, found))
            rules = waiting.result() if waiting else []
        drawn = bucket_map(links, checks, rules)
        return BucketConnections(links.bucket, drawn.headline, drawn.nodes, drawn.wires, page_findings(drawn.findings),
                                 drawn.notes, _utcnow())


def add_s3_connections_route(app: FastAPI, connections: S3Connections, check_token: Callable[..., None]) -> None:
    """
    GET /api/s3/buckets/<bucket>/connections: 404 for a bucket that isn't there, 502 for another refusal.
    """

    @app.get("/api/s3/buckets/{bucket}/connections", dependencies=[Depends(check_token)])
    async def bucket_connections(bucket: str) -> dict[str, Any]:
        try:
            return page_json(await run_in_threadpool(connections.read, bucket))
        except ClientError as exc:
            if _error_code(exc) == "NoSuchBucket":
                raise HTTPException(status_code=404, detail=f"There's no bucket named {bucket}.") from exc
            raise HTTPException(status_code=502, detail=_aws_refusal(exc)) from exc
        except BotoCoreError as exc:
            raise HTTPException(status_code=502, detail=f"AWS couldn't be reached: {exc}") from exc
