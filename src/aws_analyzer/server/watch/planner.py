"""
Which CloudWatch metrics to ask for, in as few GetMetricData calls as hold them: every due thing's metrics together, a
batch per region, METRICS_PER_CALL to a batch. CloudWatch bills each metric asked for, not each minute it returns, so a
whole hour of a metric costs what its last minute does. Pure.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from .model import CHART_MINUTES, MINUTE, Metric

METRICS_PER_CALL = 500
METRIC_PRICE = 0.00001
MINUTES_PER_HOUR = 60


@dataclass(frozen=True)
class Asked:
    """
    One metric in a batch: whose it is and which.
    """

    tile_id: str
    metric: Metric


@dataclass(frozen=True)
class Batch:
    """
    The metrics one GetMetricData call asks for, all in one region.
    """

    region: str
    asked: list[Asked]

    def queries(self) -> list[dict[str, Any]]:
        """
        The call's MetricDataQueries, with IDs m0, m1, ... in the order of `asked`.
        """
        return [_query(place, each.metric) for place, each in enumerate(self.asked)]


def _query(place: int, metric: Metric) -> dict[str, Any]:
    dimensions = [{"Name": name, "Value": value} for name, value in metric.dimensions.items()]
    where = {"Namespace": metric.namespace, "MetricName": metric.name, "Dimensions": dimensions}
    return {"Id": f"m{place}", "MetricStat": {"Metric": where, "Period": 60, "Stat": metric.stat}}


def plan_batches(wanted: list[tuple[str, str, list[Metric]]]) -> list[Batch]:
    """
    The calls that read every (tile ID, region, metrics) wanted.
    """
    by_region: dict[str, list[Asked]] = {}
    for tile_id, region, metrics in wanted:
        by_region.setdefault(region, []).extend(Asked(tile_id, metric) for metric in metrics)
    batches = []
    for region, asked in by_region.items():
        for start in range(0, len(asked), METRICS_PER_CALL):
            batches.append(Batch(region, asked[start:start + METRICS_PER_CALL]))
    return batches


def chart_window(now: datetime) -> tuple[datetime, datetime]:
    """
    The last CHART_MINUTES whole minutes, the one under way included: from when, until when.
    """
    until = now.astimezone(timezone.utc).replace(second=0, microsecond=0) + MINUTE
    return until - timedelta(minutes=CHART_MINUTES), until


def by_minute(points: dict[datetime, float], since: datetime) -> list[float | None]:
    """
    A metric's points as CHART_MINUTES values, oldest first, None for a minute without one.
    """
    values: list[float | None] = [None] * CHART_MINUTES
    for moment, value in points.items():
        place = int((moment - since).total_seconds() // 60)
        if 0 <= place < CHART_MINUTES:
            values[place] = value
    return values


def watching_cost(metrics: int, hours: int) -> float:
    """
    What reading `metrics` metrics once a minute costs for `hours` hours, in USD.
    """
    return metrics * hours * MINUTES_PER_HOUR * METRIC_PRICE
