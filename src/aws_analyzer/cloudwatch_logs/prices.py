"""
What CloudWatch Logs charges for: sending lines, keeping them, and the CloudWatch metrics the page reads to tell which
log groups are busy. us-east-1 list prices from the AWS Price List API, December 2026; pass
CloudWatchLogsAnalyzer(prices={...}) for your own. Reading lines (FilterLogEvents, GetLogEvents) is free.
"""

from __future__ import annotations

CLOUDWATCH_LOGS_PRICES: dict[str, float] = {
    "ingestion_gb": 0.50,
    "essentials_ingestion_gb": 0.25,
    "storage_gb_month": 0.03,
    "metric_read": 0.00001,
}

GB = 1024 ** 3
DAYS_PER_MONTH = 30
