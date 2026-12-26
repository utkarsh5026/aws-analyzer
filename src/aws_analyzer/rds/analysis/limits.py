"""
What a database could run out of, pure: storage, connections, memory, CPU, disk speed and Serverless's capacity, each a
Limit with how much of it is used. A database that's slow or refuses people has nearly always met one of these.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import human_size
from ..helpers import is_mysql, is_postgres
from ..models import Database, DatabaseFacts, HourUse, Member, Storage
from .usage import BYTES_PER_GB, busy, days_until_full, highest, newest, operations, readings, usual_least

STORAGE, CONNECTIONS, MEMORY, CPU, SPEED, CAPACITY = "storage", "connections", "memory", "cpu", "speed", "capacity"
LIMIT_ORDER = (STORAGE, CONNECTIONS, MEMORY, CAPACITY, CPU, SPEED)
_WARN_AT = {STORAGE: 0.9, CONNECTIONS: 0.8, MEMORY: 0.95, CPU: 0.9, SPEED: 0.9, CAPACITY: 0.95}
_STORAGE_BAD_AT = 0.97
DAYS_SOON = 14
_DAYS_BAD = 3
_PERCENT = 100
_GP3_STRIPED_GB = 400
_GP3_IOPS, _GP3_STRIPED_IOPS = 3000, 12000
_GP2_IOPS_PER_GB, _GP2_LEAST_IOPS = 3, 100
_SEVERITY = {"ok": 0, "warn": 1, "bad": 2}


@dataclass
class Limit:
    """
    One thing a member could run out of: the share of it in use (0 to 1), what that is in words, and its tone. `days` is
    in how many it's full, for a disk that fills, and `warns_at` the share from which it's a worry.
    """

    key: str
    label: str
    member: str
    share: float
    says: str
    tone: str
    days: float | None = None
    warns_at: float = field(init=False)

    def __post_init__(self) -> None:
        self.warns_at = _WARN_AT[self.key]


def _toned(key: str, share: float) -> str:
    return "warn" if share >= _WARN_AT[key] else "ok"


def gp3_included_iops(database: Database) -> int:
    """
    The IOPS a gp3 disk of its size has without paying for more.
    """
    is_striped = is_mysql(database.engine) or is_postgres(database.engine)
    return _GP3_STRIPED_IOPS if is_striped and database.storage.size_gb >= _GP3_STRIPED_GB else _GP3_IOPS


def _gp2_iops(storage: Storage) -> int:
    return max(storage.size_gb * _GP2_IOPS_PER_GB, _GP2_LEAST_IOPS)


def iops_allowed(database: Database) -> int | None:
    """
    How many reads and writes a second its disk may do for as long as it likes; None for Aurora and magnetic disks.
    """
    storage = database.storage
    if database.is_aurora or not storage.size_gb:
        return None
    if storage.kind == "gp2":
        return _gp2_iops(storage)
    if storage.kind == "gp3":
        return max(storage.iops, gp3_included_iops(database))
    return storage.iops or None


def _storage_limit(facts: DatabaseFacts, member: Member, hours: list[HourUse]) -> Limit | None:
    free, storage = newest(hours, "disk_free"), facts.database.storage
    if free is None or not storage.size_gb or facts.database.is_aurora:
        return None
    share = min(max(1 - free / (storage.size_gb * BYTES_PER_GB), 0.0), 1.0)
    days = days_until_full(facts, member)
    is_soon = days is not None and days <= DAYS_SOON
    tone = "warn" if is_soon else _toned(STORAGE, share)
    if share >= _STORAGE_BAD_AT or (days is not None and days <= _DAYS_BAD):
        tone = "bad"
    if storage.grows_to_gb and share < _STORAGE_BAD_AT:
        tone = "ok"
    says = f"{human_size(int(free))} left of {storage.size_gb:,} GB"
    return Limit(STORAGE, "Storage", member.name, share, says, tone, days)


def _connections_limit(facts: DatabaseFacts, member: Member, hours: list[HourUse]) -> Limit | None:
    most, allowed = highest(hours, "connections"), facts.most_connections.get(member.name)
    if most is None or not allowed:
        return None
    share = min(most / allowed, 1.0)
    return Limit(CONNECTIONS, "Connections", member.name, share, f"{most:,.0f} at once, of about {allowed:,}",
                 _toned(CONNECTIONS, share))


def _memory_limit(facts: DatabaseFacts, member: Member, hours: list[HourUse]) -> Limit | None:
    free, memory = usual_least(readings(hours, "memory_free")), facts.database.memory_gb(member)
    if free is None or not memory:
        return None
    share = min(max(1 - free / (memory * BYTES_PER_GB), 0.0), 1.0)
    return Limit(MEMORY, "Memory", member.name, share, f"{human_size(int(free))} free of {memory:g} GB when busiest",
                 _toned(MEMORY, share))


def _cpu_limit(member: Member, hours: list[HourUse]) -> Limit | None:
    percent = busy(readings(hours, "cpu"))
    if percent is None:
        return None
    share = min(percent / _PERCENT, 1.0)
    average = sum(readings(hours, "cpu")) / len(readings(hours, "cpu"))
    return Limit(CPU, "CPU", member.name, share, f"{percent:.0f}% in its busiest hours, {average:.0f}% on average",
                 _toned(CPU, share))


def _speed_limit(facts: DatabaseFacts, member: Member, hours: list[HourUse]) -> Limit | None:
    used, allowed = busy(operations(hours)), iops_allowed(facts.database)
    if used is None or not allowed:
        return None
    share = min(used / allowed, 1.0)
    return Limit(SPEED, "Disk speed", member.name, share, f"{used:,.0f} of {allowed:,} reads and writes a second",
                 _toned(SPEED, share))


def _capacity_limit(facts: DatabaseFacts, member: Member, hours: list[HourUse]) -> Limit | None:
    used, most = busy(readings(hours, "acus")), facts.database.most_acus
    if not member.is_serverless or used is None or not most:
        return None
    share = min(used / most, 1.0)
    return Limit(CAPACITY, "Capacity", member.name, share, f"{used:g} of {most:g} ACUs in its busiest hours",
                 _toned(CAPACITY, share))


def member_limits(facts: DatabaseFacts, member: Member) -> list[Limit]:
    """
    What one member could run out of, in LIMIT_ORDER, without those it hasn't got or CloudWatch couldn't say.
    """
    hours = facts.hours.get(member.name, [])
    found = [_storage_limit(facts, member, hours), _connections_limit(facts, member, hours),
             _memory_limit(facts, member, hours), _capacity_limit(facts, member, hours), _cpu_limit(member, hours),
             _speed_limit(facts, member, hours)]
    return [limit for limit in found if limit is not None]


def database_limits(facts: DatabaseFacts) -> list[Limit]:
    """
    What the database could run out of, each for the member that's closest to it.
    """
    every = [limit for member in facts.database.members for limit in member_limits(facts, member)]
    closest = []
    for key in LIMIT_ORDER:
        mine = [limit for limit in every if limit.key == key]
        if mine:
            closest.append(max(mine, key=lambda limit: (_SEVERITY[limit.tone], limit.share)))
    return closest


def tightest(limits: list[Limit]) -> Limit | None:
    """
    The limit to worry about first: the worst tone, then the first in LIMIT_ORDER; with nothing off, the most used.
    """
    strained = [limit for limit in limits if limit.tone != "ok"]
    if strained:
        return max(strained, key=lambda limit: (_SEVERITY[limit.tone], -LIMIT_ORDER.index(limit.key)))
    return max(limits, key=lambda limit: limit.share, default=None)
