"""
`agent-lab --demo`: a test on a made-up account in this process (the Lambda functions, S3 buckets, Step Functions state
machines, APIs, DynamoDB tables and Bedrock knowledge bases of aws-analyzer's own demo), where a scripted model writes the
questions, answers them and marks them. Nothing reaches AWS or a model, and it needs no key.
"""

from __future__ import annotations

import contextlib
import warnings
from collections import Counter
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from functools import partial
from typing import Any

from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.agent.toolkits import APIGatewayToolkit, BedrockKBToolkit, StepFunctionsToolkit

from .demo_tables import seed_tables
from .scripted_model import TrialModel
from .trials import FACT_READERS

PACE_SECONDS = 1.2
REGION = "us-east-1"
SENDER, RECEIVER = "demo-lake", "orders-etl"
METRIC_NAMES = {"STANDARD": "StandardStorage", "STANDARD_IA": "StandardIAStorage", "GLACIER": "GlacierStorage",
                "GLACIER_IR": "GlacierInstantRetrievalStorage", "DEEP_ARCHIVE": "DeepArchiveStorage"}


def _size_like_cloudwatch(bucket: Any) -> None:
    """
    Makes CloudWatch's daily sizes of a bucket add up to its files, every version counted: moto's own miss most of them.
    """
    import boto3

    sizes: Counter[str] = Counter()
    for key in bucket.keys.values():
        for version in bucket.keys.getlist(key.name):
            sizes[getattr(version, "storage_class", None) or "STANDARD"] += getattr(version, "contentsize", None) or 0
    bucket.keys.item_size = partial(int, sizes.pop("STANDARD", 0))
    for storage_class, size in sizes.items():
        boto3.client("cloudwatch", region_name=REGION).put_metric_data(Namespace="AWS/S3", MetricData=[
            {"MetricName": "BucketSizeBytes", "Value": float(size), "Unit": "Bytes",
             "Timestamp": datetime.now(timezone.utc) - timedelta(hours=6),
             "Dimensions": [{"Name": "StorageType", "Value": METRIC_NAMES[storage_class]},
                            {"Name": "BucketName", "Value": bucket.name}]}])


def seed_buckets(data: Any) -> None:
    """
    The demo's buckets in the moto mock that's running, one of them sending its new files to a function. `data` finds a
    seed's module by name, as aws-analyzer's own demo does.
    """
    import boto3
    from moto.core.models import DEFAULT_ACCOUNT_ID
    from moto.s3.models import s3_backends

    data("demo").seed_s3()
    data("fake_s3_lake").seed(datetime.now(timezone.utc).replace(tzinfo=None))
    for bucket in s3_backends[DEFAULT_ACCOUNT_ID]["aws"].buckets.values():
        _size_like_cloudwatch(bucket)
    function = f"arn:aws:lambda:{REGION}:{DEFAULT_ACCOUNT_ID}:function:{RECEIVER}"
    rules = [{"Name": "prefix", "Value": "raw/events/"}, {"Name": "suffix", "Value": ".json.gz"}]
    boto3.client("s3", region_name=REGION).put_bucket_notification_configuration(
        Bucket=SENDER, NotificationConfiguration={"LambdaFunctionConfigurations": [
            {"LambdaFunctionArn": function, "Events": ["s3:ObjectCreated:*"], "Filter": {"Key": {"FilterRules": rules}}}]})


class DemoWorkflows(StepFunctionsToolkit):
    """
    The Step Functions tools on the demo's state machines. Each copy of the agent makes an analyzer of its own, so what
    to make it from (`seeded`: seed_stepfunctions()'s fake clients) stays on the toolkit.
    """

    def __init__(self, seeded: dict[str, Any]):
        super().__init__()
        self._seeded = seeded

    def make_analyzer(self, session: Any) -> Any:
        from aws_analyzer.stepfunctions import StepFunctionsAnalyzer

        return StepFunctionsAnalyzer(session, region=REGION, **self._seeded)


class DemoApis(APIGatewayToolkit):
    """
    The API Gateway tools on the demo's APIs, whose numbers moto doesn't keep: `seeded` is seed_apigateway()'s fake
    CloudWatch and the analyzer that reads the Lambda runs behind a call, kept as DemoWorkflows keeps its own.
    """

    def __init__(self, seeded: dict[str, Any]):
        super().__init__()
        self._seeded = seeded

    def make_analyzer(self, session: Any) -> Any:
        from aws_analyzer.apigateway import APIGatewayAnalyzer

        return APIGatewayAnalyzer(session, region=REGION, **self._seeded)


class DemoKnowledgeBases(BedrockKBToolkit):
    """
    The Bedrock knowledge base tools on the demo's, which moto doesn't have: `seeded` is seed_bedrock_kb()'s fake clients,
    kept as DemoWorkflows keeps its own.
    """

    def __init__(self, seeded: dict[str, Any]):
        super().__init__()
        self._seeded = seeded

    def make_analyzer(self, session: Any) -> Any:
        from aws_analyzer.bedrock_kb import BedrockKBAnalyzer

        return BedrockKBAnalyzer(session, region=REGION, **self._seeded)


def toolkits_on(workflows: dict[str, Any], apis: dict[str, Any], knowledge_bases: dict[str, Any]) -> list[Any]:
    """
    A toolkit per service the lab tests; the ones moto can't play are on what the demo seeded for them.
    """
    seeded = {DemoWorkflows.name: DemoWorkflows(workflows), DemoApis.name: DemoApis(apis),
              DemoKnowledgeBases.name: DemoKnowledgeBases(knowledge_bases)}
    return [seeded.get(name, name) for name in FACT_READERS]


@contextlib.contextmanager
def demo_agent(pace: float = PACE_SECONDS) -> Iterator[AgentAnalyzer]:
    """
    An agent on the made-up account's functions, buckets, state machines, APIs, tables and knowledge bases, for
    as long as it's open. ImportError says what to install when moto isn't there.
    """
    try:
        from moto import mock_aws
    except ImportError as exc:
        raise ImportError('The demo\'s made-up account needs moto, a fake AWS: pip install "aws-analyzer[demo]"') from exc
    from aws_analyzer.server import demo

    demo.leave_aws_behind()
    demo.refuse_aws()
    demo.start_no_containers()
    with warnings.catch_warnings(), mock_aws():
        warnings.simplefilter("ignore")
        clients = demo._data("demo").seed_lambda_functions()["clients"]
        seed_buckets(demo._data)
        workflows = demo._data("demo").seed_stepfunctions()
        apis = demo._data("demo").seed_apigateway()
        seed_tables(demo._data, REGION)
        knowledge_bases = demo._data("demo").seed_bedrock_kb()
        yield AgentAnalyzer(region=REGION, toolkits=toolkits_on(workflows, apis, knowledge_bases),
                            chat_model=TrialModel(pace=pace), lambda_clients=clients, remember_model=False, mcp=False)
