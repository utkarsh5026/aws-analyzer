"""
Small helpers for VPCs, pure: reading what a user passes for a VPC (an ID, a name, an ARN or a console link), a
resource's Name tag, and what each kind of network interface is called in words.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

VPC_ID_RE = re.compile(r"\bvpc-[0-9a-f]{8,17}\b")
ARN_RE = re.compile(r"arn:aws[\w-]*:ec2:(?P<region>[\w-]+):\d*:vpc/(?P<id>vpc-[0-9a-f]+)")
CONSOLE_REGION_RE = re.compile(r"[?&]region=(?P<region>[a-z]{2}(?:-[a-z]+)+-\d)")

KIND_WORDS = {
    "lambda": ("Lambda function", "Lambda functions"),
    "opensearch": ("OpenSearch domain", "OpenSearch domains"),
    "sagemaker": ("SageMaker notebook or app", "SageMaker notebooks and apps"),
    "instance": ("EC2 instance", "EC2 instances"),
    "load_balancer": ("load balancer", "load balancers"),
    "rds": ("RDS database", "RDS databases"),
    "ecs": ("ECS task", "ECS tasks"),
    "efs": ("EFS mount target", "EFS mount targets"),
    "nat": ("NAT gateway", "NAT gateways"),
    "endpoint": ("VPC endpoint", "VPC endpoints"),
    "other": ("other interface", "other interfaces"),
}

INFRASTRUCTURE = frozenset({"nat", "endpoint"})
NEEDS_A_WAY_OUT = frozenset({"lambda", "instance", "sagemaker", "ecs"})


@dataclass
class VpcRef:
    """
    What a user named: a VPC's ID, or else its name, and the region the ARN or link named ('' when it named none).
    """

    id: str
    name: str
    region: str = ""


def parse_vpc_ref(ref: str) -> VpcRef:
    """
    'vpc-0a1b2c3d', 'arn:aws:ec2:us-east-1:123456789012:vpc/vpc-0a1b2c3d', a console link or a Name tag ('acme-prod').
    """
    text = (ref or "").strip()
    arn = ARN_RE.search(text)
    if arn:
        return VpcRef(arn["id"], "", arn["region"])
    found = VPC_ID_RE.search(text)
    if found:
        region = CONSOLE_REGION_RE.search(text)
        return VpcRef(found.group(0), "", region["region"] if region else "")
    return VpcRef("", text)


def name_tag(item: dict[str, Any]) -> str:
    """
    A resource's Name tag, '' when it has none.
    """
    for tag in item.get("Tags") or []:
        if tag.get("Key") == "Name":
            return str(tag.get("Value") or "")
    return ""


def tags_of(item: dict[str, Any]) -> dict[str, str]:
    """
    A resource's tags as a dict.
    """
    return {str(tag.get("Key")): str(tag.get("Value") or "") for tag in item.get("Tags") or [] if tag.get("Key")}


def kind_words(kind: str, count: int = 1) -> str:
    """
    'Lambda function', or with a count other than one 'Lambda functions'.
    """
    one, many = KIND_WORDS.get(kind, KIND_WORDS["other"])
    return one if count == 1 else many


def count_words(kind: str, count: int) -> str:
    """
    '2 Lambda functions', '1 OpenSearch domain'.
    """
    return f"{count:,} {kind_words(kind, count)}"


def subnet_size(cidr: str) -> int:
    """
    How many addresses a subnet's range gives things in it: the range's size less the five AWS keeps.
    """
    try:
        prefix = int(cidr.rsplit("/", 1)[1])
    except (IndexError, ValueError):
        return 0
    return max(0, 2 ** (32 - prefix) - 5)


def region_flag(region: str) -> str:
    """
    ' --region us-east-1' for a command, '' when the region isn't known.
    """
    return f" --region {region}" if region else ""
