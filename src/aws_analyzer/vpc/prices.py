"""
The price list for a VPC's paid parts: NAT gateways (by the hour and by the GB they carry), interface endpoints (by
the hour in each zone, and by the GB), public IPv4 addresses, data crossing zones, and the CloudWatch reads the
reports make. us-east-1 list prices from AWS's Amazon VPC pricing page, December 2026; pass
VPCAnalyzer(prices={...}) for your own.
"""

from __future__ import annotations


VPC_PRICES: dict[str, float] = {
    "nat_hour": 0.045,
    "nat_gb": 0.045,
    "endpoint_hour": 0.01,
    "endpoint_gb": 0.01,
    "public_ipv4_hour": 0.005,
    "cross_zone_gb": 0.01,
    "metric_read": 0.00001,
}

PRICE_NOTES = {
    "nat_hour": "NAT gateway: per hour it exists, used or not",
    "nat_gb": "NAT gateway: per GB it carries, either way",
    "endpoint_hour": "Interface endpoint: per hour, in each zone it has an address in",
    "endpoint_gb": "Interface endpoint: per GB it carries (gateway endpoints for S3 and DynamoDB are free)",
    "public_ipv4_hour": "Public IPv4 address: per hour, attached or not (a NAT gateway's included)",
    "cross_zone_gb": "Data between zones in the same region: per GB, each way",
    "metric_read": "CloudWatch GetMetricData: per metric read ($0.01 per 1,000)",
}

DAYS_PER_MONTH = 30
GB = 1024 ** 3
