"""
A database's answer in one place, pure: how it stands, what it could run out of, what to fix, the checks it passed and
what it costs, worked out once from a DatabaseFacts by `database_overview`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..models import DatabaseFacts
from .cost import CostPart, database_cost, is_past_support
from .findings import Finding, database_findings
from .limits import CAPACITY, CONNECTIONS, CPU, MEMORY, SPEED, STORAGE, Limit, database_limits
from .standing import Standing, standing

_SHORTEST_BACKUPS = 7
_ROOM_WORDS = {
    STORAGE: "Its disk has room", CONNECTIONS: "It has connections to spare", MEMORY: "It has enough memory",
    CPU: "Its CPU keeps up", SPEED: "Its disk is fast enough", CAPACITY: "It can still scale up",
}


@dataclass
class DatabaseOverview:
    """
    Everything worked out about one database.
    """

    facts: DatabaseFacts
    findings: list[Finding]
    limits: list[Limit]
    standing: Standing
    cost: list[CostPart]
    passing: list[str] = field(default_factory=list)


def passing_checks(facts: DatabaseFacts, limits: list[Limit]) -> list[str]:
    """
    The checks the database passed, leaving out any that couldn't be read.
    """
    database = facts.database
    passed = [_ROOM_WORDS[limit.key] for limit in limits if limit.tone == "ok"]
    if database.storage.grows_to_gb:
        passed.append(f"Its disk grows by itself, up to {database.storage.grows_to_gb:,} GB")
    if facts.support is not None and not is_past_support(facts):
        passed.append(f"{database.engine_title} {facts.support.major} is in standard support")
    if database.backup_days >= _SHORTEST_BACKUPS:
        passed.append(f"It keeps {database.backup_days} days of backups")
    if database.is_multi_az or len(database.members) > 1:
        passed.append("Another machine takes over if one fails")
    if database.is_encrypted:
        passed.append("Its data is encrypted")
    if database.members and not database.is_public:
        passed.append("It has no public address")
    if database.is_protected:
        passed.append("It's protected from being deleted")
    return passed


def database_overview(facts: DatabaseFacts, prices: dict[str, float]) -> DatabaseOverview:
    """
    Everything the page draws about a database, worked out once (see DatabaseOverview).
    """
    found, limits = database_findings(facts, prices), database_limits(facts)
    return DatabaseOverview(facts=facts, findings=found, limits=limits,
                            standing=standing(facts, found, limits, prices), cost=database_cost(facts, prices),
                            passing=passing_checks(facts, limits))
