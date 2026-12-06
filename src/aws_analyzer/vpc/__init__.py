"""
vpc - Amazon VPC analysis for SageMaker / Jupyter notebooks: can what runs in my VPC get out, and what does it cost?

Part of aws-analyzer: ``pip install aws-analyzer``, then ``from aws_analyzer import VPCView``.

Requirements: boto3 (required). IPython only for rich HTML output. Both are preinstalled on SageMaker.

The package has two layers:

    VPCAnalyzer  Pure logic. Talks to EC2 (Describe calls only) and CloudWatch (what the NAT gateways carried), and
                 returns plain Python data (dataclasses). Never prints.
    VPCView      Notebook UI. Calls VPCAnalyzer and renders a verdict, cards and tables (HTML in Jupyter, plain text in
                 a terminal).

It reads only. A Lambda function in a VPC never gets a public address, so a subnet routed straight to an internet
gateway, or to a NAT gateway that's gone, makes its calls wait until they time out: vpc_info() finds those subnets
and shows the commands that fix them, to copy.

Quick start
-----------
    net = VPCView()                            # or VPCView(VPCAnalyzer(region="eu-west-1"))
    net.help()                                 # every command
    net.vpcs()                                 # every VPC in the region and what runs in each
    net.vpc_info("acme-prod")                  # can it get out, what to fix, where each subnet's traffic goes, cost
    net.subnets("acme-prod")                   # free addresses and way out, subnet by subnet
    net.security_groups("acme-prod")           # what each group lets in, and the rules open to the internet

    core = net.core                            # the same analyzer, raw data
    facts = core.read("acme-prod")
    overview = vpc_overview(facts, core.prices)
"""

from __future__ import annotations

from .prices import VPC_PRICES
from .helpers import VpcRef, parse_vpc_ref, subnet_size
from .models import (
    DayBytes, Endpoint, FlowLog, Interface, InternetGateway, NatGateway, Route, RouteTable, Rule, SecurityGroup, Subnet,
    Vpc, VpcFacts, VpcList, VpcSummary,
)
from .analysis import (
    CostPart, OpenDoor, SubnetWay, Thing, VpcNumbers, VpcOverview, VpcVerdict, nat_problems, open_doors,
    passing_checks, subnet_ways, things, vpc_cost, vpc_findings, vpc_overview, vpc_verdict,
)
from .analyzer import VPCAnalyzer
from .view import VPCView

__all__ = [
    "VPC_PRICES", "CostPart", "DayBytes", "Endpoint", "FlowLog", "Interface", "InternetGateway", "NatGateway",
    "OpenDoor", "Route", "RouteTable", "Rule", "SecurityGroup", "Subnet", "SubnetWay", "Thing", "VPCAnalyzer",
    "VPCView", "Vpc", "VpcFacts", "VpcList", "VpcNumbers", "VpcOverview", "VpcRef", "VpcSummary", "VpcVerdict",
    "nat_problems", "open_doors", "parse_vpc_ref", "passing_checks", "subnet_size", "subnet_ways", "things",
    "vpc_cost", "vpc_findings", "vpc_overview", "vpc_verdict",
]
