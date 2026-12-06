"""
What AWS Compute Optimizer suggests for a function's memory, read from its answer (GetLambdaFunctionRecommendations)
and said in words: the size it ranks first, what that saves a month and the risk to speed, or why it suggests nothing
(the memory is right, too few calls to go on, or Compute Optimizer isn't turned on). Compute Optimizer looks at a
function's last 14 days of CloudWatch numbers and needs at least 50 calls in them. Pure: nothing here reads AWS, and
turning Compute Optimizer on is a command to copy.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from ..models import MemorySuggestion

OVER = "MemoryOverprovisioned"
UNDER = "MemoryUnderprovisioned"
NOT_OPTIMIZED = "NotOptimized"
OPTIMIZED = "Optimized"
LATEST = "$LATEST"
NOT_TURNED_ON = "OptInRequiredException"
DENIED = ("AccessDeniedException", "AccessDenied", "UnauthorizedOperation")
PERMISSION = "compute-optimizer:GetLambdaFunctionRecommendations"
TURN_ON = "aws compute-optimizer update-enrollment-status --status Active"
FEWEST_CALLS = 50
RISK_WORDS = {"VeryLow": "very low", "Low": "low", "Medium": "medium", "High": "high"}
RISK_TONES = {"VeryLow": "ok", "Low": "ok", "Medium": "warn", "High": "bad"}


@dataclass
class SuggestionWords:
    """
    A suggestion in words: its headline, what it went on (`detail`), its tone ('ok', 'warn' or ''), and whether it
    names a size worth trying in the what-if (`size`, None when not).
    """

    headline: str
    detail: str
    tone: str
    size: int | None


def unqualified(arn: str) -> str:
    """
    A function ARN without its version or alias: 'arn:aws:lambda:us-east-1:1:function:etl:$LATEST' ->
    'arn:aws:lambda:us-east-1:1:function:etl'.
    """
    parts = arn.split(":")
    return ":".join(parts[:7])


def _metric(rec: dict[str, Any], name: str) -> float | None:
    for metric in rec.get("utilizationMetrics") or []:
        if metric.get("name") == name and metric.get("statistic") == "Maximum":
            return float(metric.get("value") or 0)
    return None


def _first_option(rec: dict[str, Any]) -> dict[str, Any]:
    options = sorted(rec.get("memorySizeRecommendationOptions") or [], key=lambda option: option.get("rank") or 0)
    return options[0] if options else {}


def parse_suggestion(rec: dict[str, Any]) -> MemorySuggestion:
    """
    One entry of GetLambdaFunctionRecommendations as a MemorySuggestion, its first-ranked size and its saving.
    """
    option = _first_option(rec)
    saving = option.get("savingsOpportunity") or {}
    monthly = (saving.get("estimatedMonthlySavings") or {}).get("value")
    share = saving.get("savingsOpportunityPercentage")
    arn = unqualified(rec.get("functionArn") or "")
    refreshed = rec.get("lastRefreshTimestamp")
    return MemorySuggestion(
        function_arn=arn, name=arn.rsplit(":", 1)[-1], version=rec.get("functionVersion") or LATEST,
        finding=rec.get("finding") or "", reasons=list(rec.get("findingReasonCodes") or []),
        current_mb=int(rec.get("currentMemorySize") or 0), suggested_mb=option.get("memorySize"),
        monthly_saving=None if monthly is None else float(monthly),
        saving_share=None if share is None else float(share) / 100, risk=rec.get("currentPerformanceRisk") or "",
        calls=float(rec.get("numberOfInvocations") or 0), lookback_days=float(rec.get("lookbackPeriodInDays") or 0),
        memory_used_mb=_metric(rec, "Memory"), refreshed=refreshed if isinstance(refreshed, datetime) else None,
    )


def suggestions_by_arn(recs: list[dict[str, Any]]) -> dict[str, MemorySuggestion]:
    """
    Each function's suggestion by its unqualified ARN; when Compute Optimizer answers for several versions, the one
    for $LATEST, else the last it gave.
    """
    found: dict[str, MemorySuggestion] = {}
    for rec in recs:
        suggestion = parse_suggestion(rec)
        kept = found.get(suggestion.function_arn)
        if kept is None or kept.version != LATEST:
            found[suggestion.function_arn] = suggestion
    return found


def _went_on(suggestion: MemorySuggestion) -> str:
    calls = f"{suggestion.calls:,.0f} calls over {suggestion.lookback_days:g} days"
    if suggestion.memory_used_mb is None:
        return f"From {calls}."
    return f"From {calls}; the most a run used was {suggestion.memory_used_mb:,.0f} MB."


def _smaller_words(suggestion: MemorySuggestion, size: int) -> SuggestionWords:
    saving = ""
    if suggestion.monthly_saving:
        share = f" ({suggestion.saving_share:.0%})" if suggestion.saving_share else ""
        saving = f": about ${suggestion.monthly_saving:,.2f} a month less{share}"
    risk = RISK_WORDS.get(suggestion.risk, "unknown")
    headline = f"AWS suggests {size:,} MB, down from {suggestion.current_mb:,}{saving}"
    return SuggestionWords(headline, f"The risk to its speed is {risk}. {_went_on(suggestion)}",
                           RISK_TONES.get(suggestion.risk, "") if suggestion.monthly_saving else "", size)


def suggestion_words(suggestion: MemorySuggestion) -> SuggestionWords:
    """
    A suggestion in a sentence: a smaller size and what it saves, a bigger one its runs need, the memory being right,
    or why Compute Optimizer suggests nothing yet.
    """
    size = suggestion.suggested_mb
    is_change = suggestion.finding == NOT_OPTIMIZED and size is not None and size != suggestion.current_mb
    if is_change and OVER in suggestion.reasons:
        return _smaller_words(suggestion, size)
    if is_change and UNDER in suggestion.reasons:
        return SuggestionWords(f"AWS suggests more memory: {size:,} MB, up from {suggestion.current_mb:,}",
                               f"Its runs are short of memory, which slows them. {_went_on(suggestion)}", "warn", size)
    if suggestion.finding == OPTIMIZED:
        return SuggestionWords(f"AWS finds its {suggestion.current_mb:,} MB about right", _went_on(suggestion), "ok",
                               None)
    if "InsufficientData" in suggestion.reasons:
        return SuggestionWords("AWS has too little to go on yet",
                               f"Compute Optimizer needs at least {FEWEST_CALLS} calls in the last 14 days.", "", None)
    return SuggestionWords("AWS couldn't tell what memory suits it",
                           "Its runs vary too much for Compute Optimizer to suggest a size.", "", None)


def optimizer_note(code: str) -> str:
    """
    Why there are no suggestions to show, in a sentence with what to do: Compute Optimizer not turned on (the command
    that turns it on), the permission missing, or another error.
    """
    if code == NOT_TURNED_ON:
        return ("AWS Compute Optimizer isn't turned on for this account, so there are no memory suggestions from AWS. "
                f"Turning it on is free, and its first suggestions come within a day ({TURN_ON}).")
    if code in DENIED:
        return f"Couldn't read AWS Compute Optimizer's suggestions: it needs the {PERMISSION} permission."
    return f"Couldn't read AWS Compute Optimizer's suggestions ({code})."
