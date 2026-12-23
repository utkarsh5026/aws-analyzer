"""
When a share of failures counts as failing, for the kinds whose things run and either work or don't (Lambda's calls,
Step Functions' executions). Counts a minute, oldest first. Pure.
"""

from __future__ import annotations

FEWEST_FAILED = 3
FAILING_SHARE = 0.05
CLEAN_RUNS = 10


def since_failure(ran: list[float], failed: list[float]) -> int | None:
    """
    How many ran after the last minute with a failed one, None when no minute has one.
    """
    failing = [place for place, count in enumerate(failed) if count]
    return round(sum(ran[failing[-1] + 1:])) if failing else None


def is_failing(ran: float, failed: float, clean: int | None) -> bool:
    """
    Whether `failed` of the last `ran` is failing: all of them, or a few that are over FAILING_SHARE, until CLEAN_RUNS
    worked since the last failure (`clean`, from since_failure()).
    """
    if not failed or (clean or 0) >= CLEAN_RUNS:
        return False
    return failed >= ran or (failed >= FEWEST_FAILED and failed / max(ran, 1) >= FAILING_SHARE)
