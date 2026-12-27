from datetime import datetime, timezone

import pytest
from moto import mock_aws

from aws_analyzer._kit.errors import _Hint
from aws_analyzer._kit.view import _commands
from aws_analyzer.vpc import (
    VPC_PRICES, Endpoint, Interface, NatGateway, Route, RouteTable, Rule, SecurityGroup, Subnet, VPCAnalyzer, VPCView,
    Vpc, VpcFacts, open_doors, parse_vpc_ref, subnet_size, subnet_ways, vpc_cost, vpc_findings, vpc_overview,
)
from aws_analyzer.vpc.analysis import interface_owner, lambda_function_of, nat_gb_a_month
from aws_analyzer.vpc.analysis.answers import vpc_answers
from aws_analyzer.vpc.analysis.routing import BROKEN, OUT, PRIVATE, PUBLIC
from aws_analyzer.vpc.analysis.security import revoke_command
from aws_analyzer.vpc.models import DayBytes
from aws_analyzer.vpc.style import _render_html

from fake_vpc import REGION, seed

VPC_ID = "vpc-0a1b2c3d4e5f60718"


def network(*, routes: dict[str, Route | None], interfaces: list[Interface], nats: list[NatGateway] | None = None,
            endpoints: list[Endpoint] | None = None) -> VpcFacts:
    """
    A VPC with a public subnet (pub, routed to igw-1 by its own table) and a private subnet per route given, each
    with a table of its own.
    """
    subnets = [Subnet("pub", "public-a", "us-east-1a", "10.0.0.0/24", 250, 251)]
    tables = [RouteTable("rtb-pub", "public", ["pub"], False, [Route("0.0.0.0/0", "igw-1", "active")])]
    for index, (name, route) in enumerate(routes.items()):
        subnets.append(Subnet(name, name, f"us-east-1{'abc'[index % 3]}", f"10.0.{index + 1}.0/24", 240, 251))
        tables.append(RouteTable(f"rtb-{name}", name, [name], False, [route] if route else []))
    return VpcFacts(REGION, Vpc(VPC_ID, "acme", ["10.0.0.0/16"]), subnets, tables,
                    nats if nats is not None else [NatGateway("nat-1", "", "pub", "available", True, "1.2.3.4")],
                    endpoints=endpoints or [], interfaces=interfaces)


def lambda_in(subnet: str, function: str = "orders-etl") -> Interface:
    return Interface(f"eni-{subnet}-{function}", subnet, "lambda", function, "", ["sg-1"])


def way_of(facts: VpcFacts, subnet: str):
    return next(way for way in subnet_ways(facts) if way.subnet.id == subnet)


def test_a_subnet_through_a_working_nat_gets_out():
    facts = network(routes={"priv": Route("0.0.0.0/0", "nat-1", "active")}, interfaces=[lambda_in("priv")])
    way = way_of(facts, "priv")
    assert way.state == OUT and way.tone == "ok" and way.pays_nat_for == ["s3", "dynamodb"]
    assert way_of(facts, "pub").state == PUBLIC


def test_lambda_in_a_subnet_routed_to_the_internet_gateway_is_stranded():
    facts = network(routes={"a": Route("0.0.0.0/0", "nat-1", "active"), "c": Route("0.0.0.0/0", "igw-1", "active")},
                    interfaces=[lambda_in("a"), lambda_in("c")])
    way = way_of(facts, "c")
    assert way.state == BROKEN and [i.owner for i in way.stranded] == ["orders-etl"]
    assert "--nat-gateway-id nat-1" in way.fix and "replace-route --route-table-id rtb-c" in way.fix
    found = vpc_findings(facts, subnet_ways(facts), VPC_PRICES)
    assert found[0][0] == "warn" and "c has no way out for orders-etl." in found[0][1]
    assert "about 1 run in 2 of orders-etl" in found[0][1]


def test_a_table_shared_with_the_nat_subnet_gets_a_route_table_of_its_own():
    facts = network(routes={}, interfaces=[lambda_in("c")])
    facts.subnets.append(Subnet("c", "private-c", "us-east-1c", "10.0.9.0/24", 200, 251))
    facts.route_tables[0].subnets.append("c")
    fix = way_of(facts, "c").fix
    assert fix.startswith(f"aws ec2 create-route-table --vpc-id {VPC_ID}") and "associate-route-table" not in fix
    assert "replace-route-table-association --association-id <association-id>" in fix


def test_moving_a_subnet_names_its_association_or_makes_its_first():
    facts = network(routes={}, interfaces=[lambda_in("c")])
    facts.subnets.append(Subnet("c", "private-c", "us-east-1c", "10.0.9.0/24", 200, 251))
    shared = facts.route_tables[0]
    shared.subnets.append("c")
    shared.associations["c"] = "rtbassoc-7"
    assert "--association-id rtbassoc-7 --route-table-id <new-route-table-id>" in way_of(facts, "c").fix

    shared.subnets.remove("c")
    shared.is_main = True
    assert "aws ec2 associate-route-table --route-table-id <new-route-table-id> --subnet-id c" in way_of(facts, "c").fix


def test_a_blackhole_a_failed_nat_and_a_private_nat_go_nowhere():
    nats = [NatGateway("nat-1", "", "pub", "available"), NatGateway("nat-2", "", "pub", "failed"),
            NatGateway("nat-3", "", "pub", "available", is_public=False)]
    facts = network(routes={"x": Route("0.0.0.0/0", "nat-9", "blackhole"), "y": Route("0.0.0.0/0", "nat-2", "active"),
                            "z": Route("0.0.0.0/0", "nat-3", "active")},
                    interfaces=[lambda_in("x"), lambda_in("y"), lambda_in("z")], nats=nats)
    states = {way.subnet.id: way for way in subnet_ways(facts)}
    assert all(states[s].state == BROKEN for s in "xyz")
    assert "is gone (the route is a blackhole)" in states["x"].says
    assert "nat-2 is failed" in states["y"].says and "private NAT gateway" in states["z"].says


def test_no_route_out_reaches_only_endpoints_and_a_gateway_endpoint_saves_the_nat():
    s3 = Endpoint("vpce-1", "s3", "Gateway", "available", route_tables=["rtb-a", "rtb-p"])
    facts = network(routes={"a": Route("0.0.0.0/0", "nat-1", "active"), "p": None},
                    interfaces=[lambda_in("a")], endpoints=[s3])
    assert way_of(facts, "p").state == PRIVATE and "(s3)" in way_of(facts, "p").says
    assert way_of(facts, "a").pays_nat_for == ["dynamodb"]


def test_nat_data_cost_comes_from_cloudwatch_and_an_unused_nat_is_flagged():
    facts = network(routes={"a": Route("0.0.0.0/0", "nat-1", "active")}, interfaces=[lambda_in("a")],
                    nats=[NatGateway("nat-1", "", "pub", "available"), NatGateway("nat-2", "", "pub", "available")])
    facts.nat_bytes = {"nat-1": 300 * 1024 ** 3}
    assert nat_gb_a_month(facts) == 300
    parts = {part.label: part.monthly for part in vpc_cost(facts, VPC_PRICES)}
    assert parts["NAT gateway hours (2)"] == pytest.approx(65.7) and parts["NAT data"] == pytest.approx(13.5)
    found = " ".join(message for _, message in vpc_findings(facts, subnet_ways(facts), VPC_PRICES))
    assert "nat-2 carries nothing and costs $32.85/month" in found
    assert "up to $13.50/month" in found and "com.amazonaws.us-east-1.s3 --route-table-ids rtb-a" in found
    facts.errors["metrics"] = "AccessDenied"
    assert nat_gb_a_month(facts) is None


def test_ssh_open_to_the_internet_is_found_with_the_command_that_closes_it():
    group = SecurityGroup("sg-9", "bastion", "", [Rule("tcp", 22, 22, ["0.0.0.0/0"]), Rule("tcp", 443, 443,
                                                                                         ["0.0.0.0/0"])], [])
    doors = open_doors([group], [Interface("eni-1", "pub", "instance", "i-1", "", ["sg-9"])])
    assert len(doors) == 1 and doors[0].opens == "SSH (port 22)" and doors[0].used_by[0].owner == "i-1"
    assert revoke_command(doors[0], REGION) == ("aws ec2 revoke-security-group-ingress --group-id sg-9 "
                                                "--ip-permissions 'IpProtocol=tcp,FromPort=22,ToPort=22,"
                                                "IpRanges=[{CidrIp=0.0.0.0/0}]' --region us-east-1")


def test_reading_what_owns_an_interface():
    assert lambda_function_of("AWS Lambda VPC ENI-orders-etl-1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d") == "orders-etl"
    assert interface_owner({"Description": "ES search"}) == ("opensearch", "search")
    assert interface_owner({"Description": "", "Attachment": {"InstanceId": "i-1"}}) == ("instance", "i-1")
    assert interface_owner({"Description": "Interface for NAT Gateway nat-0abc"})[0] == "nat"


def test_forgiving_vpc_refs_and_subnet_sizes():
    assert parse_vpc_ref("arn:aws:ec2:eu-west-1:123456789012:vpc/vpc-0a1b2c3d").region == "eu-west-1"
    assert parse_vpc_ref("https://console.aws.amazon.com/vpcconsole/home?region=us-west-2#VpcDetails:"
                         "VpcId=vpc-0a1b2c3d").region == "us-west-2"
    assert parse_vpc_ref("acme-prod").name == "acme-prod"
    assert subnet_size("10.0.0.0/24") == 251 and subnet_size("10.0.0.0/28") == 11


@pytest.fixture
def aws():
    with mock_aws():
        yield seed(datetime.now(timezone.utc))


@pytest.fixture
def core(aws):
    return VPCAnalyzer(region=REGION)


def test_reading_acme_prod(core, aws):
    facts = core.read("acme-prod")
    assert facts.vpc.id == aws["vpc"] and not facts.errors
    assert len(facts.subnets) == 6 and len(facts.nat_gateways) == 1 and len(facts.endpoints) == 1
    assert facts.nat_bytes[aws["nat"]] / 1024 ** 3 == pytest.approx(106.1, rel=0.01)
    assert len(facts.nat_daily) == 30 and isinstance(facts.nat_daily[0], DayBytes)
    kinds = {i.kind for i in facts.interfaces}
    assert {"lambda", "opensearch", "instance", "nat", "endpoint"} <= kinds and "other" not in kinds


def test_the_overview_of_acme_prod(core):
    overview = vpc_overview(core.read("acme-prod"), core.prices)
    assert overview.verdict.tone == "bad"
    assert overview.verdict.headline == "1 subnet of 3 where things run has no way out, so orders-etl and report-api can hang"
    assert overview.numbers.private_subnets == 3 and overview.numbers.getting_out == 2
    assert [level for level, _ in overview.findings].count("warn") == 3
    assert "No route points at something that's gone" in overview.passing


def test_the_region_list_and_names(core):
    listed = core.vpcs()
    assert [s.vpc.name for s in listed.vpcs][:2] == ["acme-prod", "sandbox"]
    assert listed.vpcs[0].things == {"lambda": 2, "opensearch": 1, "instance": 1, "other": 2}
    with pytest.raises(_Hint, match="Did you mean 'acme-prod'"):
        core.find("acme-prd")
    with pytest.raises(_Hint, match="is in eu-west-1"):
        core.find("arn:aws:ec2:eu-west-1:123456789012:vpc/vpc-0a1b2c3d")


def run(capsys, fn, *args, **kwargs):
    fn(*args, **kwargs)
    return capsys.readouterr().out


@pytest.fixture
def ui(core):
    return VPCView(core, mode="text", progress="off")


def test_help_lists_every_command(ui, capsys):
    assert set(_commands(VPCView)) == {n for names in VPCView._GROUPS.values() for n in names}
    assert "vpc_info(vpc" in run(capsys, ui.help)


def test_vpc_info_leads_with_the_verdict(ui, capsys):
    out = run(capsys, ui.vpc_info, "acme-prod")
    assert ">> 1 subnet of 3 where things run has no way out" in out
    assert out.index("Private subnets that get out: 2 of 3 (!)") < out.index("private-c has no way out")
    assert "Through the NAT (30d): 106.1 GB" in out and "-- What it costs --" in out
    assert "subnets('acme-prod')" in out.split("Next:")[1]


def test_the_other_reports(ui, capsys):
    out = run(capsys, ui.vpcs)
    assert "acme-prod" in out and "2 Lambda functions" in out
    assert "In acme-prod, private-c has no way out for orders-etl and report-api." in out
    assert "Findings" not in run(capsys, ui.vpcs, check=False)
    assert "private-d" in run(capsys, ui.subnets, "acme-prod")
    assert "-- Route tables --" in run(capsys, ui.routes, "acme-prod")
    assert "bastion-sg" in run(capsys, ui.security_groups, "acme-prod")
    assert "private DNS off" in run(capsys, ui.endpoints, "acme-prod")
    assert "OpenSearch domain" in run(capsys, ui.inside, "acme-prod")


def test_a_missing_vpc_and_a_missing_permission_become_notes(ui, core, capsys, monkeypatch):
    assert "No VPC called 'nope'" in run(capsys, ui.vpc_info, "nope")

    def refuse(**_):
        from botocore.exceptions import ClientError
        raise ClientError({"Error": {"Code": "UnauthorizedOperation", "Message": "no"}}, "DescribeFlowLogs")

    monkeypatch.setattr(core.client, "describe_flow_logs", refuse)
    out = run(capsys, ui.vpc_info, "acme-prod")
    assert "Its flow logs couldn't be read (UnauthorizedOperation): it needs ec2:DescribeFlowLogs" in out


def test_vpc_info_draws_as_html(core):
    ui = VPCView(core, mode="html", progress="off")
    blocks = ui._info_blocks(ui._overview("acme-prod", 30))
    assert 'class="vpc' in _render_html(blocks, 50)


def answers_of(facts: VpcFacts) -> dict:
    said = vpc_answers(vpc_overview(facts, VPC_PRICES), VPC_PRICES)
    return {answer.question: answer for answer in said if answer is not None}


def test_nim_says_why_a_function_cant_get_out_and_how_often_it_hits():
    fine = network(routes={"priv": Route("0.0.0.0/0", "nat-1", "active")}, interfaces=[lambda_in("priv")])
    assert "Why can't it get out?" not in answers_of(fine) and "Is it serious?" not in answers_of(fine)
    routes = {"good": Route("0.0.0.0/0", "nat-1", "active"), "stuck": Route("0.0.0.0/0", "igw-1", "active")}
    half = answers_of(network(routes=routes, interfaces=[lambda_in("good"), lambda_in("stuck")]))
    assert half["Why can't it get out?"].headline.startswith("Where orders-etl runs")
    assert "about 1 in 2 runs of orders-etl" in half["Is it serious?"].headline
    every = answers_of(network(routes={"stuck": routes["stuck"]}, interfaces=[lambda_in("stuck")]))
    assert "every run of orders-etl" in every["Is it serious?"].headline


def test_nim_says_an_open_port_is_reachable_only_with_a_public_address():
    facts = network(routes={"priv": Route("0.0.0.0/0", "nat-1", "active")}, interfaces=[lambda_in("priv")])
    facts.security_groups = [SecurityGroup("sg-1", "open-sg", "", [Rule("tcp", 22, 22, ["0.0.0.0/0"])], [])]
    assert answers_of(facts)["Can the internet get in?"].headline.startswith("Not today")
    facts.interfaces[0].public_ip = "3.4.5.6"
    assert answers_of(facts)["Can the internet get in?"].tone == "bad"
