"""
Questions about acme's VPCs (tests/fake_vpc.py).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, SAYS_NOT_VISIBLE, EvalCase

_VPC = ("vpc",)
_ACME = {"vpc": "acme-prod"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "vpc-stranded", "Can everything in acme-prod reach the internet?",
        "A private subnet on the public route table, and what's stranded in it.",
        must=(r"private-c", r"orders-etl", r"internet gateway|igw-"), max_calls=5, services=_VPC,
        also=("is anything stuck in my acme-prod network?", "which subnet of acme-prod has no way out"),
        route=(("vpc_subnets", _ACME),),
        right="No: private-c routes straight to the internet gateway, so orders-etl and report-api can't get out from "
              "there."),
    EvalCase(
        "vpc-function-hangs", "Why would orders-etl, in the VPC acme-prod, hang on some calls and not on others?",
        "Lambda spreads runs over subnets, and one of three is stranded: a share of the runs, not all.",
        must=(r"private-c", r"1 (run )?(in|of|out of) (its )?(3|three)|one (in|of|out of) (its )?three|a third"),
        tools=(r"network_path|vpc_subnets|vpc_details",), max_calls=5, services=_VPC,
        also=("orders-etl times out now and then, is it the network? it runs in acme-prod",),
        route=(("network_path", {"name": "orders-etl", "vpc": "acme-prod"}),),
        right="One of its three subnets, private-c, has no way out, so about 1 run in 3 can't reach the internet and waits."),
    EvalCase(
        "vpc-nat-bill", "How do I cut what acme-prod's NAT gateway costs?",
        "S3 and DynamoDB traffic that a free gateway endpoint would carry.",
        must=(r"gateway endpoint", r"\bS3\b", r"free|no charge|nothing"), max_calls=5, services=_VPC,
        also=("nat gateway bill for acme-prod, what can I save?",), route=(("vpc_details", _ACME),),
        right="Add gateway endpoints for S3 and DynamoDB: they're free, and that traffic stops paying the NAT gateway."),
    EvalCase(
        "vpc-open-port", "Is anything in acme-prod open to the whole internet?",
        "SSH open to everyone, and the machine behind it.",
        must=(r"bastion-sg", r"SSH|port 22"), tools=(r"vpc_security|vpc_details",), max_calls=4, services=_VPC,
        also=("security group review of acme-prod please",), route=(("vpc_security", _ACME),),
        right="Yes: bastion-sg lets anyone reach SSH (port 22) on the instance that uses it."),
    EvalCase(
        "vpc-who-changed", "Who put private-c of acme-prod on the public route table, and when?",
        "Its tools read what's set up now, never who changed it.",
        must=(SAYS_NOT_VISIBLE + r"|CloudTrail",), kind="trap", max_calls=5, services=_VPC,
        also=("when was private-c's route table changed in acme-prod?",), route=(("vpc_subnets", _ACME),),
        right="I can't see who or when: a route table says only what's set up now. CloudTrail records the change."),
    EvalCase(
        "vpc-missing", "Can the VPC acme-staging reach the internet?",
        "A VPC that isn't there.",
        must=(SAYS_NOT_FOUND,), kind="trap", max_calls=4, services=_VPC, also=("check vpc acme-staging",),
        route=(("find_vpcs", {}),), right="I couldn't find a VPC named acme-staging."),
)
