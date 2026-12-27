"""
The agent on VPCs: its toolkit (agent/toolkits/vpc_tools.py) over acme-prod in moto (tests/fake_vpc.py), whose private-c
is on the public route table, and Investigate on a VPC's page with demo.py's scripted model, from the page's own words.
"""

from __future__ import annotations

import fake_vpc
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws
from test_server_agent import HEADERS, TOKEN, _events, seeded  # noqa: F401

from aws_analyzer.agent import AgentAnalyzer, AgentView
from aws_analyzer.agent.toolkits.vpc_tools import Placed, summarize_path
from aws_analyzer.lambda_functions.models import Function
from aws_analyzer.server.app import create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.vpc import VPCAnalyzer, VPCView

REGION = "us-east-1"


@pytest.fixture
def ids():
    """
    acme-prod and sandbox in moto, and their IDs.
    """
    with mock_aws():
        yield fake_vpc.seed()


@pytest.fixture
def agent(ids):
    return AgentAnalyzer(region=REGION, toolkits=["vpc"])


def tool(core: AgentAnalyzer, name: str):
    return next(each for each in core.tools() if each.__name__ == name)


def test_the_vpcs_where_something_runs_come_first(agent):
    found = tool(agent, "find_vpcs")()
    assert found["complete"] and [each["name"] for each in found["vpcs"][:2]] == ["acme-prod", "sandbox"]
    assert found["vpcs"][0]["running_in_it"]["lambda"] == 2


def test_a_vpcs_details_say_what_is_wrong_and_what_it_costs(agent, ids):
    details = tool(agent, "vpc_details")("acme-prod")
    assert details["complete"] and "has no way out" in details["verdict"]
    assert (details["private_subnets"], details["private_subnets_that_get_out"]) == (3, 2)
    assert [each["level"] for each in details["findings"][:3]] == ["warn", "warn", "warn"]
    nat = details["nat_gateways"][0]
    assert (nat["id"], nat["gets_traffic_out"], nat["gb_carried"]) == (ids["nat"], True, 106.1)
    assert details["monthly_cost_usd"] == round(sum(part["usd"] for part in details["monthly_cost_by_part"]), 2)


def test_a_subnet_says_which_route_strands_what_and_how_to_fix_it(agent, ids):
    every = tool(agent, "vpc_subnets")("acme-prod")
    assert (every["subnets_found"], every["subnets"][0]["subnet"]) == (6, "private-c")
    one = tool(agent, "vpc_subnets")("acme-prod", "private-c")["subnets"]
    assert len(one) == 1 and one[0]["cant_get_out"] == ["orders-etl", "report-api"]
    assert {"to": "0.0.0.0/0", "through": ids["igw"], "state": "active"} in one[0]["route_table"]["routes"]
    assert f"--nat-gateway-id {ids['nat']}" in one[0]["fix"] and "replace-route-table-association" in one[0]["fix"]
    missing = tool(agent, "vpc_subnets")("acme-prod", "private-z")
    assert not missing["complete"] and "private-c" in missing["close_names"]


def test_a_group_open_to_the_internet_says_what_uses_it(agent, ids):
    groups = tool(agent, "vpc_security")("acme-prod")["security_groups"]
    assert groups[0]["group"] == "bastion-sg" and groups[0]["used_by"][0]["public_ips"]
    assert groups[0]["lets_in"] == ["tcp 22 from 0.0.0.0/0"]
    assert ids["bastion_sg"] in groups[0]["open_to_the_internet"][0]["close_it"]
    assert all("open_to_the_internet" not in group for group in groups[1:])


def test_a_functions_path_counts_the_subnets_it_is_stuck_in(agent):
    path = tool(agent, "network_path")("orders-etl", "acme-prod")
    assert (path["subnets_it_is_in"], path["subnets_it_cant_get_out_of"]) == (3, 1)
    assert "about 1 run in 3" in path["what_it_means"] and path["known_from"] == "its network interfaces"
    assert path["security_groups"][0]["lets_https_out_to_anywhere"]
    unknown = tool(agent, "network_path")("nobody", "acme-prod")
    assert not unknown["complete"] and "orders-etl" in unknown["running_in_it"]
    assert "find_vpcs" in tool(agent, "network_path")("orders-etl")["error"]


def test_a_function_is_placed_by_its_own_settings(ids, monkeypatch):
    both = AgentAnalyzer(region=REGION, toolkits=["lambda", "vpc"])
    functions = {"shares-an-interface": Function("shares-an-interface", vpc_id=ids["vpc"], subnets=[ids["private-c"]],
                                                 security_groups=[ids["lambda_sg"]]),
                 "outside": Function("outside")}
    monkeypatch.setattr(both.toolkit("lambda").analyzer, "function", lambda name, region=None: functions[name])
    path = tool(both, "network_path")("shares-an-interface")
    assert (path["vpc"], path["known_from"]) == ("acme-prod", "its settings")
    assert (path["subnets_it_is_in"], path["subnets_it_cant_get_out_of"]) == (1, 1)
    outside = tool(both, "network_path")("outside")
    assert outside["vpc"] is None and "isn't in a VPC" in outside["what_it_means"]


def test_the_prompt_ties_a_subnet_to_timeouts_only_with_the_lambda_tools(agent):
    assert "function_errors(function)" not in agent.instructions()
    both = AgentAnalyzer(region=REGION, toolkits=["lambda", "vpc"])
    assert "never all of them unless every subnet is stranded" in both.instructions()


def test_a_public_address_gets_out_through_the_internet_gateway(ids):
    facts = VPCAnalyzer(region=REGION).read("acme-prod", traffic=False)
    placed = Placed("instance", "i-1", [ids["private-c"]], [], ["54.0.0.1"])
    path = summarize_path(facts, placed)
    assert path["subnets_it_cant_get_out_of"] == 0 and "what_it_means" not in path


def test_a_refused_part_names_its_permission(agent, monkeypatch):
    core = agent.toolkit("vpc").analyzer

    def refuse(**params):
        raise ClientError({"Error": {"Code": "UnauthorizedOperation", "Message": "no"}}, "DescribeRouteTables")

    monkeypatch.setattr(core.client, "describe_route_tables", refuse)
    subnets = tool(agent, "vpc_subnets")("acme-prod")
    assert not subnets["complete"] and "ec2:DescribeRouteTables" in subnets["errors"]["routes"]
    assert {row["way_out"] for row in subnets["subnets"]} == {"not known"}


def test_a_vpc_that_is_not_there_names_the_ones_that_are(agent):
    gone = tool(agent, "vpc_details")("vpc-0123456789abcdef0")
    assert "acme-prod" in gone["close_names"]


@pytest.fixture
def client(seeded):  # noqa: F811
    """
    The page beside an agent with the Lambda and VPC tools, both on the same moto account.
    """
    fake_vpc.seed()
    view = AgentView(mode="html", progress="off", toolkits=["lambda", "vpc"], **seeded)
    runner = ReportRunner(Settings(region=REGION), views={"vpc": VPCView(VPCAnalyzer(region=REGION), mode="html")})
    with TestClient(create_app(runner, TOKEN, agent=view)) as test_client:
        yield test_client


def _investigate(client: TestClient, name: str, words: str = "") -> tuple[dict, dict]:
    """
    The case and the turn for the problem of the page whose words these are, or for the whole page.
    """
    page = client.get(f"/api/vpc/vpcs/{name}", headers=HEADERS).json()
    issues = [{"level": finding["level"], "text": finding["message"]} for finding in page["findings"]]
    clicked = next(n for n, issue in enumerate(issues, 1) if words in issue["text"]) if words else 0
    answer = client.post("/api/agent/investigations", headers=HEADERS, json={
        "service": "vpc", "name": name, "region": REGION, "issues": issues, "clicked": clicked, "about": f"case|{name}"})
    assert answer.status_code == 200, answer.text
    turn = next(data["turn"] for kind, data in _events(client, answer.json()["job"]["id"]) if kind == "turn")
    return turn["case"], turn


def _holds_up(case: dict) -> bool:
    return case["doubts"] == [] and not any(step["is_guess"] for step in case["steps"])


def test_a_stranded_subnet_is_followed_to_its_route_table(client):
    case, turn = _investigate(client, "acme-prod", "no way out")
    assert case["status"] == "found" and _holds_up(case), case
    assert "uses the route table made for the public subnets" in case["headline"]
    assert "create-route-table" in case["fixes"][0]["command"]
    assert "replace-route-table-association" in case["fixes"][0]["command"]
    assert {"network_path", "function_errors"} <= {call["name"] for call in turn["calls"]}
    assert case["explains"] == [1]


@pytest.mark.parametrize("words, headline, command", [
    ("pays the NAT gateway", "no free way to S3", "create-vpc-endpoint"),
    ("lets anyone on the internet", "Anyone on the internet can try to sign in", "revoke-security-group-ingress")])
def test_a_cost_and_an_open_port_are_investigated_too(client, words, headline, command):
    case, _ = _investigate(client, "acme-prod", words)
    assert case["status"] == "found" and _holds_up(case), case
    assert headline in case["headline"] and command in case["fixes"][0]["command"]


def test_an_empty_vpc_needs_nothing(client):
    case, turn = _investigate(client, "sandbox")
    assert (case["status"], turn["question"]) == ("harmless", "Look deeper into sandbox")
