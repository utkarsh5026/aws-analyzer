import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

from aws_analyzer._kit.errors import _Hint
from aws_analyzer._kit.view import _commands
from aws_analyzer.vpc import (
    VPC_PRICES, AclEntry, Ref, Network, NetworkAcl, Route, RouteTable, SecurityGroup, SgRule, Source, Subnet, Vpc,
    VPCAnalyzer, VPCView, network_costs, network_findings, parse_destination, parse_ref, port_words, reach_paths,
    route_for, subnet_exit,
)
from aws_analyzer.vpc.analysis.firewall import Peer, acl_allows_out, acl_lets_answers_in, groups_allow
from aws_analyzer.vpc.helpers import covers, short_service, usable_addresses

from fake_vpc import DATABASE_IP, REGION, seed




def test_references_name_what_they_point_at():
    assert parse_ref("vpc-0abc1234def567890").kind == "vpc"
    assert parse_ref("https://us-east-1.console.aws.amazon.com/vpcconsole/home?region=eu-west-1#SubnetDetails:"
                     "subnetId=subnet-0abc1234def567890") == Ref(
        "subnet", "subnet-0abc1234def567890", "eu-west-1")
    assert parse_ref("arn:aws:lambda:eu-west-1:123456789012:function:orders-etl") == Ref(
        "function", "orders-etl", "eu-west-1")
    assert parse_ref("lambda:orders-etl").kind == "function"
    assert parse_ref("notebook:research").kind == "notebook"
    assert parse_ref("orders-etl").kind == "name"
    with pytest.raises(_Hint):
        parse_ref(" ")


def test_destinations_are_read_forgivingly():
    assert parse_destination("internet").kind == "internet"
    assert parse_destination("https://pypi.org/simple/").label == "pypi.org (on the internet)"
    s3 = parse_destination("s3")
    assert (s3.kind, s3.service, s3.label, s3.port) == ("aws", "s3", "S3", 443)
    assert parse_destination("cloudwatch").service == "monitoring"
    assert parse_destination("com.amazonaws.us-east-1.sqs").service == "sqs"
    database = parse_destination("10.0.3.4:5432")
    assert (database.kind, database.address, database.port) == ("address", "10.0.3.4", 5432)
    assert parse_destination("8.8.8.8:53").kind == "internet"


def test_ports_and_ranges_in_words():
    assert port_words("tcp", 22, 22) == "SSH (22)"
    assert port_words("-1", None, None) == "every port"
    assert port_words("tcp", 0, 65535) == "every TCP port"
    assert port_words("6", 8000, 8080) == "TCP 8000-8080"
    assert covers("0.0.0.0/0", "10.0.0.1") and covers("10.0.0.0/16", "10.0.3.0/24")
    assert not covers("10.0.0.0/24", "10.0.3.0/24") and not covers("pl-1234", "10.0.0.0/8")
    assert usable_addresses("10.0.0.0/28") == 11
    assert short_service("com.amazonaws.us-east-1.bedrock-runtime") == "bedrock-runtime"



ALLOW_ALL_OUT = SgRule("-1", None, None, "0.0.0.0/0", "cidr")


def _acl(*entries):
    return NetworkAcl("acl-1", "vpc-1", is_default=True, entries=list(entries), subnet_ids=["subnet-a"])


def test_a_network_acl_reads_its_lines_lowest_number_first():
    acl = _acl(AclEntry(50, True, "6", 443, 443, "0.0.0.0/0", False), AclEntry(100, True, "-1", None, None,
                                                                               "0.0.0.0/0", True),
               AclEntry(100, False, "6", 1024, 65535, "0.0.0.0/0", True))
    assert acl_allows_out(acl, cidr="0.0.0.0/0", protocol="tcp", port=443).number == 50
    assert acl_allows_out(acl, cidr="0.0.0.0/0", protocol="tcp", port=80) is None
    assert acl_lets_answers_in(acl, cidr="0.0.0.0/0", protocol="tcp") is None
    stateless = _acl(AclEntry(100, True, "-1", None, None, "0.0.0.0/0", True))
    assert acl_lets_answers_in(stateless, cidr="0.0.0.0/0", protocol="tcp").number == 32767


def test_security_groups_match_ranges_prefix_lists_and_groups():
    group = SecurityGroup("sg-1", "vpc-1", outbound=[SgRule("tcp", 443, 443, "pl-s3", "prefix list"),
                                                     SgRule("tcp", 5432, 5432, "sg-db", "group")])
    assert groups_allow([group], Peer(prefix_list="pl-s3"), outbound=True, protocol="tcp", port=443)
    assert not groups_allow([group], Peer(), outbound=True, protocol="tcp", port=443)
    assert groups_allow([group], Peer(cidrs=("10.0.0.5",), group_ids=("sg-db",)), outbound=True, protocol="tcp",
                        port=5432)


def test_the_most_specific_route_wins():
    table = RouteTable("rtb-1", "vpc-1", routes=[Route("10.0.0.0/16", "local", "local"),
                                                 Route("0.0.0.0/0", "nat-1", "nat"),
                                                 Route("pl-s3", "vpce-1", "endpoint")])
    assert route_for(table, "10.0.4.4").target == "local"
    assert route_for(table, "0.0.0.0/0").target == "nat-1"
    assert route_for(table, "0.0.0.0/0", prefix_list="pl-s3").target == "vpce-1"


def _small_network(*, acl_entries=None, route_state="active"):
    entries = acl_entries if acl_entries is not None else [
        AclEntry(100, True, "-1", None, None, "0.0.0.0/0", True), AclEntry(100, False, "-1", None, None,
                                                                          "0.0.0.0/0", True)]
    return Network(
        region="us-east-1", vpcs=[Vpc("vpc-1", cidrs=["10.0.0.0/16"])],
        subnets=[Subnet("subnet-a", "vpc-1", cidr="10.0.1.0/24", free_ips=200)],
        route_tables=[RouteTable("rtb-1", "vpc-1", routes=[Route("10.0.0.0/16", "local", "local"),
                                                           Route("0.0.0.0/0", "igw-1", "internet gateway",
                                                                 route_state)], subnet_ids=["subnet-a"])],
        security_groups=[SecurityGroup("sg-1", "vpc-1", outbound=[ALLOW_ALL_OUT])],
        acls=[_acl(*entries)])


def test_an_instance_with_a_public_address_reaches_the_internet():
    instance = Source("instance", "i-1", "vpc-1", ["subnet-a"], ["sg-1"], has_public_ip=True)
    found = reach_paths(_small_network(), instance, parse_destination("internet"))
    assert found.answer == "yes" and found.paths[0].via == "internet gateway igw-1"


def test_a_stateless_acl_that_drops_the_answers_is_the_step_that_stops_it():
    entries = [AclEntry(100, True, "-1", None, None, "0.0.0.0/0", True)]
    instance = Source("instance", "i-1", "vpc-1", ["subnet-a"], ["sg-1"], has_public_ip=True)
    found = reach_paths(_small_network(acl_entries=entries), instance, parse_destination("internet"))
    stopped = found.paths[0].stopped_at
    assert found.answer == "no" and stopped.kind == "Network ACL" and "answers" in stopped.says
    assert "--ingress" in stopped.fix and "From=1024,To=65535" in stopped.fix


def test_a_route_to_something_gone_is_a_blackhole():
    instance = Source("instance", "i-1", "vpc-1", ["subnet-a"], ["sg-1"], has_public_ip=True)
    found = reach_paths(_small_network(route_state="blackhole"), instance, parse_destination("internet"))
    assert found.answer == "no" and "blackhole" in found.paths[0].stopped_at.says


def test_a_notebook_with_its_own_internet_access_skips_the_vpc():
    notebook = Source("notebook", "research", "vpc-1", ["subnet-a"], ["sg-1"], direct_internet=True)
    found = reach_paths(Network(region="us-east-1"), notebook, parse_destination("pypi.org"))
    assert found.answer == "yes" and found.paths[0].via == "SageMaker's own internet access"


def test_something_in_no_vpc_reaches_aws_but_not_a_private_address():
    function = Source("function", "notifier")
    assert reach_paths(Network(region="us-east-1"), function, parse_destination("s3")).answer == "yes"
    assert reach_paths(Network(region="us-east-1"), function, parse_destination("10.0.0.4:5432")).answer == "no"




@pytest.fixture
def aws():
    with mock_aws():
        yield seed()


@pytest.fixture
def core(aws):
    return VPCAnalyzer(region=REGION)


def test_the_network_is_read_whole(core, aws):
    network = core.network("acme-prod")
    assert [v.name for v in network.vpcs] == ["acme-prod"]
    assert {s.name for s in network.subnets} == {"public-a", "public-b", "private-a", "private-b", "data-a"}
    assert {n.name for n in network.nat_gateways} == {"nat-main", "nat-spare"}
    assert network.nat_traffic[aws["nat-main"]].processed == pytest.approx(420 * 1024 ** 3)
    assert network.metrics_read == 4 and not network.errors
    assert subnet_exit(network, aws["private-a"]).role == "private"
    assert subnet_exit(network, aws["public-b"]).role == "public"
    assert subnet_exit(network, aws["private-b"]).role == "isolated"


def test_the_findings_put_a_price_on_what_to_change(core, aws):
    network = core.network("acme-prod")
    text = "\n".join(message for _, message in network_findings(network, core.prices))
    assert "nat-spare) carried almost nothing" in text and "$32.85/month" in text
    assert "S3 traffic from" in text and "--service-name com.amazonaws.us-east-1.s3" in text
    assert "DynamoDB traffic" not in text
    region = "\n".join(message for _, message in network_findings(core.network(), core.prices))
    assert "1 Elastic IP on nothing" in region and "release-address" in region
    assert "(data-a) has 2 of 11 addresses free" in text
    assert "bastion-sg) lets SSH (22) in from anywhere" in text and "web-sg" not in text
    assert "1 network interface attached to nothing ('AWS Lambda VPC ENI-old-importer')" in text
    costs = {(c.part, c.resource): c.monthly for c in network_costs(network, VPC_PRICES)}
    assert costs[("NAT gateway data", aws["nat-main"])] == pytest.approx(81.0)


def test_a_function_in_two_subnets_reaches_out_from_one(core):
    found = core.reach("orders-etl", "internet")
    assert found.answer == "partly"
    assert [p.verdict for p in found.paths] == ["ok", "blocked"]
    assert "--nat-gateway-id" in found.paths[1].stopped_at.fix


def test_s3_without_an_endpoint_is_offered_one(core):
    found = core.reach("lambda:orders-etl", "s3")
    assert found.paths[1].stopped_at.fix.startswith("aws ec2 create-vpc-endpoint")
    assert core.reach("orders-etl", "dynamodb").answer == "yes"


def test_a_function_in_a_public_subnet_cant_use_the_internet_gateway(core):
    found = core.reach("scraper", "internet")
    assert found.answer == "no" and "never get a public address" in found.paths[0].stopped_at.says


def test_a_security_group_that_only_lets_postgres_out(core):
    assert core.reach("report-api", "pypi.org").paths[0].stopped_at.kind == "Security group"
    database = core.reach("report-api", f"{DATABASE_IP}:5432")
    assert database.answer == "no" and database.paths[0].stopped_at.kind == "Destination's security group"
    assert core.reach("orders-etl", f"{DATABASE_IP}:5432").answer == "yes"


def test_an_interface_endpoint_keeps_it_inside(core):
    found = core.reach("orders-etl", "secretsmanager")
    assert found.answer == "yes" and "interface endpoint" in found.paths[0].via


def test_sources_by_id_and_name_tag(core, aws):
    assert core.source(aws["private-a"]).kind == "subnet"
    assert core.source("bastion").kind == "instance"
    with pytest.raises(_Hint):
        core.source("nothing-called-this")


def test_a_vpc_is_found_by_name_and_a_wrong_one_suggests_names(core, aws):
    assert core.resolve_vpc("acme-prod").id == aws["vpc"]
    with pytest.raises(_Hint, match="acme-prod"):
        core.resolve_vpc("acme-prd")


class _Denied:
    """
    A CloudWatch client that refuses every read, as an account without cloudwatch:GetMetricData does.
    """

    def get_metric_data(self, **_):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "GetMetricData")




def run(capsys, fn, *args, **kwargs):
    fn(*args, **kwargs)
    return capsys.readouterr().out


@pytest.fixture
def ui(core):
    return VPCView(core, mode="text", progress="off")


def test_help_lists_every_command(ui, capsys):
    assert set(_commands(VPCView)) == {n for names in VPCView._GROUPS.values() for n in names}
    assert "reach(source" in run(capsys, ui.help)


def test_the_overview_leads_with_cost_and_risk(ui, capsys):
    out = run(capsys, ui.overview)
    assert "NAT gateways: 2 (!)" in out and "Open to the internet: 1 (!)" in out
    assert out.index("carried almost nothing") < out.index("network interface attached to nothing")
    assert "vpc_info(" in out.split("Next:")[1]


def test_vpc_info_shows_each_subnets_way_out(ui, capsys):
    out = run(capsys, ui.vpc_info, "acme-prod")
    assert "Subnets: 2 public · 2 private · 1 isolated" in out
    assert "-- Gateways and endpoints --" in out and "secretsmanager" in out


def test_reach_answers_first_and_shows_the_fix(ui, capsys):
    out = run(capsys, ui.reach, "orders-etl", to="internet")
    assert ">> Only from some of its subnets" in out and "-- The fix --" in out
    assert out.index(">> Only") < out.index("-- From subnet-")


def test_open_ports_lists_the_risky_rules_first(ui, capsys):
    out = run(capsys, ui.open_ports)
    assert out.index("bastion-sg") < out.index("web-sg") and "Risky ports: 1 (!)" in out


def test_what_cant_be_read_becomes_a_note(aws, capsys):
    core = VPCAnalyzer(region=REGION, clients={"cloudwatch": _Denied()})
    assert core.network().errors == {"NAT traffic": "AccessDenied"}
    out = run(capsys, VPCView(core, mode="text", progress="off").overview)
    assert "Its NAT traffic couldn't be read (AccessDenied)" in out


def test_an_unknown_vpc_is_a_note_not_a_traceback(ui, capsys):
    out = run(capsys, ui.vpc_info, "no-such-vpc")
    assert "No VPC 'no-such-vpc'" in out and "Traceback" not in out
