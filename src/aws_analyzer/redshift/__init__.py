"""
redshift - Amazon Redshift: is my warehouse up, do queries wait, and what does it cost when nobody uses it?

Part of aws-analyzer: ``pip install aws-analyzer``. It's what the Redshift pages of ``aws-analyzer serve`` read through,
and has no notebook View: the pages are how to look at it, and RedshiftAnalyzer hands back the same as Python data.

Requirements: boto3 (required).

A warehouse is a provisioned cluster (nodes billed by the hour, used or not) or a Serverless workgroup (billed for what
its queries use). It only reads, and only from AWS's API: it never signs in to a database or runs SQL, which would need
a password and, on Serverless, cost money. `sql_questions` has the SQL to copy for what only the database knows.

Quick start
-----------
    core = RedshiftAnalyzer()                              # or RedshiftAnalyzer(region="eu-west-1")
    region = core.warehouses()                             # every cluster and Serverless workgroup
    core.add_usage(region.warehouses)                      # a week of their numbers, from CloudWatch

    facts = core.warehouse("cluster/orders-dw")            # or "serverless/analytics", an ARN, an endpoint
    overview = warehouse_overview(facts, core.prices)
    print(overview.standing.headline)
    for level, message in overview.findings:
        print(level, message)
"""

from __future__ import annotations

from .prices import NODE_TYPES, REDSHIFT_PRICES, NodeType
from .helpers import WarehouseRef, parse_warehouse_ref
from .models import (
    Advice, HourUse, QueryUse, RegionWarehouses, UsageLimit, Warehouse, WarehouseEvent, WarehouseFacts,
)
from .analysis import (
    CostPart, SqlQuestion, Standing, WarehouseNumbers, WarehouseOverview, failed_share, idle_share, is_reserved,
    monthly_cost, passing_checks, problem_rank, rpu_hours, sql_questions, standing, stored_gb, waiting_share,
    warehouse_cost, warehouse_findings, warehouse_overview,
)
from .analyzer import RedshiftAnalyzer

__all__ = [
    "NODE_TYPES", "REDSHIFT_PRICES", "Advice", "CostPart", "HourUse", "NodeType", "QueryUse", "RedshiftAnalyzer",
    "RegionWarehouses", "SqlQuestion", "Standing", "UsageLimit", "Warehouse", "WarehouseEvent", "WarehouseFacts",
    "WarehouseNumbers", "WarehouseOverview", "WarehouseRef", "failed_share", "idle_share", "is_reserved",
    "monthly_cost", "parse_warehouse_ref", "passing_checks", "problem_rank", "rpu_hours", "sql_questions", "standing",
    "stored_gb", "waiting_share", "warehouse_cost", "warehouse_findings", "warehouse_overview",
]
