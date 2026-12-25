"""
What Redshift charges for: a provisioned cluster's nodes by the hour, Serverless compute by the RPU-hour its queries
use, and managed storage by the GB a month. us-east-1 list prices from the AWS Price List API (AmazonRedshift), read in
December 2026; pass RedshiftAnalyzer(prices={...}) for your own. Reserved nodes cost less than these.
"""

from __future__ import annotations

from dataclasses import dataclass

REDSHIFT_PRICES: dict[str, float] = {
    "rg.large": 0.3801,
    "rg.xlarge": 0.7602,
    "rg.4xlarge": 3.04267,
    "rg.12xlarge": 9.128,
    "ra3.large": 0.543,
    "ra3.xlplus": 1.086,
    "ra3.4xlarge": 3.26,
    "ra3.16xlarge": 13.04,
    "dc2.large": 0.25,
    "dc2.8xlarge": 4.80,
    "rpu_hour": 0.375,
    "storage_gb_month": 0.024,
    "metric_read": 0.00001,
}


@dataclass(frozen=True)
class NodeType:
    """
    What one node has: vCPUs, memory (GiB), and whether its data is on managed storage, billed by the GB.
    """

    vcpus: int
    memory_gb: int
    has_managed_storage: bool = True


NODE_TYPES: dict[str, NodeType] = {
    "rg.large": NodeType(2, 16),
    "rg.xlarge": NodeType(4, 32),
    "rg.4xlarge": NodeType(16, 128),
    "rg.12xlarge": NodeType(48, 384),
    "ra3.large": NodeType(2, 16),
    "ra3.xlplus": NodeType(4, 32),
    "ra3.4xlarge": NodeType(12, 96),
    "ra3.16xlarge": NodeType(48, 384),
    "dc2.large": NodeType(2, 15, has_managed_storage=False),
    "dc2.8xlarge": NodeType(32, 244, has_managed_storage=False),
}

SAME_SIZE_NEWER = {"ra3.large": "rg.large", "ra3.xlplus": "rg.xlarge", "ra3.16xlarge": "rg.12xlarge"}
"""
The RG (Graviton) node with the same vCPUs and memory as an RA3 one, at a lower price.
"""

RETIRED_FAMILIES = ("dc1", "dc2", "ds2")
"""
Node families AWS no longer offers (DC2, the last of them, since November 2026).
"""
