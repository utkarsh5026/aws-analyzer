"""
The price list for what a VPC bills: NAT gateways by the hour and by the gigabyte they process, public IPv4 addresses
by the hour (in use or idle), interface endpoints by the hour in each Availability Zone and by the gigabyte, and the
CloudWatch reads the reports make. Gateway endpoints (S3 and DynamoDB), subnets, route tables, security groups and
network ACLs are free. us-east-1 list prices, read 2026-12-03 from the AWS Price List API (AmazonEC2's NAT Gateway
products, effective 2026-12-01; AmazonVPC, 2026-11-17; AmazonCloudWatch); pass VPCAnalyzer(prices={...}) for your own.
"""

from __future__ import annotations


VPC_PRICES: dict[str, float] = {
    "nat_hour": 0.045,
    "nat_gb": 0.045,
    "public_ipv4_hour": 0.005,
    "endpoint_hour": 0.01,
    "endpoint_gb": 0.01,
    "metric_read": 0.00001,
}

PRICE_NOTES = {
    "nat_hour": "NAT gateway: per hour it exists ($32.85 a month), whether or not anything goes through it",
    "nat_gb": "NAT gateway: per GB it processes, in either direction ($0.045)",
    "public_ipv4_hour": "Public IPv4 address: per hour, in use or idle ($3.65 a month)",
    "endpoint_hour": "Interface endpoint: per hour in each Availability Zone it's in ($7.30 a month each)",
    "endpoint_gb": "Interface endpoint: per GB it processes ($0.01)",
    "metric_read": "CloudWatch GetMetricData: per metric read ($0.01 per 1,000)",
}
