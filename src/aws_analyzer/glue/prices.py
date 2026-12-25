"""
What AWS Glue charges for a job: DPU-hours, by the second a run takes (at least a minute, or ten on Glue 0.9 and 1.0). A DPU
is 4 vCPUs and 16 GB of memory. us-east-1 list prices from the AWS Price List API (AWSGlue), read in December 2026; pass
GlueAnalyzer(prices={...}) for your own. Glue 6.0 and later cost less than the versions before, and less again on Graviton
workers. Storage, requests and data transfer aren't in it.
"""

from __future__ import annotations

GLUE_PRICES: dict[str, float] = {
    "dpu_hour": 0.44,
    "flex_dpu_hour": 0.29,
    "memory_dpu_hour": 0.52,
    "ray_dpu_hour": 0.44,
    "python_shell_dpu_hour": 0.44,
    "v6_dpu_hour": 0.308,
    "v6_flex_dpu_hour": 0.203,
    "v6_memory_dpu_hour": 0.364,
    "v6_graviton_dpu_hour": 0.277,
    "v6_graviton_memory_dpu_hour": 0.328,
    "metric_read": 0.00001,
}

WORKER_DPUS: dict[str, float] = {
    "Standard": 1.0,
    "G.025X": 0.25,
    "G.1X": 1.0,
    "G.2X": 2.0,
    "G.4X": 4.0,
    "G.8X": 8.0,
    "G.12X": 12.0,
    "G.16X": 16.0,
    "R.1X": 1.0,
    "R.2X": 2.0,
    "R.4X": 4.0,
    "R.8X": 8.0,
    "Z.2X": 2.0,
}
"""
How many DPUs one worker of each type counts as. A type ending in .GRAVITON counts as the one it's named after.
"""

GRAVITON = ".GRAVITON"
MINIMUM_SECONDS = 60
OLD_MINIMUM_SECONDS = 600
OLD_MINIMUM_VERSIONS = ("0.9", "1.0")
