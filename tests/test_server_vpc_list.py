"""
The region's VPC list as data (src/aws_analyzer/server/vpc_list.py and its route, over VPCAnalyzer.read_all() and the
pure vpc/analysis/listing.py), on fake_vpc's acme VPCs in moto: the two steps, that a line says what the VPC's page
says, the problems-first order, how long a read is kept, a part that can't be read, and how a bad step comes back.
"""

from __future__ import annotations

import boto3
import pytest
from botocore.exceptions import ClientError
from fake_vpc import NAT_GB_A_DAY, REGION, seed
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.vpc_list import VpcLister
from aws_analyzer.vpc import (
    VPC_PRICES, Interface, NatGateway, Route, RouteTable, Subnet, Vpc, VPCAnalyzer, VpcFacts, VPCView, vpc_overview,
)
from aws_analyzer.vpc.analysis import vpc_status

TOKEN = "t0ken-for-tests"


@pytest.fixture
def core():
    with mock_aws():
        seed()
        yield VPCAnalyzer(region=REGION)


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region=REGION), views={"vpc": VPCView(core, mode="html", progress="off")})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _list(client: TestClient, **params: object):
    return client.get("/api/vpc/vpcs", params=params, headers={TOKEN_HEADER: TOKEN})


def _named(listing: dict, name: str) -> dict:
    return next(each for each in listing["vpcs"] if each["name"] == name)


def test_the_first_step_says_what_runs_in_each_vpc_and_whether_it_gets_out(client):
    answer = _list(client)
    assert answer.status_code == 200
    listing = answer.json()
    assert listing["steps"] == ["list"] and listing["region"] == REGION and not listing["notes"]
    acme = _named(listing, "acme-prod")
    assert acme["status"] == "Can't get out" and acme["tone"] == "bad"
    assert acme["why"] == "from 1 of 3 private subnets"
    assert acme["headline"] == "private-c has no way out for orders-etl and report-api"
    assert acme["ref"] == "acme-prod" and acme["cidr"] == "10.20.0.0/16" and acme["zones"] == 3
    assert {(each["kind"], each["count"]) for each in acme["things"]} == {("lambda", 2), ("opensearch", 1), ("instance", 1)}
    states = {each["label"]: each["state"] for each in acme["subnets"]}
    assert states["private-a"] == "out" and states["private-c"] == "broken" and states["public-a"] == "public"
    assert acme["nat_gb"] is None and acme["monthly_cost"] is None and acme["trend"] == []
    assert _named(listing, "sandbox")["status"] == "Empty"
    assert listing["metrics_read"] == 0


def test_the_traffic_step_adds_the_nat_gateways_traffic_and_the_cost(client):
    _list(client)
    listing = _list(client, step="traffic").json()
    assert listing["steps"] == ["list", "traffic"] and listing["metrics_read"] == 2
    acme = _named(listing, "acme-prod")
    assert acme["nat_gb"] == pytest.approx(sum(NAT_GB_A_DAY)) and len(acme["trend"]) == 30
    assert acme["cost_note"] == "mostly NAT"
    page = client.get("/api/vpc/vpcs/acme-prod", headers={TOKEN_HEADER: TOKEN}).json()
    assert acme["monthly_cost"] == pytest.approx(page["monthly"])
    assert [each["message"] for each in acme["findings"]] == [each["message"] for each in page["findings"]]


def test_reading_every_vpc_at_once_finds_what_reading_one_does(core):
    everything = {facts.vpc.name: facts for facts in core.read_all()}
    alone = core.read("acme-prod", traffic=False)
    together = everything["acme-prod"]
    for part in ("subnets", "route_tables", "nat_gateways", "internet_gateways", "endpoints", "security_groups",
                 "interfaces", "flow_logs"):
        assert sorted(map(repr, getattr(together, part))) == sorted(map(repr, getattr(alone, part))), part


def test_the_vpc_with_a_problem_ranks_first_and_the_default_one_last(client):
    ranked = sorted(_list(client).json()["vpcs"], key=lambda each: each["rank"], reverse=True)
    assert ranked[0]["name"] == "acme-prod" and ranked[-1]["is_default"]


def test_vpcs_sharing_a_name_open_by_id(client):
    boto3.client("ec2", region_name=REGION).create_vpc(CidrBlock="10.91.0.0/16", TagSpecifications=[
        {"ResourceType": "vpc", "Tags": [{"Key": "Name", "Value": "Sandbox"}]}])
    shared = [each for each in _list(client).json()["vpcs"] if each["name"].lower() == "sandbox"]
    assert len(shared) == 2 and all(each["ref"] == each["id"] for each in shared)


def test_a_read_is_kept_until_refresh(core):
    lister = VpcLister()
    first = lister.read(core)
    again = lister.read(core)
    assert again.from_memory and not first.from_memory and again.read_at == first.read_at
    assert not lister.read(core, refresh=True).from_memory


def test_a_part_that_cant_be_read_is_said_above_the_list_and_isnt_called_healthy(core, monkeypatch):
    describe = core._describe

    def refuse_route_tables(operation, key, **params):
        if operation == "describe_route_tables":
            raise ClientError({"Error": {"Code": "UnauthorizedOperation", "Message": "no"}}, "DescribeRouteTables")
        return describe(operation, key, **params)

    monkeypatch.setattr(core, "_describe", refuse_route_tables)
    listing = VpcLister().read(core)
    assert len(listing.notes) == 1 and "needs ec2:DescribeRouteTables" in listing.notes[0].message
    assert {each.status for each in listing.vpcs} == {"Not known"}


def test_a_step_it_doesnt_know_is_a_bad_request_and_the_list_needs_the_token(client):
    assert _list(client, step="extras").status_code == 400
    assert client.get("/api/vpc/vpcs").status_code in {401, 403}


def _facts(*, free_ips: int = 240, nats: tuple[str, ...] = ("nat-1",)) -> VpcFacts:
    """
    A VPC whose one private subnet, holding a Lambda function, goes out through nat-1.
    """
    return VpcFacts(
        REGION, Vpc("vpc-1", "acme", ["10.0.0.0/16"]),
        subnets=[Subnet("pub", "public-a", "us-east-1a", "10.0.0.0/24", 250, 251),
                 Subnet("priv", "private-a", "us-east-1a", "10.0.1.0/24", free_ips, 251)],
        route_tables=[RouteTable("rtb-pub", "", ["pub"], False, [Route("0.0.0.0/0", "igw-1")]),
                      RouteTable("rtb-priv", "", ["priv"], False, [Route("0.0.0.0/0", "nat-1")])],
        nat_gateways=[NatGateway(nat, "", "pub", "available") for nat in nats],
        interfaces=[Interface("eni-1", "priv", "lambda", "orders-etl")])


def test_the_quieter_statuses_on_their_own():
    def status(facts: VpcFacts):
        return vpc_status(vpc_overview(facts, VPC_PRICES))

    assert status(_facts()).label == "Healthy"
    low = status(_facts(free_ips=4))
    assert low.label == "Low on addresses" and low.why == "4 free in private-a"
    assert status(_facts(nats=("nat-1", "nat-2"))).label == "Idle NAT gateway"
