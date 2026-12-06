"""
acme's production VPC, for the tests, the demo and the guide's figures, made in moto with its NAT gateway's
CloudWatch numbers (moto keeps AWS/NATGateway metrics put with PutMetricData).

    acme-prod      10.20.0.0/16 in three zones, an internet gateway, one NAT gateway (in public-a)
      public-a/b   routed to the internet gateway; the NAT gateway sits in public-a
      private-a/b  routed through the NAT gateway: orders-etl, report-api and the search domain run there
      private-c    routed straight to the internet gateway, so orders-etl and report-api can't get out from it
      private-d    a /28 with no route table of its own (the main one, no route out), nothing in it
    no S3 gateway endpoint, so S3 traffic pays the NAT; a secrets-manager interface endpoint with private DNS off
    bastion-sg     lets SSH in from anywhere, used by the bastion instance in public-a
    sandbox        a second VPC with nothing in it
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import boto3

REGION = "us-east-1"

DAYS = 30

NAT_GB_A_DAY = [3.1, 2.8, 3.4, 4.0, 3.6, 2.2, 2.0, 3.3, 3.9, 4.4, 4.1, 3.7, 2.4, 2.1, 3.5, 4.2, 4.6, 4.3, 3.8, 2.6,
                2.3, 3.6, 4.5, 5.1, 4.8, 4.0, 2.7, 2.5, 3.9, 4.7]

GB = 1024 ** 3

LAMBDA_UUID = "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d"


def _tags(kind: str, name: str) -> list[dict[str, Any]]:
    return [{"ResourceType": kind, "Tags": [{"Key": "Name", "Value": name}]}]


def _subnet(ec2: Any, vpc: str, cidr: str, zone: str, name: str) -> str:
    made = ec2.create_subnet(VpcId=vpc, CidrBlock=cidr, AvailabilityZone=zone,
                             TagSpecifications=_tags("subnet", name))
    return made["Subnet"]["SubnetId"]


def _table(ec2: Any, vpc: str, name: str, subnets: list[str], **route: str) -> str:
    table = ec2.create_route_table(VpcId=vpc, TagSpecifications=_tags("route-table", name))["RouteTable"]
    if route:
        ec2.create_route(RouteTableId=table["RouteTableId"], DestinationCidrBlock="0.0.0.0/0", **route)
    for subnet in subnets:
        ec2.associate_route_table(RouteTableId=table["RouteTableId"], SubnetId=subnet)
    return table["RouteTableId"]


def _lambda_eni(ec2: Any, subnet: str, function: str, group: str) -> None:
    ec2.create_network_interface(SubnetId=subnet, Groups=[group],
                                 Description=f"AWS Lambda VPC ENI-{function}-{LAMBDA_UUID}")


def _nat_traffic(cloudwatch: Any, nat: str, now: datetime) -> None:
    """
    A month of NAT traffic, a point a day, split between the two directions CloudWatch counts.
    """
    today = now.replace(hour=12, minute=0, second=0, microsecond=0)
    data = []
    for back, gb in enumerate(reversed(NAT_GB_A_DAY)):
        day = today - timedelta(days=back)
        for name, share in (("BytesOutToDestination", 0.3), ("BytesOutToSource", 0.7)):
            data.append({"MetricName": name, "Dimensions": [{"Name": "NatGatewayId", "Value": nat}],
                         "Timestamp": day, "Value": gb * share * GB, "Unit": "Bytes"})
    for first in range(0, len(data), 20):
        cloudwatch.put_metric_data(Namespace="AWS/NATGateway", MetricData=data[first:first + 20])


def seed(now: datetime | None = None) -> dict[str, str]:
    """
    Makes acme-prod and sandbox in moto, and returns the IDs the tests look for.
    """
    now = now or datetime.now(timezone.utc)
    ec2 = boto3.client("ec2", region_name=REGION)
    vpc = ec2.create_vpc(CidrBlock="10.20.0.0/16", TagSpecifications=_tags("vpc", "acme-prod"))["Vpc"]["VpcId"]
    ec2.create_vpc(CidrBlock="10.90.0.0/16", TagSpecifications=_tags("vpc", "sandbox"))
    ids = {"vpc": vpc}
    for name, cidr, zone in (("public-a", "10.20.0.0/24", "a"), ("public-b", "10.20.1.0/24", "b"),
                             ("private-a", "10.20.10.0/24", "a"), ("private-b", "10.20.11.0/24", "b"),
                             ("private-c", "10.20.12.0/24", "c"), ("private-d", "10.20.20.0/28", "c")):
        ids[name] = _subnet(ec2, vpc, cidr, f"{REGION}{zone}", name)
    igw = ec2.create_internet_gateway(TagSpecifications=_tags("internet-gateway", "acme-igw"))
    ids["igw"] = igw["InternetGateway"]["InternetGatewayId"]
    ec2.attach_internet_gateway(InternetGatewayId=ids["igw"], VpcId=vpc)
    ids["public"] = _table(ec2, vpc, "public", [ids["public-a"], ids["public-b"], ids["private-c"]],
                           GatewayId=ids["igw"])
    address = ec2.allocate_address(Domain="vpc")["AllocationId"]
    nat = ec2.create_nat_gateway(SubnetId=ids["public-a"], AllocationId=address,
                                 TagSpecifications=_tags("natgateway", "acme-nat-a"))
    ids["nat"] = nat["NatGateway"]["NatGatewayId"]
    ids["private"] = _table(ec2, vpc, "private", [ids["private-a"], ids["private-b"]], NatGatewayId=ids["nat"])
    lambdas = ec2.create_security_group(GroupName="lambda-sg", Description="Lambda functions", VpcId=vpc)["GroupId"]
    ec2.authorize_security_group_egress(GroupId=lambdas, IpPermissions=[
        {"IpProtocol": "tcp", "FromPort": 443, "ToPort": 443, "IpRanges": [{"CidrIp": "0.0.0.0/0"}]}])
    bastion = ec2.create_security_group(GroupName="bastion-sg", Description="Bastion", VpcId=vpc)["GroupId"]
    ec2.authorize_security_group_ingress(GroupId=bastion, IpPermissions=[
        {"IpProtocol": "tcp", "FromPort": 22, "ToPort": 22, "IpRanges": [{"CidrIp": "0.0.0.0/0"}]}])
    ids.update({"lambda_sg": lambdas, "bastion_sg": bastion})
    for function in ("orders-etl", "report-api"):
        for subnet in ("private-a", "private-b", "private-c"):
            _lambda_eni(ec2, ids[subnet], function, lambdas)
    for subnet in ("private-a", "private-b"):
        ec2.create_network_interface(SubnetId=ids[subnet], Groups=[lambdas], Description="ES search")
    image = ec2.describe_images()["Images"][0]["ImageId"]
    ec2.run_instances(ImageId=image, MinCount=1, MaxCount=1, NetworkInterfaces=[
        {"DeviceIndex": 0, "SubnetId": ids["public-a"], "Groups": [bastion], "AssociatePublicIpAddress": True}],
                      TagSpecifications=_tags("instance", "bastion"))
    endpoint = ec2.create_vpc_endpoint(VpcId=vpc, ServiceName=f"com.amazonaws.{REGION}.secretsmanager",
                                       VpcEndpointType="Interface", SubnetIds=[ids["private-a"], ids["private-b"]],
                                       PrivateDnsEnabled=False)
    ids["endpoint"] = endpoint["VpcEndpoint"]["VpcEndpointId"]
    _nat_traffic(boto3.client("cloudwatch", region_name=REGION), ids["nat"], now)
    return ids
