"""
The pure analysis of a VPC: parsing what EC2 returns, where each subnet's internet traffic goes, what runs inside,
which security groups let the internet in, what it costs, the findings and the verdict. Nothing here calls AWS.
"""

from __future__ import annotations

from .parsing import (
    interface_owner, lambda_function_of, mark_own_interfaces, parse_endpoint, parse_flow_log, parse_interface, parse_internet_gateway,
    parse_nat_gateway, parse_route_table, parse_rule, parse_security_group, parse_subnet, parse_vpc,
)
from .routing import (
    STATE_WORDS, SubnetWay, default_route, gateway_services, nat_problems, nat_zones, nats_in_use, subnet_ways,
    table_for,
)
from .inside import Thing, kind_counts, things, things_in
from .security import OpenDoor, egress_https, open_doors, revoke_command, rule_words
from .cost import CostPart, monthly_total, nat_gb_a_month, nat_share, vpc_cost
from .findings import vpc_findings
from .overview import VpcNumbers, VpcOverview, VpcVerdict, passing_checks, vpc_numbers, vpc_overview, vpc_verdict
from .listing import VpcStatus, leading_warning, list_cost_note, problem_rank, vpc_status

__all__ = [
    "STATE_WORDS", "CostPart", "OpenDoor", "SubnetWay", "Thing", "VpcNumbers", "VpcOverview", "VpcStatus", "VpcVerdict",
    "default_route", "egress_https", "gateway_services", "interface_owner", "kind_counts", "leading_warning", "list_cost_note",
    "lambda_function_of", "mark_own_interfaces",
    "monthly_total", "nat_gb_a_month", "nat_problems", "nat_share", "nat_zones", "nats_in_use", "open_doors",
    "parse_endpoint", "parse_flow_log", "parse_interface", "parse_internet_gateway", "parse_nat_gateway",
    "parse_route_table", "parse_rule", "parse_security_group", "parse_subnet", "parse_vpc", "passing_checks", "problem_rank",
    "revoke_command", "rule_words", "subnet_ways", "table_for", "things", "things_in", "vpc_cost", "vpc_findings", "vpc_numbers",
    "vpc_overview", "vpc_status", "vpc_verdict",
]
