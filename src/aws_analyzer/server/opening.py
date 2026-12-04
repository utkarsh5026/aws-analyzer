"""
Which commands the page runs as soon as they're opened: the lists of a service's things (its knowledge bases, models,
tables, queues ...), which need nothing typed and read only cheap listing calls. Their report shows at once, with a
filter box over it, so a list's `match=` isn't asked before it runs: the page narrows the rows as you type.

Commands about one thing (they read what `use()` picked), commands that act (ask, set, sweep) and anything needing an
argument wait for Run, as before.
"""

from __future__ import annotations

FILTER_PARAMETER = "match"

RUNS_ON_OPEN: dict[str, frozenset[str]] = {
    "bedrock_chat": frozenset({"kbs", "models", "inference_profiles", "fields"}),
    "bedrock_kb": frozenset({"kbs", "models"}),
    "s3": frozenset({"buckets", "overview", "downloads"}),
    "lambda_functions": frozenset({"functions"}),
    "dynamodb": frozenset({"tables"}),
    "stepfunctions": frozenset({"overview"}),
    "apigateway": frozenset({"apis"}),
    "messaging": frozenset({"overview", "dead_letters"}),
    "athena": frozenset({"overview", "catalog", "crawlers", "queries", "failures", "expensive"}),
    "opensearch": frozenset({"overview"}),
    "sagemaker_env": frozenset({"instance", "disk", "envs", "running", "training_jobs", "endpoints", "pipelines"}),
    "vpc": frozenset({"overview", "open_ports"}),
}


def runs_on_open(service: str) -> frozenset[str]:
    """
    The commands of a service the page runs when they're opened (none for a service not listed).
    """
    return RUNS_ON_OPEN.get(service, frozenset())
