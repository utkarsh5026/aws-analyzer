"""
How CloudWatch names an API's metrics, which depends on its kind: for whatever reads them, the analyzer's days and
Watch's minutes.
"""

from __future__ import annotations

from ..models import Api

COUNT_METRICS = {
    "REST": {"requests": "Count", "errors_4xx": "4XXError", "errors_5xx": "5XXError"},
    "HTTP": {"requests": "Count", "errors_4xx": "4xx", "errors_5xx": "5xx"},
    "WEBSOCKET": {"requests": "MessageCount", "errors_4xx": "ClientError", "errors_5xx": "ExecutionError",
                  "connections": "ConnectCount"},
}


def count_metrics(api: Api) -> dict[str, str]:
    """
    The metrics that count an API's requests and errors, by what they count: {'errors_5xx': '5XXError', ...}.
    """
    return COUNT_METRICS.get(api.kind, COUNT_METRICS["REST"])


def metric_dimensions(api: Api, stage: str | None) -> dict[str, str]:
    """
    How CloudWatch names an API's metrics: a REST API by its name, an HTTP or WebSocket API by its ID, with the stage
    when one is asked for.
    """
    dimensions = {"ApiName": api.name} if api.kind == "REST" else {"ApiId": api.id}
    if stage:
        dimensions["Stage"] = stage
    return dimensions
