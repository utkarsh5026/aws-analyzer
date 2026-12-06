"""
The network check for a Lambda function in a VPC (lambda_functions/analysis/network.py, network_reads.py, and the
page's GET .../functions/<name>/network): each subnet's way out worked out from route tables, NAT gateways and
endpoints, the security groups' HTTPS, and the same read from a VPC built in moto.
"""

from __future__ import annotations

import boto3
import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.network import (
    BROKEN,
    COSTLY,
    HTTPS_ANYWHERE,
    HTTPS_LIMITED,
    HTTPS_NONE,
    OK,
    PRIVATE,
    UNKNOWN,
    https_out,
    network_check,
)
from aws_analyzer.lambda_functions.models import (
    Egress,
    Function,
    NatGateway,
    NetworkFacts,
    Route,
    RouteTable,
    SecurityGroupInfo,
    SubnetInfo,
    VpcEndpoint,
)
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from test_lambda_functions import REGION, aws, create, lambda_clients, role  # noqa: F401

NAT_PRICE = 0.045
TOKEN = "t0ken-for-tests"


def _function(*subnets: str, groups: tuple[str, ...] = ("sg-1",)) -> Function:
    return Function("orders-etl", region=REGION, timeout=900, vpc_id="vpc-1", subnets=list(subnets),
                    security_groups=list(groups))


def _open_group() -> SecurityGroupInfo:
    return SecurityGroupInfo("sg-1", "default", [Egress("-1", None, None, cidrs=["0.0.0.0/0"])])


def _facts(fn: Function, tables: list[RouteTable], *, nats=(), endpoints=(), groups=None) -> NetworkFacts:
    subnets = [SubnetInfo(subnet, f"{REGION}{'abc'[i % 3]}", "10.0.0.0/24", 200) for i, subnet in enumerate(fn.subnets)]
    return NetworkFacts(fn, subnets, tables, list(nats), list(endpoints),
                        [_open_group()] if groups is None else groups)


PUBLIC = RouteTable("rtb-public", ["subnet-public"], False, [Route("0.0.0.0/0", "igw-1")])
NAT = NatGateway("nat-1", "subnet-public", "available")


def _private(name: str, *subnets: str) -> RouteTable:
    return RouteTable(name, list(subnets), False, [Route("10.0.0.0/16", "local"), Route("0.0.0.0/0", "nat-1")])


def test_a_subnet_routed_to_a_working_nat_gets_out_and_says_what_s3_costs_without_an_endpoint():
    fn = _function("subnet-a", "subnet-b")
    tables = [PUBLIC, _private("rtb-a", "subnet-a"), _private("rtb-b", "subnet-b")]
    s3 = VpcEndpoint("vpce-1", "s3", "Gateway", "available", route_tables=["rtb-a"])
    check = network_check(_facts(fn, tables, nats=[NAT], endpoints=[s3]), nat_price=NAT_PRICE)
    first, second = check.subnets
    assert (first.state, second.state) == (OK, COSTLY) and first.way_out == "NAT gateway nat-1"
    assert "S3 and DynamoDB, at $0.045 a GB" in second.says
    assert second.fix.startswith("aws ec2 create-vpc-endpoint --vpc-id vpc-1 --service-name com.amazonaws.us-east-1.s3")
    assert "--route-table-ids rtb-b" in second.fix
    assert check.verdict.tone == "warn" and check.endpoints == ["s3"] and check.https == HTTPS_ANYWHERE
    assert check.zones == 2


def test_a_subnet_routed_straight_to_an_internet_gateway_cant_get_out_and_runs_there_hang():
    fn = _function("subnet-a", "subnet-public")
    tables = [PUBLIC, _private("rtb-a", "subnet-a")]
    s3 = VpcEndpoint("vpce-1", "s3", "Gateway", "available", route_tables=["rtb-a", "rtb-public"])
    check = network_check(_facts(fn, tables, nats=[NAT], endpoints=[s3]), nat_price=NAT_PRICE)
    broken = check.subnets[1]
    assert broken.state == BROKEN and broken.tone == "bad" and "no public address" in broken.says
    assert "--vpc-config SubnetIds=subnet-a,SecurityGroupIds=sg-1" in broken.fix
    assert check.verdict.headline == "1 of its 2 subnets can't get out" and check.verdict.tone == "bad"
    assert "about 50% of them" in check.verdict.detail and "900 s timeout" in check.verdict.detail


def test_a_nat_gateway_with_no_internet_gateway_behind_it_or_gone_is_broken():
    fn = _function("subnet-a")
    no_way = RouteTable("rtb-public", ["subnet-public"], False, [Route("10.0.0.0/16", "local")])
    check = network_check(_facts(fn, [no_way, _private("rtb-a", "subnet-a")], nats=[NAT]), nat_price=NAT_PRICE)
    assert check.subnets[0].state == BROKEN and "no route to an internet gateway" in check.subnets[0].says
    assert "create-route --route-table-id rtb-public" in check.subnets[0].fix
    assert check.verdict.headline == "None of its subnets can get out"
    gone = network_check(_facts(fn, [PUBLIC, _private("rtb-a", "subnet-a")]), nat_price=NAT_PRICE)
    assert gone.subnets[0].state == BROKEN and "isn't in the VPC any more" in gone.subnets[0].says
    failed = network_check(_facts(fn, [PUBLIC, _private("rtb-a", "subnet-a")],
                                  nats=[NatGateway("nat-1", "subnet-public", "failed")]), nat_price=NAT_PRICE)
    assert "nat-1 is failed" in failed.subnets[0].says
    blackhole = RouteTable("rtb-a", ["subnet-a"], False, [Route("0.0.0.0/0", "nat-9", "blackhole")])
    holed = network_check(_facts(fn, [PUBLIC, blackhole], nats=[NAT]), nat_price=NAT_PRICE)
    assert holed.subnets[0].way_out == "nat-9 (gone)" and "--nat-gateway-id nat-1" in holed.subnets[0].fix


def test_no_route_out_reaches_aws_only_through_endpoints_and_the_main_table_counts():
    fn = _function("subnet-a")
    main = RouteTable("rtb-main", [], True, [Route("10.0.0.0/16", "local")])
    secrets = VpcEndpoint("vpce-2", "secretsmanager", "Interface", "available", subnets=["subnet-a"])
    private = network_check(_facts(fn, [main], endpoints=[secrets]), nat_price=NAT_PRICE)
    assert private.subnets[0].state == PRIVATE and private.subnets[0].route_table == "rtb-main"
    assert "(secretsmanager)" in private.subnets[0].says and private.verdict.headline.startswith("It runs with no way")
    alone = network_check(_facts(fn, [main]), nat_price=NAT_PRICE)
    assert alone.subnets[0].state == BROKEN and "no endpoints" in alone.subnets[0].says
    other = RouteTable("rtb-a", ["subnet-a"], False, [Route("0.0.0.0/0", "tgw-1")])
    assert network_check(_facts(fn, [other]), nat_price=NAT_PRICE).subnets[0].state == UNKNOWN


def test_security_groups_that_let_no_https_out_are_the_verdict():
    fn = _function("subnet-a")
    shut = [SecurityGroupInfo("sg-1", "locked", [Egress("tcp", 5432, 5432, cidrs=["10.0.0.0/16"])])]
    assert https_out(shut) == HTTPS_NONE
    check = network_check(_facts(fn, [PUBLIC, _private("rtb-a", "subnet-a")], nats=[NAT], groups=shut),
                          nat_price=NAT_PRICE)
    assert check.egress_tone == "bad" and "authorize-security-group-egress --group-id sg-1" in check.egress_fix
    assert check.verdict.headline == "Its security groups let no HTTPS out"
    inside = [SecurityGroupInfo("sg-1", "", [Egress("tcp", 443, 443, prefix_lists=["pl-1"])])]
    assert https_out(inside) == HTTPS_LIMITED and https_out([_open_group()]) == HTTPS_ANYWHERE


def test_a_section_that_couldnt_be_read_says_so():
    fn = _function("subnet-a")
    facts = _facts(fn, [], groups=[])
    facts.errors = {"routes": "UnauthorizedOperation", "groups": "UnauthorizedOperation"}
    check = network_check(facts, nat_price=NAT_PRICE)
    assert check.subnets[0].state == UNKNOWN and "couldn't be read" in check.subnets[0].says
    assert check.egress == "Its security groups couldn't be read." and check.errors == facts.errors


@pytest.fixture
def vpc(aws):  # noqa: F811
    """
    vpc in moto: a public subnet with an internet gateway and a NAT gateway, a private subnet routed through the NAT
    gateway, and a second "private" subnet whose route goes straight to the internet gateway (the mistake).
    """
    ec2 = boto3.client("ec2", region_name=REGION)
    vpc_id = ec2.create_vpc(CidrBlock="10.0.0.0/16")["Vpc"]["VpcId"]
    subnets = [ec2.create_subnet(VpcId=vpc_id, CidrBlock=f"10.0.{i}.0/24", AvailabilityZone=f"{REGION}{zone}")
               ["Subnet"]["SubnetId"] for i, zone in enumerate("abc")]
    public, private, wrong = subnets
    igw = ec2.create_internet_gateway()["InternetGateway"]["InternetGatewayId"]
    ec2.attach_internet_gateway(InternetGatewayId=igw, VpcId=vpc_id)
    allocation = ec2.allocate_address(Domain="vpc")["AllocationId"]
    nat = ec2.create_nat_gateway(SubnetId=public, AllocationId=allocation)["NatGateway"]["NatGatewayId"]
    for subnet, target in ((public, {"GatewayId": igw}), (private, {"NatGatewayId": nat}),
                           (wrong, {"GatewayId": igw})):
        table = ec2.create_route_table(VpcId=vpc_id)["RouteTable"]["RouteTableId"]
        ec2.create_route(RouteTableId=table, DestinationCidrBlock="0.0.0.0/0", **target)
        ec2.associate_route_table(RouteTableId=table, SubnetId=subnet)
    group = ec2.create_security_group(GroupName="etl", Description="etl", VpcId=vpc_id)["GroupId"]
    return {"vpc": vpc_id, "private": private, "wrong": wrong, "nat": nat, "group": group}


@pytest.fixture
def core(vpc, role):  # noqa: F811
    create("orders-etl", role, Timeout=900,
           VpcConfig={"SubnetIds": [vpc["private"], vpc["wrong"]], "SecurityGroupIds": [vpc["group"]]})
    create("report-api", role)
    return LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})


def test_network_reads_the_vpc_and_finds_the_subnet_routed_to_the_internet_gateway(core, vpc):
    facts = core.network("orders-etl")
    assert facts.errors == {} and {s.id for s in facts.subnets} == {vpc["private"], vpc["wrong"]}
    assert [nat.id for nat in facts.nat_gateways] == [vpc["nat"]] and facts.security_groups[0].id == vpc["group"]
    check = network_check(facts, nat_price=NAT_PRICE)
    states = {path.subnet: path.state for path in check.subnets}
    assert states == {vpc["private"]: COSTLY, vpc["wrong"]: BROKEN}
    assert check.https == HTTPS_ANYWHERE and check.zones == 2
    assert core.network("report-api").route_tables == []


def test_the_network_route_answers_the_check_and_says_when_a_function_isnt_in_a_vpc(core, vpc):
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    client = TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))
    page = client.get("/api/lambda_functions/functions/orders-etl/network", headers={TOKEN_HEADER: TOKEN}).json()
    assert page["in_vpc"] and page["check"]["vpc_id"] == vpc["vpc"]
    assert page["check"]["verdict"]["headline"] == "1 of its 2 subnets can't get out"
    outside = client.get("/api/lambda_functions/functions/report-api/network", headers={TOKEN_HEADER: TOKEN}).json()
    assert outside == {**outside, "in_vpc": False, "check": None}
    missing = client.get("/api/lambda_functions/functions/nope/network", headers={TOKEN_HEADER: TOKEN})
    assert missing.status_code == 404
