"""
What a state calls, by name: the DynamoDB table, SQS queue, S3 bucket, Glue job ... read from the parameters its
definition gives the call, or from the ones an execution's history recorded (where a name taken from the input is
filled in), each with where it is and its AWS console page. Pure: nothing here asks AWS anything.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass, replace
from typing import Any
from urllib.parse import quote, urlsplit

from ..helpers import EXECUTION_ARN_RE, arn_region, console_home, console_url, lambda_name, loads, machine_name
from ..models import Callee, ExecutionDetail, StateDef, StateMachine, StepRun

_INTEGRATION_RE = re.compile(r"^arn:aws[\w-]*:states:[\w-]*:\d*:(?!activity:)")
_QUEUE_URL_RE = re.compile(r"^https://(?:sqs\.(?P<region>[\w-]+)|queue)\.amazonaws\.com[^/]*/(?P<account>\d+)/")
_API_HOST_RE = re.compile(r"^(?P<id>\w+)\.execute-api\.(?P<region>[\w-]+)\.")
_SECRET_SUFFIX_RE = re.compile(r"-\w{6}$")

_ARN_PARTS = 6
_EXPRESSION_START, _EXPRESSION_END = "{%", "%}"
_FROM_INPUT = ".$"

_SAME_SERVICE = {
    "sfn": "states", "eventbridge": "events", "sagemakerruntime": "sagemaker", "bedrockruntime": "bedrock",
    "bedrockagent": "bedrock", "bedrockagentruntime": "bedrock", "emr": "elasticmapreduce", "apigatewayv2": "apigateway",
    "opensearch": "es", "opensearchserverless": "aoss", "cloudwatchlogs": "logs", "athena": "athena", "sesv2": "ses",
}

_SERVICE_TITLES = {
    "lambda": "Lambda", "states": "Step Functions", "dynamodb": "DynamoDB", "sqs": "SQS", "sns": "SNS",
    "events": "EventBridge", "s3": "S3", "athena": "Athena", "glue": "Glue", "sagemaker": "SageMaker",
    "bedrock": "Bedrock", "apigateway": "API Gateway", "es": "OpenSearch", "aoss": "OpenSearch Serverless",
    "ec2": "EC2", "ecs": "ECS", "eks": "EKS", "batch": "Batch", "elasticmapreduce": "EMR", "codebuild": "CodeBuild",
    "databrew": "Glue DataBrew", "secretsmanager": "Secrets Manager", "ssm": "Systems Manager", "ses": "SES",
    "logs": "CloudWatch Logs", "cloudwatch": "CloudWatch", "http": "HTTP endpoint", "kms": "KMS",
    "emr-containers": "EMR on EKS", "emr-serverless": "EMR Serverless", "mediaconvert": "MediaConvert",
}

KIND_TITLES = {
    "function": "Lambda function", "state_machine": "State machine", "activity": "Activity",
    "table": "DynamoDB table", "queue": "SQS queue", "topic": "SNS topic", "bus": "EventBridge bus",
    "rule": "EventBridge rule", "bucket": "S3 bucket", "workgroup": "Athena workgroup", "job": "Glue job",
    "crawler": "Glue crawler", "database": "Glue database", "training_job": "Training job",
    "endpoint": "SageMaker endpoint", "pipeline": "SageMaker pipeline", "kb": "Knowledge base",
    "model": "Bedrock model", "api": "API Gateway API", "domain": "OpenSearch domain", "vpc": "VPC",
    "cluster": "ECS cluster", "job_queue": "Batch job queue", "emr_cluster": "EMR cluster",
    "eks_cluster": "EKS cluster", "project": "CodeBuild project", "secret": "Secret", "parameter": "SSM parameter",
    "log_group": "Log group", "http": "HTTP endpoint",
}


@dataclass(frozen=True)
class _Named:
    """
    Where a service's calls name a thing: its kind, the parameter's path ('Entries[].EventBusName'; '{}' at the end
    for the keys of an object), and what the action's name must hold for the parameter to mean that ('Crawler').
    """

    kind: str
    path: str
    action: str = ""


_NAMED_IN: dict[str, tuple[_Named, ...]] = {
    "lambda": (_Named("function", "FunctionName"),),
    "states": (_Named("state_machine", "StateMachineArn"),),
    "dynamodb": (_Named("table", "TableName"), _Named("table", "RequestItems{}"),
                 _Named("table", "TransactItems[].Put.TableName"), _Named("table", "TransactItems[].Update.TableName"),
                 _Named("table", "TransactItems[].Delete.TableName"), _Named("table", "TransactItems[].Get.TableName"),
                 _Named("table", "TransactItems[].ConditionCheck.TableName")),
    "sqs": (_Named("queue", "QueueUrl"), _Named("queue", "QueueName")),
    "sns": (_Named("topic", "TopicArn"),),
    "events": (_Named("bus", "Entries[].EventBusName"), _Named("rule", "Name", "Rule"), _Named("rule", "Rule")),
    "s3": (_Named("bucket", "Bucket"),),
    "athena": (_Named("workgroup", "WorkGroup"), _Named("database", "QueryExecutionContext.Database")),
    "glue": (_Named("job", "JobName"), _Named("crawler", "Name", "Crawler"), _Named("database", "DatabaseName"),
             _Named("database", "Name", "Database")),
    "sagemaker": (_Named("training_job", "TrainingJobName"), _Named("endpoint", "EndpointName"),
                  _Named("pipeline", "PipelineName")),
    "bedrock": (_Named("kb", "KnowledgeBaseId"),
                _Named("kb", "RetrieveAndGenerateConfiguration.KnowledgeBaseConfiguration.KnowledgeBaseId"),
                _Named("model", "ModelId")),
    "apigateway": (_Named("api", "ApiEndpoint"), _Named("api", "RestApiId"), _Named("api", "ApiId")),
    "es": (_Named("domain", "DomainName"),),
    "ec2": (_Named("vpc", "VpcId"),),
    "ecs": (_Named("cluster", "Cluster"),),
    "batch": (_Named("job_queue", "JobQueue"),),
    "elasticmapreduce": (_Named("emr_cluster", "ClusterId"), _Named("emr_cluster", "JobFlowId")),
    "eks": (_Named("eks_cluster", "ClusterName"),),
    "codebuild": (_Named("project", "ProjectName"),),
    "secretsmanager": (_Named("secret", "SecretId"),),
    "ssm": (_Named("parameter", "Name", "Parameter"),),
    "logs": (_Named("log_group", "LogGroupName"),),
    "http": (_Named("http", "ApiEndpoint"),),
}


def split_integration(resource: str) -> tuple[str, str]:
    """
    A Task's resource as (service, action): 'arn:aws:states:::aws-sdk:bedrockagent:startIngestionJob' ->
    ('bedrock', 'startIngestionJob'), 'arn:aws:states:::sqs:sendMessage.waitForTaskToken' and history's
    'sqs:sendMessage.waitForTaskToken' -> ('sqs', 'sendMessage'); ('', '') for anything else.
    """
    text = _INTEGRATION_RE.sub("", resource).removeprefix("aws-sdk:")
    service, _, action = text.partition(":")
    if not action or service == "arn":
        return "", ""
    return _SAME_SERVICE.get(service, service), action.split(".")[0].split(":")[0]


def service_title(service: str) -> str:
    """
    'dynamodb' -> 'DynamoDB'; a service this doesn't know keeps the name AWS's SDK gives it.
    """
    return _SERVICE_TITLES.get(service, service)


def _values_at(data: Any, path: str) -> Iterator[tuple[str, bool]]:
    """
    Each text at a parameter's path, and whether it's an expression worked out at run time ('TableName.$': '$.table',
    or JSONata's '{% ... %}') rather than the name itself.
    """
    if not isinstance(data, dict):
        return
    key, _, rest = path.partition(".")
    if key.endswith("{}"):
        items = data.get(key[:-2])
        yield from ((name, False) for name in items if not name.endswith(_FROM_INPUT)) if isinstance(items, dict) else ()
        return
    if key.endswith("[]"):
        items = data.get(key[:-2])
        for item in items if isinstance(items, list) else []:
            yield from _values_at(item, rest)
        return
    if rest:
        yield from _values_at(data.get(key), rest)
        return
    chosen = data.get(f"{key}{_FROM_INPUT}")
    if isinstance(chosen, str):
        yield chosen, True
    value = data.get(key)
    if isinstance(value, str) and value:
        yield _without_marks(value), is_expression(value)


def is_expression(value: str) -> bool:
    """
    Whether a parameter's value is a JSONata expression ('{% $states.input.table %}'), worked out at run time.
    """
    return value.strip().startswith(_EXPRESSION_START)


def _without_marks(value: str) -> str:
    if not is_expression(value):
        return value
    return value.strip().removeprefix(_EXPRESSION_START).removesuffix(_EXPRESSION_END).strip()


def _resource_of(value: str) -> str:
    """
    The thing's own name in an ARN ('...:table/orders/index/by_day' -> 'orders', '...:order-updates' ->
    'order-updates'), or the text as it is.
    """
    parts = value.split(":", _ARN_PARTS - 1)
    if parts[0] != "arn" or len(parts) < _ARN_PARTS:
        return value
    resource = parts[-1]
    return resource.split("/", 1)[1] if "/" in resource else resource.rsplit(":", 1)[-1]


def _dynamodb_table(value: str) -> str:
    return _resource_of(value).split("/")[0]


def _bucket_name(value: str) -> str:
    return value.rsplit(":::", 1)[-1].split("/")[0]


def _queue_name(value: str) -> str:
    return value.rstrip("/").rsplit("/", 1)[-1].rsplit(":", 1)[-1]


def _secret_name(value: str) -> str:
    return _SECRET_SUFFIX_RE.sub("", value.rsplit(":", 1)[-1]) if value.startswith("arn:") else value


def _host(value: str) -> str:
    return urlsplit(value if "//" in value else f"//{value}").netloc or value


_NAME_READERS: dict[str, Callable[[str], str]] = {
    "function": lambda_name, "state_machine": machine_name, "table": _dynamodb_table, "bucket": _bucket_name,
    "queue": _queue_name, "secret": _secret_name, "http": _host, "api": lambda value: _host(value).split(".")[0],
}


def _place_of(value: str) -> tuple[str, str]:
    """
    The (region, account) an ARN, a queue's URL or an API's address names, '' for what it doesn't.
    """
    if value.startswith("arn:"):
        parts = value.split(":")
        return arn_region(value) or "", parts[4] if len(parts) >= _ARN_PARTS else ""
    queue = _QUEUE_URL_RE.match(value)
    if queue:
        return queue["region"] or "", queue["account"]
    api = _API_HOST_RE.match(_host(value))
    return (api["region"], "") if api else ("", "")


def _named(service: str, action: str, kind: str, value: str) -> Callee:
    region, account = _place_of(value)
    name = _NAME_READERS.get(kind, _resource_of)(value)
    return Callee(service=service, kind=kind, title=KIND_TITLES[kind], action=action, name=name, reference=value,
                  region=region, account=account)


def _expected(service: str, action: str, kind: str, expression: str) -> Callee:
    return Callee(service=service, kind=kind, title=KIND_TITLES[kind], action=action, chosen_by=expression)


def callees_of(resource: str, parameters: Any) -> list[Callee]:
    """
    What a call reaches, from its resource and parameters: a Callee per thing it names (or says is chosen at run
    time), or one naming only the service when the parameters name nothing. [] for a state that calls nothing.
    """
    if ":activity:" in resource:
        return [_named("states", "", "activity", resource)]
    if resource.startswith("arn:") and ":lambda:" in resource and ":function:" in resource:
        return [_named("lambda", "invoke", "function", resource)]
    service, action = split_integration(resource)
    if not service:
        return []
    found = []
    for named in _NAMED_IN.get(service, ()):
        if named.action not in action:
            continue
        for value, is_chosen in _values_at(parameters, named.path):
            make = _expected if is_chosen else _named
            found.append(make(service, action, named.kind, value))
    return list(dict.fromkeys(found)) or [Callee(service=service, title=service_title(service), action=action)]


def state_callees(body: dict[str, Any]) -> list[Callee]:
    """
    What one state of a definition calls: its Task's resource, and for a Map the bucket it reads its items from
    (ItemReader) and the one it writes its results to (ResultWriter).
    """
    calls = [body, body.get("ItemReader"), body.get("ResultWriter")]
    found = [callee for call in calls if isinstance(call, dict)
             for callee in callees_of(str(call.get("Resource") or ""), call.get("Parameters") or call.get("Arguments"))]
    return list(dict.fromkeys(found))


def _started_execution(step: StepRun) -> str:
    """
    The ARN of the execution a startExecution step started, from what the call returned (or the failure it gave).
    """
    for attempt in reversed(step.attempts):
        for text in (attempt.output, attempt.cause):
            answer = loads(text) if text else None
            arn = answer.get("ExecutionArn") if isinstance(answer, dict) else None
            if isinstance(arn, str) and EXECUTION_ARN_RE.match(arn):
                return arn
    return ""


def step_callees(step: StepRun, state: StateDef | None) -> list[Callee]:
    """
    What a step of an execution called: the names the history recorded being sent, else what the state's definition
    says it calls. A state machine it started carries the execution it started.
    """
    recorded = callees_of(step.resource, loads(step.parameters)) if step.resource else []
    declared = list(state.calls) if state is not None else []
    found = recorded if any(callee.name for callee in recorded) else declared or recorded
    execution = _started_execution(step)
    return [replace(callee, execution=execution) if callee.kind == "state_machine" else callee for callee in found]


def _console_path(callee: Callee, region: str) -> str:
    """
    The rest of a thing's console address after the region's console ('' for a kind without a page of its own).
    """
    name = quote(callee.name, safe="")
    at = f"home?region={region}"
    paths = {
        "function": f"lambda/{at}#/functions/{name}",
        "table": f"dynamodbv2/{at}#table?name={name}",
        "topic": f"sns/v3/{at}#/topic/{callee.reference}",
        "queue": f"sqs/v3/{at}#/queues/{quote(callee.reference, safe='')}",
        "bus": f"events/{at}#/eventbus/{name}",
        "rule": f"events/{at}#/rules",
        "bucket": f"s3/buckets/{name}?region={region}",
        "workgroup": f"athena/{at}#/workgroups/details/{name}",
        "job": f"gluestudio/{at}#/editor/job/{name}/runs",
        "crawler": f"glue/{at}#/v2/data-catalog/crawlers/view/{name}",
        "database": f"glue/{at}#/v2/data-catalog/databases/view/{name}",
        "activity": f"states/{at}#/activities",
        "cluster": f"ecs/v2/clusters/{name}?region={region}",
        "job_queue": f"batch/{at}#queues",
        "emr_cluster": f"emr/{at}#/clusterDetails/{name}",
        "eks_cluster": f"eks/{at}#/clusters/{name}",
        "project": f"codesuite/codebuild/projects/{name}/history?region={region}",
        "secret": f"secretsmanager/secret?name={name}&region={region}",
        "parameter": f"systems-manager/parameters/{name}/description?region={region}",
        "log_group": f"cloudwatch/{at}#logsV2:log-groups/log-group/{quote(name, safe='')}",
        "vpc": f"vpcconsole/{at}#VpcDetails:VpcId={name}",
        "domain": f"aos/{at}#opensearch/domains/{name}",
    }
    return paths.get(callee.kind, "")


def _console(callee: Callee, region: str) -> str:
    if not callee.name or not region:
        return ""
    if callee.kind == "state_machine":
        return console_url(callee.reference)
    path = _console_path(callee, region)
    return f"{console_home(region)}/{path}" if path else ""


def located(callees: list[Callee], machine_arn: str) -> list[Callee]:
    """
    Callees as seen from the state machine: `elsewhere` says when one is in another region or account than it, and
    `console` is its AWS console page (none in another account, which this sign-in may not open).
    """
    home_region, home_account = _place_of(machine_arn)
    placed = []
    for callee in callees:
        if callee.account and home_account and callee.account != home_account:
            placed.append(replace(callee, elsewhere=f"account {callee.account}"))
            continue
        is_far = bool(callee.region and home_region and callee.region != home_region)
        placed.append(replace(callee, elsewhere=callee.region if is_far else "",
                              console=_console(callee, callee.region or home_region)))
    return placed


@dataclass
class MachineCallee:
    """
    One thing a state machine calls, once however many of its states do: the callee, what they do to it ('getItem',
    'updateItem') and the states.
    """

    callee: Callee
    actions: list[str]
    states: list[str]


def machine_callees(machine: StateMachine) -> list[MachineCallee]:
    """
    Everything the state machine calls, each once, in the order its states first call it.
    """
    found: dict[tuple[str, ...], MachineCallee] = {}
    for state in machine.states:
        for callee in located(state.calls, machine.arn):
            key = (callee.service, callee.kind, callee.name, callee.chosen_by, callee.elsewhere)
            kept = found.setdefault(key, MachineCallee(callee, [], []))
            if callee.action and callee.action not in kept.actions:
                kept.actions.append(callee.action)
            if state.name not in kept.states:
                kept.states.append(state.name)
    return list(found.values())


def execution_callees(detail: ExecutionDetail, step: StepRun) -> list[Callee]:
    """
    What a step called, located from the execution's state machine.
    """
    machine = detail.machine
    state = machine.state(step.name) if machine is not None else None
    return located(step_callees(step, state), machine.arn if machine is not None else detail.execution.arn)
