"""
Whether you may invoke a function, worked out from Lambda's answer to a dry run: it checks the caller, every policy
and the function's own one, and runs nothing. Pure: LambdaAnalyzer.invoke_access makes the dry run.
"""

from __future__ import annotations

from ..._kit.preflight import MISSING, NOTHING_ALLOWS, REFUSED, UNKNOWN, PermissionNeed, PolicyAnswer
from ..models import Function

INVOKE = "lambda:InvokeFunction"
INVOKE_PERMISSIONS: dict[str, tuple[str, ...]] = {"invoke": (INVOKE,)}
LATEST_VERSION = "$LATEST"
_REFUSALS = {"AccessDeniedException", "AccessDenied"}
_SAYS_DENIED = "explicit deny"


def invoke_need(fn: Function, qualifier: str | None = None) -> PermissionNeed:
    """
    The permission to invoke a function, or one alias or version of it, which IAM names apart from the function.
    """
    arn = f"{fn.arn}:{qualifier}" if qualifier and qualifier != LATEST_VERSION else fn.arn
    return PermissionNeed(INVOKE, f"run {fn.name}", (arn,), arn)


def refused_dry_run(code: str, message: str) -> PolicyAnswer:
    """
    What a dry run Lambda didn't accept says: nothing allows it, something denies it, or it failed for another reason.
    """
    if code not in _REFUSALS:
        return PolicyAnswer(UNKNOWN, f"Lambda's dry run stopped before it could say ({code}).")
    if _SAYS_DENIED in message:
        return PolicyAnswer(REFUSED, "A policy denies it, and a denial wins over any permission.")
    return PolicyAnswer(MISSING, NOTHING_ALLOWS)
