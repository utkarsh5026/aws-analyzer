"""
The boto3 clients LambdaAnalyzer makes, one per AWS service it reads, each named in its own session.client call so
the project's read-only check can see which services the package uses.
"""

from __future__ import annotations

from typing import Any, Callable


def client_makers(session: Any, region: str | None, config: Any) -> dict[str, Callable[[], Any]]:
    """
    A maker per service name ('lambda', 'cloudwatch', 'logs', 'ec2', 'sqs', 'elbv2', 'apigateway', 'apigatewayv2',
    'compute-optimizer'), each making that service's client for `region` with the analyzer's retry `config`.
    """
    return {
        "lambda": lambda: session.client("lambda", region_name=region, config=config),
        "cloudwatch": lambda: session.client("cloudwatch", region_name=region, config=config),
        "logs": lambda: session.client("logs", region_name=region, config=config),
        "ec2": lambda: session.client("ec2", region_name=region, config=config),
        "sqs": lambda: session.client("sqs", region_name=region, config=config),
        "elbv2": lambda: session.client("elbv2", region_name=region, config=config),
        "apigateway": lambda: session.client("apigateway", region_name=region, config=config),
        "apigatewayv2": lambda: session.client("apigatewayv2", region_name=region, config=config),
        "compute-optimizer": lambda: session.client("compute-optimizer", region_name=region, config=config),
    }
