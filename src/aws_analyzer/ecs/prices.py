"""
What Fargate charges for: the vCPUs and memory a task asks for, by the second it runs, and storage past the 20 GB each
task has free. us-east-1 list prices from the AWS Price List API (AmazonECS), read in December 2026; pass
ECSAnalyzer(prices={...}) for your own. ECS itself is free: tasks on EC2 instances cost what the instances do.
"""

from __future__ import annotations

ECS_PRICES: dict[str, float] = {
    "vcpu_hour": 0.04048,
    "gb_hour": 0.004445,
    "arm_vcpu_hour": 0.03238,
    "arm_gb_hour": 0.00356,
    "storage_gb_hour": 0.000111,
    "metric_read": 0.00001,
}

CPU_UNITS = 1024
MB_PER_GB = 1024
FREE_STORAGE_GB = 20

FARGATE_SIZES: dict[int, tuple[int, ...]] = {
    256: (512, 1024, 2048),
    512: tuple(range(1024, 4096 + 1, 1024)),
    1024: tuple(range(2048, 8192 + 1, 1024)),
    2048: tuple(range(4096, 16384 + 1, 1024)),
    4096: tuple(range(8192, 30720 + 1, 1024)),
    8192: tuple(range(16384, 61440 + 1, 4096)),
    16384: tuple(range(32768, 122880 + 1, 8192)),
}
"""
The memory (MB) a Fargate task can have for each number of CPU units.
"""
