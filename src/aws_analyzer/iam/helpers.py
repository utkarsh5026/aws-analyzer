"""
Reading what IAM writes: role names in every form they're copied in, policies' wildcards, and ARNs, service prefixes and
service principals in plain words.
"""

from __future__ import annotations

import json
import re
from typing import Any
from urllib.parse import unquote

ANYTHING = "*"
_ROLE_ARN = re.compile(r"^arn:aws[\w-]*:iam::\d*:role/(?:.*/)?([^/]+)$")
_SESSION_ARN = re.compile(r"^arn:aws[\w-]*:sts::\d*:assumed-role/([^/]+)(?:/.*)?$")
_ACTION = re.compile(r"^[a-z0-9-]+:[A-Za-z0-9]+$")
_ARN_PARTS = 6
_ARN_ACCOUNT = 4
_LONGEST_PATTERN = 2048
MOST_ACTIONS = 10

SERVICE_TITLES = {
    ANYTHING: "Every service", "s3": "S3", "dynamodb": "DynamoDB", "lambda": "Lambda", "logs": "CloudWatch Logs",
    "cloudwatch": "CloudWatch", "sqs": "SQS", "sns": "SNS", "events": "EventBridge", "states": "Step Functions",
    "iam": "IAM", "sts": "STS (becoming other roles)", "kms": "KMS keys", "secretsmanager": "Secrets Manager",
    "ssm": "Systems Manager", "ec2": "EC2", "ecs": "ECS", "ecr": "ECR images", "eks": "EKS", "rds": "RDS",
    "rds-data": "RDS Data API", "glue": "Glue", "athena": "Athena", "bedrock": "Bedrock",
    "bedrock-agentcore": "Bedrock AgentCore", "sagemaker": "SageMaker", "es": "OpenSearch",
    "aoss": "OpenSearch Serverless", "s3vectors": "S3 Vectors", "apigateway": "API Gateway",
    "execute-api": "API Gateway calls", "cloudformation": "CloudFormation", "cloudtrail": "CloudTrail",
    "cloudfront": "CloudFront", "elasticloadbalancing": "Load balancers", "autoscaling": "Auto Scaling",
    "application-autoscaling": "Application Auto Scaling", "xray": "X-Ray", "kinesis": "Kinesis",
    "firehose": "Data Firehose", "redshift": "Redshift", "redshift-data": "Redshift Data API",
    "lakeformation": "Lake Formation", "codebuild": "CodeBuild", "codepipeline": "CodePipeline",
    "ses": "SES email", "route53": "Route 53", "organizations": "Organizations", "scheduler": "EventBridge Scheduler",
    "s3-object-lambda": "S3 Object Lambda", "pricing": "Price List", "ce": "Cost Explorer", "tag": "Resource tags",
    "elasticfilesystem": "EFS", "elasticache": "ElastiCache", "batch": "Batch", "textract": "Textract",
}
PRINCIPAL_TITLES = {
    "lambda": "Lambda", "edgelambda": "Lambda@Edge", "ec2": "EC2 instances", "ecs-tasks": "ECS tasks", "ecs": "ECS",
    "glue": "Glue", "states": "Step Functions", "events": "EventBridge", "scheduler": "EventBridge Scheduler",
    "apigateway": "API Gateway", "sagemaker": "SageMaker", "bedrock": "Bedrock", "s3": "S3",
    "cloudformation": "CloudFormation", "codebuild": "CodeBuild", "codepipeline": "CodePipeline",
    "firehose": "Data Firehose", "batch": "Batch", "eks": "EKS", "pods.eks": "EKS pods",
    "cognito-identity": "Cognito", "ssm": "Systems Manager", "rds": "RDS", "monitoring.rds": "RDS monitoring",
    "vpc-flow-logs": "VPC flow logs", "backup": "AWS Backup", "redshift": "Redshift",
    "elasticmapreduce": "EMR", "dms": "Database Migration", "opensearchservice": "OpenSearch",
}


def as_list(value: Any) -> list[Any]:
    """
    'x' -> ['x'], None -> []: a policy writes one value without its list.
    """
    if value is None:
        return []
    return list(value) if isinstance(value, (list, tuple)) else [value]


def parse_document(value: Any) -> dict[str, Any]:
    """
    A policy as IAM returns it: a dict (boto3 has read it), or its JSON, URL-encoded or not.
    """
    if not isinstance(value, str):
        return value or {}
    text = value.strip()
    return json.loads(unquote(text) if text.startswith("%") else text) if text else {}


def parse_role_ref(text: str) -> str:
    """
    A role's name from its name, its ARN, or the ARN an error message gives for whoever is using it
    ('arn:aws:sts::1234:assumed-role/orders-etl/session').
    """
    ref = text.strip().strip("'\"")
    found = _ROLE_ARN.match(ref) or _SESSION_ARN.match(ref)
    if found:
        return found[1]
    if not ref or ref.startswith("arn:"):
        raise ValueError(f"{text!r} isn't a role: give its name ('orders-etl') or its ARN.")
    return ref.rstrip("/").rsplit("/", 1)[-1]


def account_of(arn: str) -> str:
    """
    The account in an ARN, '' when it has none.
    """
    parts = arn.split(":")
    return parts[_ARN_ACCOUNT] if len(parts) >= _ARN_PARTS else ""


def matches(pattern: str, value: str, *, any_case: bool = False) -> bool:
    """
    Whether a policy's pattern covers a value: * is any text and ? any character. Actions compare in any case.
    """
    if len(pattern) > _LONGEST_PATTERN:
        return False
    written = re.escape(pattern).replace(r"\*", ".*").replace(r"\?", ".")
    return re.fullmatch(written, value, re.IGNORECASE | re.DOTALL if any_case else re.DOTALL) is not None


def service_title(prefix: str) -> str:
    """
    's3' -> 'S3', 'secretsmanager' -> 'Secrets Manager'; one it doesn't know stays as it's written.
    """
    return SERVICE_TITLES.get(prefix, prefix)


def principal_title(principal: str) -> str:
    """
    'lambda.amazonaws.com' -> 'Lambda'; a regional or unknown one keeps its own name.
    """
    host = re.sub(r"\.amazonaws\.com(\.cn)?$", "", principal)
    return PRINCIPAL_TITLES.get(host) or PRINCIPAL_TITLES.get(host.split(".")[0], host)


def resource_words(arn: str) -> str:
    """
    A policy's resource in short: 'arn:aws:s3:::acme-raw/*' -> 'acme-raw/*', '*' -> 'everything'.
    """
    if arn == ANYTHING:
        return "everything"
    parts = arn.split(":", _ARN_PARTS - 1)
    return parts[-1] if len(parts) == _ARN_PARTS else arn


def parse_actions(text: str) -> list[str]:
    """
    The actions typed ('s3:GetObject, s3:PutObject'), each checked, since IAM's simulator takes whole names only.
    """
    actions = [part for part in re.split(r"[\s,]+", text.strip()) if part]
    if not actions:
        raise ValueError("Say what it should be able to do, as an action: s3:GetObject.")
    if len(actions) > MOST_ACTIONS:
        raise ValueError(f"That's {len(actions)} actions: ask about at most {MOST_ACTIONS} at once.")
    wrong = next((action for action in actions if not _ACTION.match(action)), None)
    if wrong:
        raise ValueError(f"{wrong!r} isn't an action: write one whole, like s3:GetObject, without a *.")
    return list(dict.fromkeys(actions))


def parse_resource(text: str) -> str:
    """
    What to try the action on, as an ARN: an ARN as it is, 's3://bucket/key' turned into one, nothing as '*'.
    """
    resource = text.strip().strip("'\"")
    if not resource or resource == ANYTHING or resource.startswith("arn:"):
        return resource or ANYTHING
    if resource.startswith("s3://"):
        return f"arn:aws:s3:::{resource[len('s3://'):].rstrip('/')}"
    raise ValueError(f"{resource!r} isn't an ARN: paste the thing's ARN, an s3:// path, or leave it empty for any.")
