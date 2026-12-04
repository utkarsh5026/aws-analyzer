"""
The pure side of VPC reports, no AWS calls: parsing EC2's answers (parsing), what security groups and network ACLs
let through (firewall), which route a table picks (routing), the path a connection takes (reach), what it costs
(cost), what needs attention (findings) and the commands that fix it (commands).
"""

from __future__ import annotations

from .commands import (
    acl_entry_command, egress_command, gateway_endpoint_command, interface_endpoint_command, nat_route_command,
    revoke_ingress_command,
)
from .cost import network_costs, public_addresses
from .findings import exposure_findings, exposures, network_findings, reach_findings
from .firewall import Peer, acl_decides, groups_allow, rule_allows
from .parsing import (
    parse_acl, parse_address, parse_endpoint, parse_flow_log, parse_interface, parse_internet_gateway,
    parse_nat_gateway, parse_route_table, parse_security_group, parse_subnet, parse_vpc,
)
from .reach import path_from, reach_paths
from .routing import route_for

__all__ = [
    "Peer", "acl_decides", "acl_entry_command", "egress_command", "exposure_findings", "exposures",
    "gateway_endpoint_command", "groups_allow", "interface_endpoint_command", "nat_route_command", "network_costs",
    "network_findings", "parse_acl", "parse_address", "parse_endpoint", "parse_flow_log", "parse_interface",
    "parse_internet_gateway", "parse_nat_gateway", "parse_route_table", "parse_security_group", "parse_subnet",
    "parse_vpc", "path_from", "public_addresses", "reach_findings", "reach_paths", "revoke_ingress_command",
    "route_for", "rule_allows",
]
