"""
vpc - Amazon VPC analysis for SageMaker / Jupyter notebooks and the browser tab: can my function or notebook reach
the internet, S3 or a database, what stops it, and what does the network cost?

Part of aws-analyzer: ``pip install aws-analyzer``, then ``from aws_analyzer import VPCView``.

Requirements: boto3 (required). IPython only for rich HTML output. All are preinstalled on SageMaker.

The package has two layers:

    VPCAnalyzer  Pure logic. Talks to EC2 (VPCs, subnets, route tables, gateways, endpoints, security groups, network
                 ACLs, interfaces, addresses), CloudWatch (what NAT gateways carried), Lambda and SageMaker (the
                 subnets a function or notebook uses), and returns plain Python data (dataclasses). Never prints.
    VPCView      Notebook UI. Calls VPCAnalyzer and renders readable cards and tables (HTML in Jupyter, plain text in
                 a terminal, and drawn by the page in aws-analyzer serve).

It reads only. reach() works a connection's path out from the security groups, network ACLs and route tables as EC2
describes them: it never sends a packet and never starts a Reachability Analyzer analysis (which makes resources).
Fixes are shown as the command to run.

Quick start
-----------
    net = VPCView()                              # or VPCView(VPCAnalyzer(region="eu-west-1"))
    net.help()                                   # every command
    net.overview()                               # every VPC: what it costs and what needs attention
    net.vpc_info("vpc-0abc")                     # one VPC: subnets, routes, gateways, endpoints, security groups
    net.reach("lambda:orders-etl", to="s3")      # can it connect, and if not, which step stops it
    net.reach("notebook:research", to="pypi.org")
    net.open_ports()                             # ports open to the whole internet

    core = net.core                              # the same analyzer, raw data
    network = core.network()
    core.reach("subnet-0abc", "10.0.3.4:5432").answer
"""

from __future__ import annotations

from .prices import VPC_PRICES
from .helpers import Destination, Ref, parse_destination, parse_ref, port_words
from .models import (
    AclEntry, Address, CostLine, Endpoint, Exposure, FlowLog, Interface, InternetGateway, NatGateway, NatTraffic,
    Network, NetworkAcl, Path, Reach, Route, RouteTable, SecurityGroup, SgRule, Source, Step, Subnet, Vpc,
)
from .analysis import (
    Peer, exposure_findings, exposures, network_costs, network_findings, reach_findings, reach_paths, route_for,
)
from .analysis.routing import SubnetExit, subnet_exit
from .analyzer import VPCAnalyzer
from .view import VPCView

__all__ = [
    "VPC_PRICES", "AclEntry", "Address", "CostLine", "Destination", "Endpoint", "Exposure", "FlowLog", "Interface",
    "InternetGateway", "NatGateway", "NatTraffic", "Network", "NetworkAcl", "Path", "Peer", "Reach", "Ref", "Route",
    "RouteTable", "SecurityGroup", "SgRule", "Source", "Step", "Subnet", "SubnetExit", "VPCAnalyzer", "VPCView",
    "Vpc", "exposure_findings", "exposures", "network_costs", "network_findings", "parse_destination", "parse_ref",
    "port_words", "reach_findings", "reach_paths", "route_for", "subnet_exit",
]
