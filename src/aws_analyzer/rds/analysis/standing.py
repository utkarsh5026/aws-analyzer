"""
How a database stands, pure: one Standing per database, which is both its pill in the list and the sentence its page
opens with, so the two can't say different things.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.days import over_days
from ..._kit.fmt import _fmt_dt, _plural, human_money
from ..models import DatabaseFacts
from .cost import instances_cost, monthly_cost
from .findings import Finding, day_words
from .limits import CAPACITY, CONNECTIONS, CPU, MEMORY, SPEED, STORAGE, Limit, tightest
from .usage import is_never_used, percent_words

_TONE_RANKS = {"bad": 3, "warn": 2, "ok": 1}
_FULL = "storage-full"
_BROKEN = ("failed", "inaccessible-encryption-credentials", "inaccessible-encryption-credentials-recoverable",
           "incompatible-create", "incompatible-network", "incompatible-option-group", "incompatible-parameters",
           "incompatible-restore", "insufficient-capacity", "restore-error", "cloning-failed", "migration-failed")
_UP = ("available", "backing-up", "storage-optimization", "storage-initialization", "storage-config-upgrade",
       "configuring-enhanced-monitoring", "configuring-log-exports", "configuring-iam-database-auth", "")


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


def _statuses(facts: DatabaseFacts) -> list[str]:
    return [facts.database.status.lower(), *(member.status.lower() for member in facts.database.members)]


def _down(facts: DatabaseFacts) -> Standing | None:
    statuses = _statuses(facts)
    if _FULL in statuses:
        return Standing("Full", "bad", "it takes no writes", "Its disk is full, so it has stopped",
                        "Give it more storage: it comes back by itself once the change is made.")
    broken = next((status for status in statuses if status in _BROKEN), None)
    if broken is None:
        return None
    words = broken.replace("-", " ")
    return Standing("Down", "bad", words, f"It's down: {words}", "The Events tab has RDS's own words about it.")


def _resting(facts: DatabaseFacts) -> Standing | None:
    database = facts.database
    if database.is_stopped:
        back = f"AWS starts it again on {_fmt_dt(database.restarts_at, zone=True)}" if database.restarts_at else (
            "AWS starts it again after 7 days")
        return Standing("Stopped", "idle", "only its storage is billed", "It's stopped, so nobody can connect",
                        f"Its data is kept, and only storage and backups are billed. {back}.")
    if not database.members:
        return Standing("No instances", "warn", "nothing can connect", "It has no instances, so nobody can connect",
                        "Its storage is still billed. Add an instance to read it, or take a last snapshot and delete it.")
    changing = next((status for status in _statuses(facts) if status not in _UP), None)
    if changing is None:
        return None
    words = changing.replace("-", " ")
    return Standing(words.capitalize(), "warn", "a change is under way", f"A change is under way: it's {words}",
                    "It may refuse connections for a few minutes until it's done.")


_STRAINED = {
    STORAGE: ("Nearly full", "Its disk is nearly full", "A full disk stops the database until it's given more."),
    CONNECTIONS: ("Few connections left", "It's close to refusing connections",
                  "Past the most it allows, new ones fail with 'too many connections'."),
    MEMORY: ("Short of memory", "It's up, but short of memory",
             "What doesn't fit in memory is read from disk, so queries get slower."),
    CPU: ("CPU busy", "It's up, but its CPU has nothing left to give", "Queries queue for their turn on it."),
    SPEED: ("Disk at its limit", "It's up, but its disk is as fast as it may go", "Reads and writes past that wait."),
    CAPACITY: ("At its most", "It's up, but at the most capacity it may use", "It can't scale up when more arrives."),
}


_FILLING = ("Filling up", _STRAINED[STORAGE][0])


def _strained(facts: DatabaseFacts, limits: list[Limit]) -> Standing | None:
    limit = tightest(limits)
    if limit is None or limit.tone == "ok":
        return None
    label, headline, then = _STRAINED[limit.key]
    of_member = f"{limit.member}: " if len(facts.database.members) > 1 else ""
    if limit.days is not None and limit.key == STORAGE:
        when = day_words(limit.days)
        return Standing("Filling up", limit.tone, f"full in {when}", f"Its disk is full in {when} at this rate",
                        f"{limit.says}. {then}")
    return Standing(label, limit.tone, f"{percent_words(limit.share)} used", headline, f"{of_member}{limit.says}. {then}")


def _unused(facts: DatabaseFacts, prices: dict[str, float]) -> Standing | None:
    if not is_never_used(facts):
        return None
    cost = instances_cost(facts, prices)
    price = f", and it costs {human_money(cost)} a month" if cost else ""
    window = over_days(facts.days, facts.until)
    return Standing("Not used", "warn", f"nobody connected in {window}", f"Nobody connected in {window}{price}",
                    "A database is billed for its instances every hour, used or not, until it's stopped or deleted.")


def standing(facts: DatabaseFacts, found: list[Finding], limits: list[Limit], prices: dict[str, float]) -> Standing:
    """
    How the database stands, worst first: down, at rest or changing, close to a limit, not used, worth fixing, else
    healthy.
    """
    settled = _down(facts) or _resting(facts) or _strained(facts, limits) or _unused(facts, prices)
    if settled is not None:
        return settled
    warnings = sum(level == "warn" for level, _ in found)
    if warnings:
        return Standing("Worth fixing", "warn", _plural(warnings, "thing"),
                        f"It's up, with {_plural(warnings, 'thing')} worth fixing",
                        "None of them stops it today. They're about keeping it fast, safe and cheap.")
    if not limits:
        return Standing("Up", "ok", "", "It's up", "CloudWatch has no numbers for it, so how busy it is isn't known.")
    closest = tightest(limits)
    near = f"The closest it comes to a limit is {closest.label.lower()}, {percent_words(closest.share)} used" if closest else ""
    return Standing("Healthy", "ok", "", "It's up and has room to spare", f"{near}.")


def problem_rank(stands: Standing, facts: DatabaseFacts, prices: dict[str, float]) -> tuple[float, ...]:
    """
    How far up a "problems first" order puts a database: its tone, then a disk about to be full, then any other limit
    it's close to, then what it costs.
    """
    is_strained = any(stands.label == label for label, _, _ in _STRAINED.values())
    urgency = 2 if stands.label in _FILLING else int(is_strained)
    return _TONE_RANKS.get(stands.tone, 0), urgency, monthly_cost(facts, prices) or 0.0
