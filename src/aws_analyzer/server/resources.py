"""
The things in an account the page searches, one service at a time: a service's functions, buckets, tables, state
machines, APIs, queues or topics, read with the cheap listing call its analyzer already makes (ListFunctions,
ListBuckets, ListTables, ListKnowledgeBases, ...), never every service at once. Each `Resource` names the command and arguments that open
it, so the page can open its report in a tab until it has a page of its own, and the facts that listing call already
returned (a function's runtime, memory and last change; a bucket's region), for the quick look beside the results.

A lister takes the service View's analyzer (`view.core`) and returns Resources; the runner keeps what one read for
NAMES_KEPT seconds, so searching again, or another tab searching, asks AWS nothing.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.fmt import _fmt_dt, human_size

NAMES_KEPT = 3600
_DESCRIPTION_CHARS = 140


@dataclass(frozen=True)
class Fact:
    """
    One thing the listing said about a resource, as the quick look shows it: 'Runtime' -> 'python3.12'.
    """

    label: str
    value: str


@dataclass(frozen=True)
class Resource:
    """
    One thing the page can find: what kind it is ('function', 'bucket', ...), its name, a short line about it, the
    command (with its arguments, as form texts) that opens its report, and the facts its listing call returned.
    """

    kind: str
    name: str
    detail: str
    command: str
    arguments: dict[str, str] = field(default_factory=dict)
    facts: list[Fact] = field(default_factory=list)


@dataclass(frozen=True)
class ResourceIndex:
    """
    What one service's listing read: its resources by name, when, how long it took, and whether it came from what the
    server kept (from_memory) rather than from AWS just now.
    """

    service: str
    resources: list[Resource]
    read_at: datetime
    seconds: float
    from_memory: bool = False


def _short_date(moment: datetime | None) -> str:
    return moment.strftime("%d %b %Y") if moment else ""


def _facts(*pairs: tuple[str, str]) -> list[Fact]:
    """
    The pairs with a value, as Facts: a listing that didn't say something leaves it out.
    """
    return [Fact(label, value) for label, value in pairs if value]


def _clipped(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= _DESCRIPTION_CHARS else f"{text[:_DESCRIPTION_CHARS - 1]}…"


def _function_detail(function: Any) -> str:
    runtime = function.runtime or "container image"
    return f"{runtime} · {function.memory} MB · timeout {function.timeout} s"


def _function_facts(function: Any) -> list[Fact]:
    package = human_size(function.code_size) if function.code_size else ""
    return _facts(
        ("Runtime", function.runtime or "container image"),
        ("Handler", function.handler or ""),
        ("Memory", f"{function.memory:,} MB"),
        ("Timeout", f"{function.timeout:,} s"),
        ("Architecture", function.architecture),
        ("Package", package),
        ("Layers", f"{len(function.layers):,}" if function.layers else ""),
        ("In a VPC", function.vpc_id or ""),
        ("Last changed", _short_date(function.last_modified)),
        ("State", function.state if function.state and function.state != "Active" else ""),
        ("Description", _clipped(function.description)),
    )


def lambda_resources(core: Any) -> list[Resource]:
    """
    The region's functions (ListFunctions), each opening function_info().
    """
    return [Resource("function", function.name, _function_detail(function), "function_info", {"name": function.name},
                     _function_facts(function)) for function in core.list_functions()]


def _bucket_detail(bucket: Any) -> str:
    made = _short_date(bucket.created)
    parts = [part for part in (bucket.region, f"made {made}" if made else "") if part]
    return " · ".join(parts)


def s3_resources(core: Any) -> list[Resource]:
    """
    Every bucket the credentials can see (ListBuckets, without looking up each one's region), each opening
    bucket_info().
    """
    return [Resource("bucket", bucket.name, _bucket_detail(bucket), "bucket_info", {"bucket": bucket.name},
                     _facts(("Region", bucket.region or ""), ("Made", _short_date(bucket.created)),
                            ("Address", f"s3://{bucket.name}/")))
            for bucket in core.list_buckets(with_region=False)]


def dynamodb_resources(core: Any) -> list[Resource]:
    """
    The region's tables (ListTables, names only), each opening table_info().
    """
    return [Resource("table", name, "DynamoDB table", "table_info", {"table": name})
            for name in core.list_table_names()]


def _workflow_detail(machine: dict[str, Any]) -> str:
    kind = str(machine.get("type", "STANDARD")).title()
    made = _short_date(machine.get("creationDate"))
    return f"{kind} workflow" + (f" · made {made}" if made else "")


def stepfunctions_resources(core: Any) -> list[Resource]:
    """
    The region's state machines (ListStateMachines), each opening state_machine().
    """
    return [Resource("state machine", machine["name"], _workflow_detail(machine), "state_machine",
                     {"name": machine["name"]},
                     _facts(("Type", str(machine.get("type", "STANDARD")).title()),
                            ("Made", _short_date(machine.get("creationDate"))),
                            ("ARN", str(machine.get("stateMachineArn", "")))))
            for machine in core.list_state_machines()]


def _api_facts(api: Any) -> list[Fact]:
    return _facts(("Kind", f"{api.kind} API"), ("ID", api.id), ("Endpoint type", api.endpoint_type),
                  ("Made", _short_date(api.created)), ("Description", _clipped(api.description)))


def apigateway_resources(core: Any) -> list[Resource]:
    """
    The region's REST, HTTP and WebSocket APIs (GetRestApis, GetApis), each opening api_info().
    """
    return [Resource("api", api.name, f"{api.kind} API · {api.id}", "api_info", {"name": api.name}, _api_facts(api))
            for api in core.list_apis()]


def _last_part(text: str, separator: str) -> str:
    return text.rstrip(separator).rsplit(separator, 1)[-1]


def messaging_resources(core: Any) -> list[Resource]:
    """
    The region's SQS queues (ListQueues) and SNS topics (ListTopics), each opening queue_info() or topic_info().
    """
    queues = [Resource("queue", _last_part(url, "/"), "SQS queue", "queue_info", {"name": _last_part(url, "/")},
                       _facts(("Kind", "FIFO queue" if url.endswith(".fifo") else "Standard queue"), ("URL", url)))
              for url in core.queue_urls()]
    topics = [Resource("topic", _last_part(arn, ":"), "SNS topic", "topic_info", {"name": _last_part(arn, ":")},
                       _facts(("Kind", "FIFO topic" if arn.endswith(".fifo") else "Standard topic"), ("ARN", arn)))
              for arn in core.topic_arns()]
    return queues + topics


def _kb_facts(kb: Any) -> list[Fact]:
    return _facts(("ID", kb.id), ("Status", kb.status.title() if kb.status else ""),
                  ("Updated", _short_date(kb.updated)), ("Description", _clipped(kb.description)))


def bedrock_kb_resources(core: Any) -> list[Resource]:
    """
    The region's knowledge bases (ListKnowledgeBases, without describing each), each opening kb_info().
    """
    return [Resource("knowledge base", kb.name or kb.id, f"Knowledge base · {kb.id}", "kb_info",
                     {"kb": kb.name or kb.id}, _kb_facts(kb))
            for kb in core.list_knowledge_bases(details=False)]


def vpc_resources(core: Any) -> list[Resource]:
    """
    The region's VPCs (DescribeVpcs, with their subnets, gateways and interfaces counted), each opening vpc_info().
    """
    found = []
    for summary in core.vpcs().vpcs:
        vpc = summary.vpc
        detail = f"VPC · {vpc.id}{' · default' if vpc.is_default else ''}"
        facts = _facts(("Range", vpc.cidr), ("Subnets", f"{summary.subnets} in {summary.zones} zones"),
                       ("NAT gateways", str(summary.nat_gateways)), ("Interfaces", str(summary.interfaces)))
        found.append(Resource("vpc", vpc.name or vpc.id, detail, "vpc_info", {"vpc": vpc.name or vpc.id}, facts))
    return found


def ecs_resources(core: Any) -> list[Resource]:
    """
    Every cluster's services (ListClusters, ListServices, names only), each opening its page.
    """
    return [Resource("ecs service", f"{ref.cluster}/{ref.service}", f"ECS service · in {ref.cluster}", "service",
                     {"name": f"{ref.cluster}/{ref.service}"}, _facts(("Cluster", ref.cluster)))
            for ref in core.service_names()]


def glue_resources(core: Any) -> list[Resource]:
    """
    The region's Glue jobs (ListJobs, names only), each opening its page.
    """
    return [Resource("glue job", name, "Glue job", "job", {"name": name}, []) for name in core.job_names()]


def rds_resources(core: Any) -> list[Resource]:
    """
    The region's RDS and Aurora databases (DescribeDBInstances, DescribeDBClusters), each opening its page.
    """
    return [Resource("rds database", database.name, f"{database.engine_title} · {database.size}", "database",
                     {"name": database.ref}, []) for database in core.database_names()]


def redshift_resources(core: Any) -> list[Resource]:
    """
    The region's Redshift clusters (DescribeClusters) and Serverless workgroups (ListWorkgroups), each opening its page.
    """
    words = {"cluster": "Redshift cluster", "serverless": "Redshift Serverless workgroup"}
    return [Resource("redshift warehouse", ref.name, words[ref.kind], "warehouse", {"name": f"{ref.kind}/{ref.name}"}, [])
            for ref in core.warehouse_names()]


def iam_resources(core: Any) -> list[Resource]:
    """
    The account's roles (ListRoles, none of their policies), each opening its page.
    """
    found = []
    for role in core.role_names():
        facts = _facts(("Path", role.path if role.path != "/" else ""),
                       ("Made", _fmt_dt(role.created) if role.created else ""), ("What it's for", role.description))
        found.append(Resource("iam role", role.name, "IAM role", "role", {"name": role.name}, facts))
    return found


def cloudwatch_logs_resources(core: Any) -> list[Resource]:
    """
    The region's log groups (DescribeLogGroups), each opening its lines on the Logs page.
    """
    found = []
    for group in core.groups().groups:
        kept = f"{group.retention_days} days" if group.retention_days else "for ever"
        facts = _facts(("From", group.kind.label), ("Keeps lines", kept), ("Stored", human_size(group.stored_bytes)))
        found.append(Resource("log group", group.name, f"Log group · {group.kind.label}", "lines",
                              {"groups": group.name}, facts))
    return found


def athena_resources(core: Any) -> list[Resource]:
    """
    The Glue Data Catalog's tables (GetDatabases, then GetTables per database), each opening table_info().
    """
    found = []
    for table in (table for database in core.databases() for table in database.tables):
        kind = "View" if table.is_view else "Table"
        facts = _facts(("Format", table.format), ("Partitioned by", ", ".join(key.name for key in table.partition_keys)),
                       ("Columns", str(len(table.columns))), ("Folder", table.location_uri))
        found.append(Resource("table", table.full_name, f"{kind}{f' · {table.format}' if table.format else ''}",
                              "table_info", {"table": table.full_name}, facts))
    return found


def opensearch_resources(core: Any) -> list[Resource]:
    """
    The region's Serverless collections (ListCollections) and domains (ListDomainNames), each opening indexes(). A kind
    this role can't list is left out, unless neither can be.
    """
    found: list[Resource] = []
    refused: list[Exception] = []
    try:
        found += [Resource("collection", each["name"], "Serverless collection", "indexes", {"target": each["name"]},
                           _facts(("Status", str(each.get("status", "")).capitalize()), ("ID", str(each.get("id", ""))),
                                  ("ARN", str(each.get("arn", "")))))
                  for each in core.collection_summaries()]
    except (ClientError, BotoCoreError) as exc:
        refused.append(exc)
    try:
        found += [Resource("domain", name, "OpenSearch domain", "indexes", {"target": name})
                  for name in core.domain_names()]
    except (ClientError, BotoCoreError) as exc:
        refused.append(exc)
    if len(refused) > 1:
        raise refused[0]
    return found


LISTERS: dict[str, Callable[[Any], list[Resource]]] = {
    "lambda_functions": lambda_resources,
    "s3": s3_resources,
    "dynamodb": dynamodb_resources,
    "stepfunctions": stepfunctions_resources,
    "apigateway": apigateway_resources,
    "messaging": messaging_resources,
    "bedrock_kb": bedrock_kb_resources,
    "vpc": vpc_resources,
    "cloudwatch_logs": cloudwatch_logs_resources,
    "ecs": ecs_resources,
    "iam": iam_resources,
    "glue": glue_resources,
    "rds": rds_resources,
    "redshift": redshift_resources,
    "opensearch": opensearch_resources,
    "athena": athena_resources,
}


def is_searchable(key: str) -> bool:
    """
    Whether the page can search a service's resources yet.
    """
    return key in LISTERS


def sorted_resources(resources: list[Resource]) -> list[Resource]:
    """
    Resources in the order the page lists them: by name, case aside, then by kind.
    """
    return sorted(resources, key=lambda resource: (resource.name.lower(), resource.kind))
