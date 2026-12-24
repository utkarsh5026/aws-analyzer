"""
ECS's and CloudWatch's answers turned into the models, pure. An environment variable's value is never kept: only its
name.
"""

from __future__ import annotations

from typing import Any

from ..helpers import last_part
from ..models import (
    EC2, FARGATE, FARGATE_SPOT, ContainerDef, Deployment, EcsService, EcsTask, ServiceEvent, TaskContainer,
    TaskDefinition,
)


def _to_int(value: Any) -> int | None:
    return int(value) if value not in (None, "", 0, "0") else None


def _launch_of(raw: dict[str, Any]) -> str:
    """
    What a service's tasks run on: its launch type, else what its main capacity provider is (one of your own is EC2).
    """
    strategy = raw.get("capacityProviderStrategy") or []
    if not strategy:
        return raw.get("launchType") or EC2
    provider = max(strategy, key=lambda each: (each.get("weight") or 0, each.get("base") or 0))["capacityProvider"]
    return provider if provider in (FARGATE, FARGATE_SPOT) else EC2


def _parse_container(raw: dict[str, Any]) -> ContainerDef:
    logs = raw.get("logConfiguration") or {}
    options = logs.get("options") or {}
    return ContainerDef(
        name=raw.get("name", ""), image=raw.get("image", ""), essential=raw.get("essential", True),
        cpu=_to_int(raw.get("cpu")), memory=_to_int(raw.get("memory") or raw.get("memoryReservation")),
        log_driver=logs.get("logDriver", ""), log_group=options.get("awslogs-group", ""),
        log_prefix=options.get("awslogs-stream-prefix", ""), log_region=options.get("awslogs-region", ""),
        has_health_check=bool(raw.get("healthCheck")),
        ports=[port["containerPort"] for port in raw.get("portMappings") or [] if port.get("containerPort")],
        env_names=sorted(each["name"] for each in raw.get("environment") or [] if each.get("name")),
        secret_names=sorted(each["name"] for each in raw.get("secrets") or [] if each.get("name")),
    )


def parse_definition(raw: dict[str, Any]) -> TaskDefinition:
    """
    DescribeTaskDefinition's taskDefinition.
    """
    platform = raw.get("runtimePlatform") or {}
    return TaskDefinition(
        arn=raw["taskDefinitionArn"], family=raw.get("family", ""), revision=raw.get("revision", 0),
        cpu=_to_int(raw.get("cpu")), memory=_to_int(raw.get("memory")),
        arch=platform.get("cpuArchitecture") or "X86_64", system=platform.get("operatingSystemFamily") or "LINUX",
        containers=[_parse_container(each) for each in raw.get("containerDefinitions") or []],
        task_role=last_part(raw.get("taskRoleArn") or ""), execution_role=last_part(raw.get("executionRoleArn") or ""),
        storage_gb=(raw.get("ephemeralStorage") or {}).get("sizeInGiB", 0), network_mode=raw.get("networkMode") or "",
    )


def _parse_deployment(raw: dict[str, Any]) -> Deployment:
    return Deployment(
        id=raw.get("id", ""), status=raw.get("status", ""), definition=raw.get("taskDefinition", ""),
        desired=raw.get("desiredCount", 0), running=raw.get("runningCount", 0), pending=raw.get("pendingCount", 0),
        failed=raw.get("failedTasks", 0), rollout=raw.get("rolloutState", ""),
        reason=raw.get("rolloutStateReason", ""), created=raw.get("createdAt"), updated=raw.get("updatedAt"),
    )


def parse_service(raw: dict[str, Any]) -> EcsService:
    """
    One of DescribeServices' services.
    """
    settings = raw.get("deploymentConfiguration") or {}
    breaker = settings.get("deploymentCircuitBreaker") or {}
    network = (raw.get("networkConfiguration") or {}).get("awsvpcConfiguration") or {}
    events = [ServiceEvent(each["id"], each["createdAt"], each["message"]) for each in raw.get("events") or []]
    return EcsService(
        name=raw["serviceName"], cluster=last_part(raw.get("clusterArn", "")), arn=raw.get("serviceArn", ""),
        status=raw.get("status", ""), desired=raw.get("desiredCount", 0), running=raw.get("runningCount", 0),
        pending=raw.get("pendingCount", 0), launch=_launch_of(raw), definition=raw.get("taskDefinition", ""),
        is_daemon=raw.get("schedulingStrategy") == "DAEMON", created=raw.get("createdAt"),
        deployments=[_parse_deployment(each) for each in raw.get("deployments") or []],
        events=sorted(events, key=lambda event: event.time, reverse=True),
        has_circuit_breaker=bool(breaker.get("enable")), rolls_back=bool(breaker.get("rollback")),
        controller=(raw.get("deploymentController") or {}).get("type", "ECS"),
        target_groups=len(raw.get("loadBalancers") or []), subnets=network.get("subnets") or [],
        security_groups=network.get("securityGroups") or [],
        has_public_ip=network.get("assignPublicIp") == "ENABLED",
    )


def _parse_task_container(raw: dict[str, Any]) -> TaskContainer:
    return TaskContainer(name=raw.get("name", ""), status=raw.get("lastStatus", ""), exit_code=raw.get("exitCode"),
                         reason=raw.get("reason", ""), health=raw.get("healthStatus", ""))


def parse_task(raw: dict[str, Any]) -> EcsTask:
    """
    One of DescribeTasks' tasks.
    """
    provider = raw.get("capacityProviderName") or ""
    return EcsTask(
        id=last_part(raw["taskArn"]), arn=raw["taskArn"], cluster=last_part(raw.get("clusterArn", "")),
        group=raw.get("group", ""), definition=raw.get("taskDefinitionArn", ""), status=raw.get("lastStatus", ""),
        desired_status=raw.get("desiredStatus", ""), health=raw.get("healthStatus", ""),
        launch=provider if provider in (FARGATE, FARGATE_SPOT) else raw.get("launchType", ""),
        cpu=_to_int(raw.get("cpu")), memory=_to_int(raw.get("memory")), zone=raw.get("availabilityZone", ""),
        created=raw.get("createdAt"), started=raw.get("startedAt"), stopped=raw.get("stoppedAt"),
        stop_code=raw.get("stopCode", ""), stop_reason=raw.get("stoppedReason", ""),
        containers=[_parse_task_container(each) for each in raw.get("containers") or []],
    )
