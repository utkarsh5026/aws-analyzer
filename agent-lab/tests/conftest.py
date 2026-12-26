"""
Fake AWS credentials and no real model or saved file, and the demo's Lambda functions, S3 buckets, Step
Functions state machines and APIs.
"""

from __future__ import annotations

import os

import pytest

FAKE_AWS = {"AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing", "AWS_SESSION_TOKEN": "testing",
            "AWS_DEFAULT_REGION": "us-east-1"}
KEPT_FILES = ("AWS_ANALYZER_MODEL_FILE", "AWS_ANALYZER_MCP", "AWS_ANALYZER_COMMANDS", "AWS_ANALYZER_HISTORY")
MODEL_SETTINGS = ("AWS_ANALYZER_AGENT_MODEL", "OPENAI_API_KEY", "OPENAI_BASE_URL", "ANTHROPIC_API_KEY",
                  "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT")

os.environ.update(FAKE_AWS)
os.environ.update(dict.fromkeys(KEPT_FILES, "off"))
for name in MODEL_SETTINGS:
    os.environ.pop(name, None)


@pytest.fixture
def seeded():
    """
    The demo's account, and what AgentAnalyzer() takes to read its Lambda functions (lambda_clients, and a chat_model
    to replace).
    """
    from moto import mock_aws

    from aws_analyzer.server.demo import _data

    with mock_aws():
        yield _data("demo").seed_agent()


@pytest.fixture
def buckets(seeded):
    """
    The demo's S3 buckets beside its functions.
    """
    from agent_lab.demo import seed_buckets
    from aws_analyzer.server.demo import _data, start_no_containers

    start_no_containers()
    seed_buckets(_data)
    return seeded


@pytest.fixture
def workflows(seeded):
    """
    What StepFunctionsAnalyzer() takes to read the demo's state machines (clients, lambda_core), beside its functions.
    """
    from aws_analyzer.server.demo import _data

    return _data("demo").seed_stepfunctions()


@pytest.fixture
def apis(seeded):
    """
    What APIGatewayAnalyzer() takes to read the demo's APIs (clients, lambda_core), beside its functions.
    """
    from aws_analyzer.server.demo import _data

    return _data("demo").seed_apigateway()


@pytest.fixture
def tables(seeded):
    """
    The demo's DynamoDB tables, beside its functions.
    """
    from agent_lab.demo_tables import seed_tables
    from aws_analyzer.server.demo import _data

    seed_tables(_data, "us-east-1")
    return seeded


@pytest.fixture
def knowledge_bases(seeded):
    """
    What BedrockKBAnalyzer() takes to read the demo's knowledge bases (client, clients), beside its functions.
    """
    from aws_analyzer.server.demo import _data

    return _data("demo").seed_bedrock_kb()
