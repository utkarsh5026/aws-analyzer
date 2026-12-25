"""
`agent-lab --demo`: a test on a made-up account in this process (the Lambda functions and S3 buckets of aws-analyzer's own
demo), where a scripted model writes the questions, answers them and marks them. Nothing reaches AWS or a model, and it
needs no key.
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


@contextlib.contextmanager
def demo_agent(pace: float = PACE_SECONDS) -> Iterator[AgentAnalyzer]:
    """
    An agent on the made-up account's functions and buckets, for as long as it's open. ImportError says what to install when
    moto isn't there.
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
        yield AgentAnalyzer(region=REGION, toolkits=list(FACT_READERS), chat_model=TrialModel(pace=pace),
                            lambda_clients=clients, remember_model=False, mcp=False)
