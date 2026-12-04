"""
acme's network, for the tests, the demo and the guide's figures, made in moto (EC2, Lambda, CloudWatch):

    acme-prod  10.0.0.0/16
        public-a / public-b     route to the internet gateway; nat-main sits in public-a, nat-spare in public-b
        private-a               route to nat-main: Lambda functions reach the internet through it
        private-b               route table with no way out (someone forgot it): only the DynamoDB endpoint
        data-a                  a /28 that's nearly full (two addresses free), holding the database and its replicas
    nat-main carried 420 GB in a week and there's no S3 gateway endpoint; nat-spare carried nothing
    a DynamoDB gateway endpoint on private-a and private-b; a Secrets Manager interface endpoint (private DNS on)
        whose security group lets only app-sg in
    security groups: app-sg (everything out), locked-sg (only 5432 out, to the VPC), db-sg (5432 from app-sg),
        bastion-sg (SSH from anywhere, on the bastion instance), web-sg (HTTPS from anywhere)
    a Lambda interface left over from a deleted function, in private-a
    an Elastic IP on nothing
    Lambda functions: orders-etl (private-a and private-b, app-sg: reaches the internet from one of them),
        report-api (private-a, locked-sg), scraper (public-a: an internet gateway route but no public address),
        notifier (in no VPC)

The region's default VPC (moto makes one) is left as it is.
"""

from __future__ import annotations

import io
import zipfile
from datetime import datetime, timedelta, timezone
from typing import Any

import boto3

REGION = "us-east-1"
DAYS = 7
GB = 1024 ** 3
NAT_GB_A_WEEK = 420
DATABASE_IP = "10.0.20.10"


def _tag(name: str, kind: str) -> list[dict[str, Any]]:
    return [{"ResourceType": kind, "Tags": [{"Key": "Name", "Value": name}]}]


def _zip() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("app.py", "def handler(event, context):\n    return event\n")
    return buffer.getvalue()


def _subnets(ec2: Any, vpc: str) -> dict[str, str]:
    layout = {"public-a": ("10.0.0.0/24", "us-east-1a"), "public-b": ("10.0.1.0/24", "us-east-1b"),
              "private-a": ("10.0.10.0/24", "us-east-1a"), "private-b": ("10.0.11.0/24", "us-east-1b"),
              "data-a": ("10.0.20.0/28", "us-east-1a")}
    return {name: ec2.create_subnet(VpcId=vpc, CidrBlock=cidr, AvailabilityZone=zone,
                                    TagSpecifications=_tag(name, "subnet"))["Subnet"]["SubnetId"]
            for name, (cidr, zone) in layout.items()}


def _route_table(ec2: Any, vpc: str, name: str, subnets: list[str]) -> str:
    table = ec2.create_route_table(VpcId=vpc, TagSpecifications=_tag(name, "route-table"))["RouteTable"]["RouteTableId"]
    for subnet in subnets:
        ec2.associate_route_table(RouteTableId=table, SubnetId=subnet)
    return table


def _nat(ec2: Any, subnet: str, name: str) -> str:
    allocation = ec2.allocate_address(Domain="vpc")["AllocationId"]
    return ec2.create_nat_gateway(SubnetId=subnet, AllocationId=allocation,
                                  TagSpecifications=_tag(name, "natgateway"))["NatGateway"]["NatGatewayId"]


def _routes(ec2: Any, vpc: str, subnets: dict[str, str]) -> dict[str, str]:
    igw = ec2.create_internet_gateway(TagSpecifications=_tag("acme-igw", "internet-gateway"))["InternetGateway"]
    ec2.attach_internet_gateway(InternetGatewayId=igw["InternetGatewayId"], VpcId=vpc)
    public = _route_table(ec2, vpc, "public", [subnets["public-a"], subnets["public-b"]])
    ec2.create_route(RouteTableId=public, DestinationCidrBlock="0.0.0.0/0", GatewayId=igw["InternetGatewayId"])
    nat_main = _nat(ec2, subnets["public-a"], "nat-main")
    nat_spare = _nat(ec2, subnets["public-b"], "nat-spare")
    private_a = _route_table(ec2, vpc, "private-a", [subnets["private-a"], subnets["data-a"]])
    ec2.create_route(RouteTableId=private_a, DestinationCidrBlock="0.0.0.0/0", NatGatewayId=nat_main)
    private_b = _route_table(ec2, vpc, "private-b", [subnets["private-b"]])
    return {"rtb-public": public, "rtb-private-a": private_a, "rtb-private-b": private_b, "nat-main": nat_main,
            "nat-spare": nat_spare}


def _groups(ec2: Any, vpc: str) -> dict[str, str]:
    def group(name: str) -> str:
        return ec2.create_security_group(GroupName=name, Description=name, VpcId=vpc)["GroupId"]

    groups = {name: group(name) for name in ("app-sg", "locked-sg", "db-sg", "bastion-sg", "web-sg", "endpoint-sg")}
    ec2.revoke_security_group_egress(GroupId=groups["locked-sg"], IpPermissions=[
        {"IpProtocol": "-1", "IpRanges": [{"CidrIp": "0.0.0.0/0"}]}])
    ec2.authorize_security_group_egress(GroupId=groups["locked-sg"], IpPermissions=[
        {"IpProtocol": "tcp", "FromPort": 5432, "ToPort": 5432, "IpRanges": [{"CidrIp": "10.0.0.0/16"}]}])

    def allow_in(name: str, port: int, *, cidr: str = "", source: str = "") -> None:
        peer = {"UserIdGroupPairs": [{"GroupId": groups[source]}]} if source else {"IpRanges": [{"CidrIp": cidr}]}
        ec2.authorize_security_group_ingress(GroupId=groups[name], IpPermissions=[
            {"IpProtocol": "tcp", "FromPort": port, "ToPort": port, **peer}])

    allow_in("db-sg", 5432, source="app-sg")
    allow_in("bastion-sg", 22, cidr="0.0.0.0/0")
    allow_in("web-sg", 443, cidr="0.0.0.0/0")
    allow_in("endpoint-sg", 443, source="app-sg")
    return groups


def _instances(ec2: Any, subnets: dict[str, str], groups: dict[str, str]) -> None:
    """
    The database and its replicas filling data-a, and the bastion host in public-a (instances, so their interfaces
    are attached, as an RDS database's are).
    """
    image = "ami-12c6146b"
    ec2.run_instances(ImageId=image, MinCount=1, MaxCount=1, SubnetId=subnets["data-a"],
                      SecurityGroupIds=[groups["db-sg"]], PrivateIpAddress=DATABASE_IP,
                      TagSpecifications=_tag("orders-db", "instance"))
    ec2.run_instances(ImageId=image, MinCount=8, MaxCount=8, SubnetId=subnets["data-a"],
                      SecurityGroupIds=[groups["db-sg"]], TagSpecifications=_tag("orders-db-replica", "instance"))
    ec2.run_instances(ImageId=image, MinCount=1, MaxCount=1, SubnetId=subnets["public-a"],
                      SecurityGroupIds=[groups["bastion-sg"]], TagSpecifications=_tag("bastion", "instance"))
    ec2.create_network_interface(SubnetId=subnets["private-a"], Groups=[groups["app-sg"]],
                                 Description="AWS Lambda VPC ENI-old-importer")


def _endpoints(ec2: Any, vpc: str, subnets: dict[str, str], tables: dict[str, str], groups: dict[str, str]) -> None:
    ec2.create_vpc_endpoint(VpcId=vpc, VpcEndpointType="Gateway", ServiceName=f"com.amazonaws.{REGION}.dynamodb",
                            RouteTableIds=[tables["rtb-private-a"], tables["rtb-private-b"]])
    ec2.create_vpc_endpoint(VpcId=vpc, VpcEndpointType="Interface",
                            ServiceName=f"com.amazonaws.{REGION}.secretsmanager", SubnetIds=[subnets["private-a"]],
                            SecurityGroupIds=[groups["endpoint-sg"]], PrivateDnsEnabled=True)


def _functions(subnets: dict[str, str], groups: dict[str, str]) -> None:
    iam = boto3.client("iam", region_name=REGION)
    role = iam.create_role(RoleName="acme-vpc-lambda", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
    client = boto3.client("lambda", region_name=REGION)
    placed = {"orders-etl": (["private-a", "private-b"], ["app-sg"]), "report-api": (["private-a"], ["locked-sg"]),
              "scraper": (["public-a"], ["app-sg"]), "notifier": ([], [])}
    for name, (where, sgs) in placed.items():
        vpc = {"VpcConfig": {"SubnetIds": [subnets[s] for s in where], "SecurityGroupIds": [groups[g] for g in sgs]}}
        client.create_function(FunctionName=name, Runtime="python3.12", Role=role, Handler="app.handler",
                               Code={"ZipFile": _zip()}, **(vpc if where else {}))


def _traffic(nat_id: str, now: datetime) -> None:
    cloudwatch = boto3.client("cloudwatch", region_name=REGION)
    per_day = NAT_GB_A_WEEK * GB / DAYS
    data = []
    for day in range(DAYS):
        stamp = now - timedelta(days=day, hours=1)
        for metric, share in (("BytesInFromSource", 0.25), ("BytesInFromDestination", 0.75)):
            data.append({"MetricName": metric, "Timestamp": stamp, "Value": per_day * share, "Unit": "Bytes",
                         "Dimensions": [{"Name": "NatGatewayId", "Value": nat_id}]})
    cloudwatch.put_metric_data(Namespace="AWS/NATGateway", MetricData=data)


def seed(now: datetime | None = None) -> dict[str, str]:
    """
    Makes acme's network in moto (inside a mock_aws()) and returns the IDs it made by name.
    """
    now = now or datetime.now(timezone.utc)
    ec2 = boto3.client("ec2", region_name=REGION)
    vpc = ec2.create_vpc(CidrBlock="10.0.0.0/16", TagSpecifications=_tag("acme-prod", "vpc"))["Vpc"]["VpcId"]
    subnets = _subnets(ec2, vpc)
    tables = _routes(ec2, vpc, subnets)
    groups = _groups(ec2, vpc)
    _instances(ec2, subnets, groups)
    _endpoints(ec2, vpc, subnets, tables, groups)
    idle = ec2.allocate_address(Domain="vpc")
    _functions(subnets, groups)
    _traffic(tables["nat-main"], now)
    return {"vpc": vpc, **subnets, **tables, **groups, "idle-eip": idle["AllocationId"]}
