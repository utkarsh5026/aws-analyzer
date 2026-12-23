"""
Which service a log group belongs to, read from its name: AWS writes each service's logs under a prefix of its own
(/aws/lambda/orders-etl), so the prefix says what kind it is and the rest names the thing.
"""

from __future__ import annotations

from dataclasses import dataclass

OTHER_KIND = "other"
LAMBDA_KIND = "lambda"


@dataclass(frozen=True)
class GroupKind:
    """
    A kind of log group: its key, what the page calls it, and the prefixes its log groups' names start with.
    """

    key: str
    label: str
    prefixes: tuple[str, ...]


GROUP_KINDS = (
    GroupKind(LAMBDA_KIND, "Lambda", ("/aws/lambda/",)),
    GroupKind("apigateway", "API Gateway", ("API-Gateway-Execution-Logs_", "/aws/apigateway/", "/aws/http-api/",
                                            "/aws/api-gateway/")),
    GroupKind("stepfunctions", "Step Functions", ("/aws/vendedlogs/states/", "/aws/states/", "/aws/stepfunctions/")),
    GroupKind("sagemaker", "SageMaker", ("/aws/sagemaker/",)),
    GroupKind("ecs", "ECS", ("/aws/ecs/", "/ecs/", "/aws/fargate/")),
    GroupKind("eks", "EKS", ("/aws/eks/", "/aws/containerinsights/")),
    GroupKind("rds", "RDS", ("/aws/rds/",)),
    GroupKind("glue", "Glue", ("/aws-glue/", "/aws/glue/")),
    GroupKind("codebuild", "CodeBuild", ("/aws/codebuild/",)),
    GroupKind("batch", "Batch", ("/aws/batch/",)),
    GroupKind("bedrock", "Bedrock", ("/aws/bedrock/", "/aws/vendedlogs/bedrock/", "/aws/bedrock-agentcore/")),
    GroupKind("events", "EventBridge", ("/aws/events/", "/aws/vendedlogs/pipes/", "/aws/vendedlogs/events/")),
    GroupKind("opensearch", "OpenSearch", ("/aws/OpenSearchService/", "/aws/opensearch/", "/aws/aes/")),
)
OTHER = GroupKind(OTHER_KIND, "Your own", ())
KIND_BY_KEY = {kind.key: kind for kind in (*GROUP_KINDS, OTHER)}


def _prefix_of(name: str) -> tuple[GroupKind, str]:
    for kind in GROUP_KINDS:
        for prefix in kind.prefixes:
            if name.startswith(prefix):
                return kind, prefix
    return OTHER, ""


def group_kind(name: str) -> GroupKind:
    """
    The kind of log group a name belongs to: '/aws/lambda/orders-etl' -> Lambda; one no service made is 'Your own'.
    """
    return _prefix_of(name)[0]


def short_name(name: str) -> str:
    """
    A log group's name without its service's prefix: '/aws/lambda/orders-etl' -> 'orders-etl'.
    """
    return name[len(_prefix_of(name)[1]):] or name


def function_of(name: str) -> str:
    """
    The Lambda function whose log group this is ('' for any other log group).
    """
    return short_name(name) if group_kind(name).key == LAMBDA_KIND else ""
