"""
A VPC's page as data (src/aws_analyzer/server/vpc_pages.py and its route), on fake_vpc's acme-prod in moto: the
verdict, the strip, the map's zones and ways out, the side column's rows, the tabs' reports, the search's listing,
and how a missing VPC and bad input come back.
"""

from __future__ import annotations

from urllib.parse import quote

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.resources import vpc_resources
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.vpc import VPCAnalyzer, VPCView

from fake_vpc import REGION, seed

TOKEN = "t0ken-for-tests"


@pytest.fixture
def core():
    with mock_aws():
        seed()
        yield VPCAnalyzer(region=REGION)


@pytest.fixture
def client(core):
    view = VPCView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"vpc": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, vpc: str, **params: object):
    return client.get(f"/api/vpc/vpcs/{vpc}", params=params, headers={TOKEN_HEADER: TOKEN})


def _subnet(page, label):
    return next(s for zone in page["map"]["zones"] for s in zone["subnets"] if s["label"] == label)


def test_the_page_leads_with_the_stranded_subnet(client):
    answer = _get(client, "acme-prod")
    assert answer.status_code == 200
    page = answer.json()
    assert page["vpc"]["label"] == "acme-prod" and page["vpc"]["region"] == REGION
    assert page["verdict"]["tone"] == "bad" and "orders-etl and report-api can hang" in page["verdict"]["headline"]
    assert page["numbers"]["private_subnets"] == 3 and page["numbers"]["getting_out"] == 2
    assert page["findings"][0]["level"] == "warn" and page["findings"][0]["actions"]


def test_the_map_holds_each_zone_and_where_its_subnets_go(client):
    page = _get(client, "acme-prod").json()
    assert [zone["zone"] for zone in page["map"]["zones"]] == ["us-east-1a", "us-east-1b", "us-east-1c"]
    stranded = _subnet(page, "private-c")
    assert stranded["state"] == "broken" and stranded["exit"].startswith("igw-")
    assert {r["name"]: r["stranded"] for r in stranded["residents"]} == {"orders-etl": True, "report-api": True}
    out = _subnet(page, "private-a")
    assert out["state"] == "out" and out["exit"].startswith("nat-") and out["pays_nat_for"] == ["s3", "dynamodb"]
    kinds = [exit_["kind"] for exit_ in page["map"]["exits"]]
    assert kinds == ["nat", "igw", "interface_endpoint", "missing"]
    nat = page["map"]["exits"][0]
    assert nat["zone"] == "us-east-1a" and nat["gb"] == pytest.approx(106.1, rel=0.01)


def test_the_side_column_and_tabs(client):
    page = _get(client, "acme-prod").json()
    assert {t["label"] for t in page["things"]} >= {"orders-etl", "report-api", "search"}
    assert next(t for t in page["things"] if t["label"] == "orders-etl")["stuck"] is True
    assert len(page["nat_daily"]) == 30 and page["cost"][0]["label"] == "NAT gateway hours"
    assert set(page["tables"]) == {"subnets", "routes", "groups", "endpoints", "inside"}
    assert page["tables"]["groups"]["blocks"]


def test_a_missing_vpc_and_a_bad_window(client):
    missing = _get(client, "acme-prd")
    assert missing.status_code == 404 and "Did you mean 'acme-prod'" in missing.json()["message"]
    assert _get(client, "vpc-0123456789abcdef0").status_code == 404
    assert _get(client, "acme-prod", days=0).status_code == 400


def test_vpcs_are_in_the_search(core):
    found = vpc_resources(core)
    assert [r.name for r in found][:2] == ["acme-prod", "sandbox"]
    assert found[0].command == "vpc_info" and found[0].arguments == {"vpc": "acme-prod"}


def test_the_region_check_points_at_the_vpc(client):
    assert client.get("/api/resources/vpc", headers={TOKEN_HEADER: TOKEN}).status_code == 200
    answer = client.get("/api/attention/vpc", headers={TOKEN_HEADER: TOKEN}).json()["attention"]
    concern = answer["concerns"][0]
    assert "private-c has no way out" in concern["headline"]
    assert concern["targets"][0]["command"] == "vpc_info"


def test_a_vpc_named_with_its_cidr_block_and_a_slash_opens(client):
    """
    The VPC wizard names a VPC after its CIDR block, 'genai-10.98.0.0/16-vpc': the page asks for it as one piece,
    the slash written %2F, which the server reads back as a '/' before matching its routes.
    """
    ec2 = boto3.client("ec2", region_name=REGION)
    vpc = ec2.create_vpc(CidrBlock="10.98.0.0/16")["Vpc"]["VpcId"]
    ec2.create_tags(Resources=[vpc], Tags=[{"Key": "Name", "Value": "genai-10.98.0.0/16-vpc"}])
    answer = _get(client, quote("genai-10.98.0.0/16-vpc", safe=""))
    assert answer.status_code == 200, answer.text
    assert answer.json()["vpc"]["label"] == "genai-10.98.0.0/16-vpc"


def test_an_address_no_route_matches_says_which(client):
    answer = client.get("/api/vpc/nowhere", headers={TOKEN_HEADER: TOKEN})
    assert answer.status_code == 404 and answer.json() == {"message": "This server has nothing at /api/vpc/nowhere."}


def test_the_page_answers_what_someone_asks_next(client):
    page = _get(client, "acme-prod").json()
    assert [answer["question"] for answer in page["answers"]] == [
        "Why can't it get out?", "Is it serious?", "Can the internet get in?", "Why does it cost this?"]
