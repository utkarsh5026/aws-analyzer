"""
The region's log groups as a list to act on: which to search first, what each costs, and the ones that keep every line
for ever.
"""

from __future__ import annotations

from ..._kit.days import days_covered
from ..._kit.fmt import _plural, human_money, human_size

from ..models import STANDARD, LogGroup
from ..prices import CLOUDWATCH_LOGS_PRICES, DAYS_PER_MONTH, GB
from .story import Verdict

SUGGESTED_DAYS = 30
SEARCHED_MOST = 25
_RECENT_DAYS = 2
_WORTH_SAYING = 0.01
_BUSY_SHARE = 0.5
_BUSY_COST = 1.0
_DAY_SECONDS = 86_400.0
_UNREADABLE_ESSENTIALS = (
    "Its lines can't be searched here: it's in the Essentials (Infrequent Access) class, which AWS lets only Logs "
    "Insights read. Search it in the CloudWatch console, where Insights charges by the GB it scans.")
_UNREADABLE = {"DELIVERY": (
    "Its lines can't be searched here: it's in the Delivery class, which only passes them on. Look where they're "
    "delivered (an S3 bucket or a Firehose stream).")}


def lines_per_second(group: LogGroup) -> float | None:
    """
    How fast a log group is written to, from its busiest recent day, or None when CloudWatch's numbers aren't read.
    """
    if group.daily is None:
        return None
    return max((day.lines for day in group.daily[-_RECENT_DAYS:]), default=0.0) / _DAY_SECONDS


def busiest_groups(groups: list[LogGroup], *, most: int = SEARCHED_MOST) -> list[LogGroup]:
    """
    The log groups to search when none is picked: the ones written to in the days read, the busiest first, or without
    CloudWatch's numbers the ones that keep the most.
    """
    readable = [group for group in groups if group.is_readable]
    active = [group for group in readable if group.lines]
    if active:
        return sorted(active, key=lambda group: (-(group.lines or 0), group.name))[:most]
    return sorted(readable, key=lambda group: (-group.stored_bytes, group.name))[:most]


def ingestion_cost(group: LogGroup, prices: dict[str, float] | None = None) -> float | None:
    """
    What a month of sending at the pace of the days read costs (USD), or None when they weren't read.
    """
    prices = {**CLOUDWATCH_LOGS_PRICES, **(prices or {})}
    if not group.daily:
        return None
    price = prices["ingestion_gb"] if group.log_class == STANDARD else prices["essentials_ingestion_gb"]
    days = days_covered(len(group.daily), group.daily[-1].day.date())
    return (group.bytes or 0.0) / GB / days * DAYS_PER_MONTH * price


def storage_cost(group: LogGroup, prices: dict[str, float] | None = None) -> float:
    """
    What keeping a log group's lines costs a month (USD).
    """
    prices = {**CLOUDWATCH_LOGS_PRICES, **(prices or {})}
    return group.stored_bytes / GB * prices["storage_gb_month"]


def monthly_cost(group: LogGroup, prices: dict[str, float] | None = None) -> float | None:
    sent = ingestion_cost(group, prices)
    return None if sent is None else sent + storage_cost(group, prices)


def retention_command(name: str, days: int = SUGGESTED_DAYS) -> str:
    """
    The AWS CLI command that makes a log group delete lines older than `days`.
    """
    return f"aws logs put-retention-policy --log-group-name '{name}' --retention-in-days {days}"


def group_findings(group: LogGroup, prices: dict[str, float] | None = None) -> list[tuple[str, str]]:
    """
    What to do about a log group, as (level, message): lines kept for ever, and a class whose lines can't be read here.
    """
    findings = []
    if group.retention_days is None:
        kept = storage_cost(group, prices)
        costing = f", costing {human_money(kept)}/month and growing" if kept >= _WORTH_SAYING else ""
        findings.append(("info", (
            f"Keeps every line for ever: {human_size(group.stored_bytes)} so far{costing}. To delete lines older than "
            f"{SUGGESTED_DAYS} days (they can't be got back), run {retention_command(group.name)}")))
    if not group.is_readable:
        findings.append(("info", _UNREADABLE.get(group.log_class, _UNREADABLE_ESSENTIALS)))
    return findings


def groups_verdict(groups: list[LogGroup], prices: dict[str, float] | None = None) -> Verdict:
    """
    What the region's logs cost and what to do about it, in a sentence.
    """
    if not groups:
        return Verdict("note", "No log groups in this region", "AWS makes one the first time a service writes a log.")
    costs = {group.name: monthly_cost(group, prices) for group in groups}
    known = {name: cost for name, cost in costs.items() if cost is not None}
    forever = [group for group in groups if group.retention_days is None and group.stored_bytes]
    kept = f"{_plural(len(forever), 'log group')} {'keeps' if len(forever) == 1 else 'keep'} every line for ever"
    if not known:
        return Verdict("warn" if forever else "note", kept if forever else _plural(len(groups), "log group"))
    total = sum(known.values())
    top = max(known, key=lambda name: known[name])
    headline = f"Logs cost about {human_money(total)} a month across {_plural(len(groups), 'log group')}"
    is_led = total >= _BUSY_COST and known[top] / total >= _BUSY_SHARE
    led = f"{next(g.label for g in groups if g.name == top)} is {known[top] / total:.0%} of it. " if is_led else ""
    return Verdict("warn" if forever else "ok", headline, f"{led}{kept}." if forever else led.strip())
