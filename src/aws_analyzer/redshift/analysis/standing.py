"""
How a warehouse stands, pure: one Standing per warehouse, which is both its pill in the list and the sentence its page
opens with, so the two can't say different things.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.days import last_days, over_days
from ..._kit.fmt import _plural, human_money
from ..models import WarehouseFacts
from .cost import is_reserved, monthly_cost, nodes_cost
from .findings import DISK_HIGH, WAITING_HIGH, Finding, is_never_used, percent, period_word, spent_limit
from .usage import newest, rpu_hours, waiting_share

_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}
_BROKEN = ("hardware-failure", "incompatible-hsm", "incompatible-network", "incompatible-parameters",
           "incompatible-restore")
_DOWN = ("Unavailable", "Failed")
_READY = "available"
STORAGE_FULL = "storage-full"
_IN_MAINTENANCE = "Maintenance"


@dataclass
class Standing:
    """
    `label` / `tone` / `why` are the pill ('bad', 'warn', 'ok' or 'idle') and the few words under it; `headline` and
    `detail` the page's sentence and the facts behind it.
    """

    label: str
    tone: str
    why: str
    headline: str
    detail: str


def _down(facts: WarehouseFacts) -> Standing | None:
    warehouse, status = facts.warehouse, facts.warehouse.status.lower()
    if status == STORAGE_FULL:
        return Standing("Full", "bad", "it takes no writes", "Its disk is full, so it takes no more writes",
                        "Queries that need room to sort or join fail too. Drop what nobody reads, or add nodes.")
    is_unreachable = status == _READY and warehouse.availability in _DOWN
    if status in _BROKEN or is_unreachable:
        words = "queries can't reach it" if is_unreachable else status.replace("-", " ")
        return Standing("Down", "bad", words, f"It's down: {words}",
                        "Redshift replaces a failed node by itself. The Events tab has its own words.")
    limit = spent_limit(facts)
    if limit is None:
        return None
    period = period_word(limit)
    return Standing("Queries off", "bad", f"its limit for the {period} is used up",
                    f"Its queries are turned off: it used up its limit for the {period}",
                    f"{limit.amount:,} RPU-hours a {period}. They start again next {period}, or when it's raised.")


def _resting(facts: WarehouseFacts) -> Standing | None:
    warehouse, status = facts.warehouse, facts.warehouse.status.lower()
    if warehouse.is_paused:
        return Standing("Paused", "idle", "only its storage is billed", "It's paused, so nobody can query it",
                        "Its data is kept, and only its storage is billed. Resuming it takes a few minutes.")
    if warehouse.availability == _IN_MAINTENANCE:
        return Standing("In maintenance", "warn", "it's back by itself", "It's in its maintenance window",
                        "Redshift is updating it. Queries fail until it's done, usually within half an hour.")
    if not status.startswith(_READY):
        words = status.replace("-", " ")
        return Standing(words.capitalize(), "warn", "a change is under way", f"A change is under way: it's {words}",
                        "Queries may fail or be read-only until it's done.")
    return None


def _strained(facts: WarehouseFacts) -> Standing | None:
    disk, waiting = newest(facts, "disk"), waiting_share(facts)
    if disk is not None and disk >= DISK_HIGH:
        return Standing("Nearly full", "warn", f"its disk is {disk:.0f}% full",
                        f"It's up, but its disk is {disk:.0f}% full",
                        "Queries sort and join on the same disk, so they start failing before it reaches 100%.")
    if waiting is not None and waiting >= WAITING_HIGH:
        return Standing("Queries wait", "warn", f"{percent(waiting)} of their time in line",
                        f"It's up, but queries spend {percent(waiting)} of their time waiting in line",
                        "More arrive at once than it runs side by side. The Queries tab has the SQL that says which.")
    return None


def _unused(facts: WarehouseFacts, prices: dict[str, float]) -> Standing | None:
    window, how_long = last_days(facts.days, facts.until), over_days(facts.days, facts.until)
    if is_never_used(facts):
        nodes = nodes_cost(facts, prices)
        price = f", and it costs {human_money(nodes)} a month" if nodes and not is_reserved(facts) else ""
        return Standing("Not used", "warn", f"nobody connected in {how_long}",
                        f"Nobody connected in {window}{price}",
                        "A cluster is billed for its nodes every hour, used or not, until it's paused.")
    if rpu_hours(facts) == 0:
        return Standing("Not used", "idle", f"no query in {how_long}", f"Nobody queried it in {window}",
                        "Serverless bills nothing for compute then, only for the data it stores.")
    return None


def standing(facts: WarehouseFacts, found: list[Finding], prices: dict[str, float]) -> Standing:
    """
    How the warehouse stands, worst first: down, at rest or changing, strained, not used, worth fixing, else healthy.
    """
    settled = _down(facts) or _resting(facts) or _strained(facts) or _unused(facts, prices)
    if settled is not None:
        return settled
    warnings = sum(level == "warn" for level, _ in found)
    if warnings:
        return Standing("Worth fixing", "warn", _plural(warnings, "thing"),
                        f"It's up, with {_plural(warnings, 'thing')} worth fixing",
                        "Queries run. The fixes below are about keeping it that way, safe and cheap.")
    if "usage" in facts.errors or not facts.hours:
        return Standing("Up", "ok", "", "It's up", "CloudWatch has no numbers for it, so how busy it is isn't known.")
    rest = "the suggestions below would make it cheaper or safer" if found else "nothing about it needs fixing"
    return Standing("Healthy", "ok", "", "It's up and has room to spare", f"Queries hardly wait, and {rest}.")


def problem_rank(stands: Standing, facts: WarehouseFacts, prices: dict[str, float]) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a warehouse: its tone, then what it costs.
    """
    return _TONE_RANKS.get(stands.tone, 0), monthly_cost(facts, prices) or 0.0
