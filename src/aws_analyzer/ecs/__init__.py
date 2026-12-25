"""
ecs - Amazon ECS: is my service up, and if it isn't, why do its tasks keep stopping?

Part of aws-analyzer: ``pip install aws-analyzer``. It's what the ECS pages of ``aws-analyzer serve`` read through, and
has no notebook View: the pages are how to look at it, and ECSAnalyzer hands back the same as Python data.

Requirements: boto3 (required).

It only reads: nothing starts, stops or changes a service or a task. ECS remembers a stopped task for about an hour and a
service's last 100 events, so that's how far back "why did it stop" goes. An environment variable's name is kept, its
value never is.

Quick start
-----------
    core = ECSAnalyzer()                                   # or ECSAnalyzer(region="eu-west-1")
    region = core.services()                               # every service in every cluster, and tasks run on their own
    core.add_usage(region.services)                        # a week of their CPU and memory

    facts = core.service("prod/checkout-api")
    overview = service_overview(facts, core.prices)
    print(overview.verdict.headline)
    for group in failing_stops(facts.stopped):             # the tasks that failed, by why
        print(group.count, group.stop.title, group.stop.fix)
    log = core.task_log("prod", facts.stopped[0].id)       # the last lines it wrote
"""

from __future__ import annotations

from .prices import ECS_PRICES, FARGATE_SIZES
from .helpers import ServiceRef, looks_secret, parse_service_ref
from .models import (
    ContainerDef, Deployment, EcsService, EcsTask, RegionServices, ServiceEvent, ServiceFacts, TaskContainer,
    TaskDefinition, TaskLog, UsagePoint,
)
from .analysis import (
    CPU_HIGH, MEMORY_HIGH, CostPart, EventLine, ServiceNumbers, ServiceOverview, ServiceStatus, SmallerSize, Stop,
    StopGroup, Verdict, event_lines, explain_stop, failed_deployment, failing_stops, is_rolling_out, is_short_of_room,
    lone_task_rank, monthly_cost, problem_rank, service_cost, service_findings, service_overview, service_status,
    smaller_size, stop_groups,
)
from .analyzer import ECSAnalyzer

__all__ = [
    "CPU_HIGH", "ECS_PRICES", "FARGATE_SIZES", "MEMORY_HIGH", "ContainerDef", "CostPart", "Deployment", "ECSAnalyzer", "EcsService", "EcsTask",
    "EventLine", "RegionServices", "ServiceEvent", "ServiceFacts", "ServiceNumbers", "ServiceOverview", "ServiceRef",
    "ServiceStatus", "SmallerSize", "Stop", "StopGroup", "TaskContainer", "TaskDefinition", "TaskLog", "UsagePoint",
    "Verdict", "event_lines", "explain_stop", "failed_deployment", "failing_stops",
    "is_rolling_out", "is_short_of_room", "lone_task_rank", "looks_secret", "monthly_cost",
    "parse_service_ref", "problem_rank", "service_cost", "service_findings", "service_overview", "service_status",
    "smaller_size", "stop_groups",
]
