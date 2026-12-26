"""
rds - Amazon RDS and Aurora: is my database full, slow or out of connections, and what does it cost?

Part of aws-analyzer: ``pip install aws-analyzer``. It's what the RDS pages of ``aws-analyzer serve`` read through, and
has no notebook View: the pages are how to look at it, and RDSAnalyzer hands back the same as Python data.

Requirements: boto3 (required).

A database is an RDS instance on its own, or a cluster (Aurora, or RDS's Multi-AZ cluster) with its instances. It only
reads, and only from AWS's API: it never signs in to a database or runs SQL. `sql_questions` has the SQL to copy for what
only the database knows.

Quick start
-----------
    core = RDSAnalyzer()                                   # or RDSAnalyzer(region="eu-west-1")
    region = core.databases()                              # every instance and cluster
    core.add_usage(region.databases)                       # a week of their numbers, from CloudWatch

    facts = core.database("instance/orders-db")            # or "cluster/checkout", an ARN, an endpoint
    overview = database_overview(facts, core.prices)
    print(overview.standing.headline)
    for limit in overview.limits:
        print(limit.label, f"{limit.share:.0%}", limit.says)

    core.load("instance/orders-db").queries                # the statements that keep it busy (Performance Insights)
"""

from __future__ import annotations

from .prices import FAMILIES, RDS_PRICES, Family
from .helpers import DatabaseRef, parse_database_ref
from .models import (
    Database, DatabaseEvent, DatabaseFacts, DatabaseLoad, HourUse, Maintenance, Member, QueryLoad, RegionDatabases,
    Storage, Support,
)
from .analysis import (
    CostPart, DatabaseOverview, Limit, LoadVerdict, SqlQuestion, Standing, connections_allowed, database_cost,
    database_findings, database_limits, database_overview, days_until_full, disk_growth, extended_cost, instances_cost,
    iops_allowed, is_never_used, is_past_support, load_verdict, member_limits, monthly_cost, passing_checks,
    problem_rank, sql_questions, standing, tightest, wait_words,
)
from .analyzer import RDSAnalyzer

__all__ = [
    "FAMILIES", "RDS_PRICES", "CostPart", "Database", "DatabaseEvent", "DatabaseFacts", "DatabaseLoad",
    "DatabaseOverview", "DatabaseRef", "Family", "HourUse", "Limit", "LoadVerdict", "Maintenance", "Member", "QueryLoad",
    "RDSAnalyzer", "RegionDatabases", "SqlQuestion", "Standing", "Storage", "Support", "connections_allowed",
    "database_cost", "database_findings", "database_limits", "database_overview", "days_until_full", "disk_growth",
    "extended_cost", "instances_cost", "iops_allowed", "is_never_used", "is_past_support", "load_verdict",
    "member_limits", "monthly_cost", "parse_database_ref", "passing_checks", "problem_rank", "sql_questions", "standing",
    "tightest", "wait_words",
]
