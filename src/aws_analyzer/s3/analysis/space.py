"""
What a folder's space comes to, in a sentence and in checks: what takes most of it, what it costs a month, what could
be saved, and which common problems it doesn't have. Pure: it reads a PrefixSummary (summary.py's), however that was
made, so it says the same about a listing, an inventory report or half a listing (`truncated`).
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from ..._kit.fmt import Stat, _plural, human_money, human_size
from ..._kit.render import _call
from ..helpers import GB
from ..models import PrefixSummary
from ..prices import ARCHIVE_CLASSES, S3_PRICES
from .summary import COLD_DAYS, has_many_small_files, summary_findings

COLDER_CLASS = "STANDARD_IA"
MOSTLY = 0.5
WORTH_WARNING_USD = 1.0
WHAT_IF_HINT = "(see what_if)"


@dataclass
class SpaceVerdict:
    """
    The sentence a folder's space opens with, the numbers behind it, and its tone ('ok', 'warn' or '' for nothing
    to judge).
    """

    tone: str
    headline: str
    detail: str


def cold_saving(summary: PrefixSummary, prices: dict[str, float] | None = None) -> float:
    """
    Dollars a month saved by moving the Standard files unchanged for COLD_DAYS to Standard-IA (reading them back, and
    IA's 128 KB minimum, aside).
    """
    prices = S3_PRICES if prices is None else prices
    if "STANDARD" not in prices or COLDER_CLASS not in prices:
        return 0.0
    return max(0.0, summary.cold_standard.size * (prices["STANDARD"] - prices[COLDER_CLASS]) / GB)


def leading_part(summary: PrefixSummary) -> tuple[str, Stat] | None:
    """
    The subfolder holding at least half of the bytes, with what it holds; None when no one does.
    """
    for folder, stat in summary.by_folder.items():
        if folder and summary.total_size and stat.size / summary.total_size >= MOSTLY:
            return folder, stat
    return None


def space_verdict(summary: PrefixSummary, prices: dict[str, float] | None = None) -> SpaceVerdict:
    """
    What a folder's space comes to: what takes most of it, and what it costs or could save.
    """
    if not summary.object_count:
        return SpaceVerdict("", "There are no files here", "Nothing below this folder takes any space.")
    total, files = human_size(summary.total_size), _plural(summary.object_count, "file")
    lead = leading_part(summary)
    read = " read so far" if summary.truncated else ""
    if lead:
        headline = f"{lead[0]} holds {lead[1].size / summary.total_size:.0%} of the {total}{read}"
    else:
        headline = f"{total} in {files}{read}"
    detail = f"{files}, an estimated {human_money(summary.monthly_cost)} a month to store."
    saving = cold_saving(summary, prices)
    is_worth_moving = summary.cold_standard.size >= GB and saving >= WORTH_WARNING_USD
    if is_worth_moving:
        detail += (
            f" {human_size(summary.cold_standard.size)} hasn't changed in {COLD_DAYS} days: moved to Standard-IA it "
            f"would cost about {human_money(saving)} a month less."
        )
    has_warning = any(level == "warn" for level, _ in space_findings(summary, prices))
    return SpaceVerdict("warn" if is_worth_moving or has_warning else "ok", headline, detail)


def space_findings(summary: PrefixSummary, prices: dict[str, float] | None = None) -> list[tuple[str, str]]:
    """
    summary_findings() for a page that says itself how much was read, with the lifecycle rule to try written as a call.
    """
    rule = _call("what_if", summary.uri, move_after=COLD_DAYS, to=COLDER_CLASS)
    found = summary_findings(replace(summary, truncated=False), prices)
    return [(level, message.replace(WHAT_IF_HINT, f"(try the rule: {rule})")) for level, message in found]


def space_checks(summary: PrefixSummary) -> list[str]:
    """
    The common problems a folder doesn't have, a few words each; none for one that's empty or only partly read, where
    a problem could be in the rest.
    """
    if not summary.object_count or summary.truncated:
        return []
    checks = [
        (summary.cold_standard.size < GB, "Little old data at Standard's price"),
        (not has_many_small_files(summary), "Not made of tiny files"),
        (not summary.empty_count, "No empty files"),
        (not summary.below_minimum, "No file billed as bigger than it is"),
        (not any(name in ARCHIVE_CLASSES for name in summary.by_storage_class), "Everything readable right away"),
    ]
    return [words for is_met, words in checks if is_met]
