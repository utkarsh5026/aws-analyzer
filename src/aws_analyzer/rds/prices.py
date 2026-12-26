"""
What RDS and Aurora cost, us-east-1 list prices read from the AWS Price List API on 2026-12-26: storage and IOPS, Aurora
Serverless's capacity units, Extended Support, and each instance family's hourly price, vCPUs and memory. `prices=` on
RDSAnalyzer overrides any of them, an instance class by its name ('db.m7g.large': 0.15).
"""

from __future__ import annotations

from dataclasses import dataclass

RDS_PRICES: dict[str, float] = {
    "gp2_gb_month": 0.115,
    "gp3_gb_month": 0.115,
    "io1_gb_month": 0.125,
    "io2_gb_month": 0.125,
    "standard_gb_month": 0.10,
    "provisioned_iops_month": 0.10,
    "gp3_iops_month": 0.02,
    "gp3_mbps_month": 0.08,
    "aurora_gb_month": 0.10,
    "aurora_million_ios": 0.20,
    "aurora_optimized_gb_month": 0.225,
    "acu_hour": 0.12,
    "acu_optimized_hour": 0.16,
    "extended_vcpu_hour": 0.10,
    "extended_vcpu_hour_year_3": 0.20,
    "extended_acu_hour": 0.085,
    "extended_acu_hour_year_3": 0.17,
    "metric_read": 0.00001,
}
"""
USD: a month per GB, IOPS or MB/s, an hour per ACU or vCPU. Aurora's IO is per million requests, and `metric_read` is one
metric read from CloudWatch.
"""

AURORA_OPTIMIZED_TIMES = 1.3
"""
How much more an Aurora instance costs with I/O-Optimized storage, which charges nothing for requests.
"""


@dataclass(frozen=True)
class Family:
    """
    An instance family by its .large: memory in GB, and USD an hour in one zone for MySQL and MariaDB, for PostgreSQL and
    for Aurora, then for a whole three-instance Multi-AZ cluster. None is a price the family hasn't got.
    """

    memory_gb: float
    mysql: float | None = None
    postgres: float | None = None
    aurora: float | None = None
    trio: float | None = None


FAMILIES: dict[str, Family] = {
    "c6gd": Family(4, trio=0.477),
    "m3": Family(7.5, 0.185, 0.195),
    "m4": Family(8, 0.175, 0.182),
    "m5": Family(8, 0.171, 0.178),
    "m5d": Family(8, 0.2095, 0.2095, trio=0.585),
    "m6g": Family(8, 0.152, 0.159),
    "m6gd": Family(8, 0.1867, 0.1867, trio=0.522),
    "m6i": Family(8, 0.171, 0.178),
    "m6id": Family(8, 0.2242, 0.2242, trio=0.6726),
    "m6idn": Family(8, 0.295, 0.295, trio=0.885),
    "m6in": Family(8, 0.2582, 0.2582),
    "m7g": Family(8, 0.1685, 0.1685),
    "m7i": Family(8, 0.178, 0.178),
    "m8a": Family(8, 0.2149, 0.2149),
    "m8g": Family(8, 0.168, 0.168),
    "m8gd": Family(8, 0.1976, 0.1976, trio=0.5928),
    "m9g": Family(8, 0.1831, 0.1831),
    "r3": Family(15.25, 0.24, 0.25, 0.29),
    "r4": Family(15.25, 0.24, 0.25, 0.29),
    "r5": Family(16, 0.24, 0.25, 0.29),
    "r5b": Family(16, 0.296, 0.296),
    "r5d": Family(16, 0.2857, 0.2857, trio=0.804),
    "r6g": Family(16, 0.2148, 0.225, 0.26),
    "r6gd": Family(16, 0.2571, 0.2571, 0.312, trio=0.7224),
    "r6i": Family(16, 0.24, 0.25, 0.29),
    "r6id": Family(16, 0.2982, 0.2982, 0.348, trio=0.8946),
    "r6idn": Family(16, 0.3876, 0.3876, trio=1.163),
    "r6in": Family(16, 0.3459, 0.3459),
    "r7g": Family(16, 0.239, 0.239, 0.276),
    "r7i": Family(16, 0.25, 0.25, 0.29),
    "r8a": Family(16, 0.3019, 0.3019, 0.3502),
    "r8g": Family(16, 0.239, 0.239, 0.276),
    "r8gd": Family(16, 0.273, 0.273, 0.312, trio=0.819),
    "r9g": Family(16, 0.2402, 0.2402, 0.2774),
    "t2": Family(8, 0.136, 0.145, 0.164),
    "t3": Family(8, 0.136, 0.145, 0.164),
    "t4g": Family(8, 0.129, 0.129, 0.146),
    "x2g": Family(32, 0.326, 0.326, 0.377),
    "x2iedn": Family(64, 0.951, 0.951, trio=2.853),
}
"""
The families RDS and Aurora run on. Bigger sizes cost, and hold, as many times the .large as they're bigger.
"""

SIZES_IN_LARGES = {"micro": 0.125, "small": 0.25, "medium": 0.5, "large": 1.0, "xlarge": 2.0}
"""
The sizes that aren't '<n>xlarge', in .larges.
"""
