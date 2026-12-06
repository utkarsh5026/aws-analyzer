"""
A fake AWS Compute Optimizer (moto has none) answering GetLambdaFunctionRecommendations for acme's Lambda functions,
every request and answer checked against the service model (fake_stepfunctions' _Checked). `opted_in=False` answers
OptInRequiredException, as Compute Optimizer does until it's turned on for the account.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from botocore.exceptions import ClientError

from fake_stepfunctions import _Checked

ACCOUNT = "123456789012"
REGION = "us-east-1"
REFRESHED = datetime(2026, 12, 5, 6, 0, tzinfo=timezone.utc)


def function_arn(name: str, region: str = REGION) -> str:
    return f"arn:aws:lambda:{region}:{ACCOUNT}:function:{name}"


def recommendation(name: str, *, memory: int, finding: str, reasons: list[str], options: list[tuple[int, float, float]],
                   risk: str = "Low", calls: int = 4_000, used: float = 300.0) -> dict[str, Any]:
    """
    One function's recommendation: `options` are (memory MB, saving USD a month, saving %), ranked in order.
    """
    return {
        "functionArn": function_arn(name), "functionVersion": "$LATEST", "accountId": ACCOUNT,
        "currentMemorySize": memory, "numberOfInvocations": calls, "lookbackPeriodInDays": 14.0,
        "lastRefreshTimestamp": REFRESHED, "finding": finding, "findingReasonCodes": reasons,
        "currentPerformanceRisk": risk,
        "utilizationMetrics": [{"name": "Memory", "statistic": "Maximum", "value": used},
                               {"name": "Duration", "statistic": "Average", "value": 900.0}],
        "memorySizeRecommendationOptions": [
            {"rank": rank, "memorySize": size,
             "savingsOpportunity": {"savingsOpportunityPercentage": share,
                                    "estimatedMonthlySavings": {"currency": "USD", "value": saving}}}
            for rank, (size, saving, share) in enumerate(options, start=1)
        ],
    }


def acme_recommendations() -> list[dict[str, Any]]:
    """
    demo.py's functions: orders-etl and churn-scoring have more memory than they use, report-api is about right,
    support-agent-actions is short of memory, and feature-backfill has too few calls to go on.
    """
    return [
        recommendation("orders-etl", memory=1024, finding="NotOptimized", reasons=["MemoryOverprovisioned"],
                       options=[(512, 9.31, 49.6)], risk="Low", calls=35_000, used=212.0),
        recommendation("churn-scoring", memory=2048, finding="NotOptimized", reasons=["MemoryOverprovisioned"],
                       options=[(1024, 31.20, 44.5)], risk="VeryLow", calls=900, used=402.0),
        recommendation("report-api", memory=512, finding="Optimized", reasons=[], options=[(512, 0.0, 0.0)],
                       risk="VeryLow", calls=150_000, used=301.0),
        recommendation("support-agent-actions", memory=256, finding="NotOptimized", reasons=["MemoryUnderprovisioned"],
                       options=[(512, 0.0, 0.0)], risk="High", calls=6_100, used=255.0),
        recommendation("feature-backfill", memory=3008, finding="Unavailable", reasons=["InsufficientData"],
                       options=[], risk="VeryLow", calls=0, used=0.0),
    ]


class FakeOptimizer(_Checked):
    """
    Compute Optimizer over `recs`; GetLambdaFunctionRecommendations' functionArns picks some (unqualified ARNs match
    a function's $LATEST).
    """

    service = "compute-optimizer"

    def __init__(self, recs: list[dict[str, Any]] | None = None, *, opted_in: bool = True, region: str = REGION):
        super().__init__(region)
        self.recs = acme_recommendations() if recs is None else recs
        self.opted_in = opted_in

    def _get_lambda_function_recommendations(self, functionArns: list[str] | None = None,  # noqa: N803
                                             **_ignored: Any) -> dict[str, Any]:
        if not self.opted_in:
            raise ClientError({"Error": {"Code": "OptInRequiredException", "Message": "not opted in"}},
                              "GetLambdaFunctionRecommendations")
        wanted = set(functionArns or [])
        found = [rec for rec in self.recs if not wanted or rec["functionArn"] in wanted]
        return {"lambdaFunctionRecommendations": found}
