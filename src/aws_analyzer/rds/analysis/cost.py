"""
What a database costs a month, pure. Its instances are billed every hour they run, used or not, and a standby in another
zone as much again; RDS's disk by the size it was given, Aurora's by what's stored and read; and a version past its
standard support is charged Extended Support for every vCPU.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta

from ..._kit.days import days_covered, last_days
from ..._kit.fmt import HOURS_PER_MONTH
from ..helpers import class_hourly, class_vcpus, trio_hourly
from ..models import Database, DatabaseFacts, Member
from ..prices import AURORA_OPTIMIZED_TIMES
from .limits import gp3_included_iops
from .usage import BYTES_PER_GB, average

_DAYS_PER_MONTH = HOURS_PER_MONTH / 24
_MILLION = 1_000_000
_YEAR_3 = timedelta(days=2 * 365)
_SAME_PRICE_YEAR_3 = ("aurora-mysql", "5.7")
_GP3_MBPS, _GP3_STRIPED_MBPS = 125, 500
_GP3_LEAST_IOPS = 3000
_MACHINES_IN_CLUSTER = 3


@dataclass
class CostPart:
    """
    One part of the bill a month in USD, and how it was worked out.
    """

    label: str
    monthly: float
    basis: str


def _copies_kept(facts: DatabaseFacts) -> int:
    """
    On how many machines RDS keeps its disk: two with a standby, three in a Multi-AZ cluster.
    """
    database = facts.database
    return _MACHINES_IN_CLUSTER if database.is_cluster else _machines_each(database)


def _machines_each(database: Database) -> int:
    """
    How many machines one member is billed for: itself, and its standby in another zone when it has one. A cluster's
    members are each other's standby.
    """
    return 2 if database.is_multi_az and not database.is_cluster else 1


def _member_monthly(facts: DatabaseFacts, member: Member, prices: dict[str, float]) -> float | None:
    """
    One member for a month of never being stopped, its standby with it. A Serverless one at the window's average.
    """
    database = facts.database
    if member.is_serverless:
        acus = average(facts.hours.get(member.name, []), "acus")
        price = prices["acu_optimized_hour" if database.is_io_optimized else "acu_hour"]
        return None if acus is None else acus * price * HOURS_PER_MONTH
    hourly = class_hourly(member.instance_class, database.engine, prices)
    if hourly is None:
        return None
    times = AURORA_OPTIMIZED_TIMES if database.is_io_optimized else 1
    return hourly * times * _machines_each(database) * HOURS_PER_MONTH


def instances_cost(facts: DatabaseFacts, prices: dict[str, float]) -> float | None:
    """
    Its instances for a month of never being stopped, None when one of them has no price here.
    """
    database = facts.database
    if database.is_cluster and not database.is_aurora:
        hourly = trio_hourly(database.members[0].instance_class, prices) if database.members else None
        return None if hourly is None else hourly * HOURS_PER_MONTH
    each = [_member_monthly(facts, member, prices) for member in database.members]
    known = [cost for cost in each if cost is not None]
    return sum(known) if len(known) == len(each) else None


def _instances_part(facts: DatabaseFacts, prices: dict[str, float]) -> CostPart | None:
    database = facts.database
    if database.is_stopped:
        return CostPart("Instances", 0.0, "Nothing while it's stopped")
    cost = instances_cost(facts, prices)
    if cost is None:
        return None
    standby = " and a standby" if _machines_each(database) > 1 else ""
    basis = (f"{database.size}, at the average of {last_days(facts.days, facts.until)}"
             if any(member.is_serverless for member in database.members)
             else f"{database.size}{standby}, every hour of the month")
    return CostPart("Instances", cost, basis)


def _storage_part(facts: DatabaseFacts, prices: dict[str, float]) -> CostPart | None:
    database = facts.database
    if database.is_aurora:
        if facts.stored_bytes is None:
            return None
        stored = facts.stored_bytes / BYTES_PER_GB
        price = prices["aurora_optimized_gb_month" if database.is_io_optimized else "aurora_gb_month"]
        return CostPart("Storage", stored * price, f"{stored:,.0f} GB stored")
    price, copies = prices.get(f"{database.storage.kind}_gb_month"), _copies_kept(facts)
    if price is None:
        return None
    kept = f", on {copies} machines" if copies > 1 else ""
    return CostPart("Storage", database.storage.size_gb * price * copies,
                    f"{database.storage.size_gb:,} GB of {database.storage.kind}{kept}")


def _speed_part(facts: DatabaseFacts, prices: dict[str, float]) -> CostPart | None:
    """
    The IOPS and throughput paid for: all of an io1 or io2 disk's, and a gp3's over what its size includes.
    """
    storage, copies = facts.database.storage, _copies_kept(facts)
    if facts.database.is_aurora:
        return None
    if storage.kind in ("io1", "io2"):
        return CostPart("Disk speed", storage.iops * prices["provisioned_iops_month"] * copies, f"{storage.iops:,} IOPS")
    if storage.kind != "gp3":
        return None
    included = gp3_included_iops(facts.database)
    included_mbps = _GP3_MBPS if included == _GP3_LEAST_IOPS else _GP3_STRIPED_MBPS
    iops, mbps = max(storage.iops - included, 0), max(storage.throughput - included_mbps, 0)
    cost = (iops * prices["gp3_iops_month"] + mbps * prices["gp3_mbps_month"]) * copies
    return CostPart("Disk speed", cost, f"{iops:,} IOPS and {mbps:,} MB/s over what's included") if cost else None


def _requests_part(facts: DatabaseFacts, prices: dict[str, float]) -> CostPart | None:
    database = facts.database
    if not database.is_aurora or database.is_io_optimized or facts.requests is None or not facts.days:
        return None
    millions = facts.requests / _MILLION * _DAYS_PER_MONTH / days_covered(facts.days, facts.until)
    return CostPart("Requests", millions * prices["aurora_million_ios"],
                    f"{millions:,.0f} million reads and writes a month")


def is_past_support(facts: DatabaseFacts) -> bool:
    """
    Whether its version is past standard support and AWS charges Extended Support for it.
    """
    support = facts.support
    if support is None or not facts.database.has_extended_support:
        return False
    starts = support.extended_starts or support.standard_ends
    return starts is not None and starts <= facts.read_at


def extended_cost(facts: DatabaseFacts, prices: dict[str, float]) -> float | None:
    """
    What Extended Support adds a month, for every vCPU of its members and its standby, or every ACU; None when it isn't
    charged or can't be worked out. The third year costs twice as much, but for Aurora MySQL 2.
    """
    database, support = facts.database, facts.support
    if support is None or not is_past_support(facts) or database.is_stopped:
        return None
    starts = support.extended_starts or support.standard_ends
    is_dearer = starts is not None and facts.read_at >= starts + _YEAR_3
    is_dearer = is_dearer and (database.engine, support.major) != _SAME_PRICE_YEAR_3
    year = "_year_3" if is_dearer else ""
    hourly = 0.0
    for member in database.members:
        if member.is_serverless:
            hourly += (average(facts.hours.get(member.name, []), "acus") or 0) * prices[f"extended_acu_hour{year}"]
            continue
        vcpus = class_vcpus(member.instance_class)
        if vcpus is None:
            return None
        hourly += vcpus * _machines_each(database) * prices[f"extended_vcpu_hour{year}"]
    return hourly * HOURS_PER_MONTH


def database_cost(facts: DatabaseFacts, prices: dict[str, float]) -> list[CostPart]:
    """
    The bill by part, largest first; empty when its instances have no price here.
    """
    instances = _instances_part(facts, prices)
    if instances is None:
        return []
    extended = extended_cost(facts, prices)
    major = facts.support.major if facts.support else ""
    parts = [instances, _storage_part(facts, prices), _speed_part(facts, prices), _requests_part(facts, prices),
             CostPart("Extended Support", extended, f"Version {major} is past its standard support") if extended else None]
    return sorted((part for part in parts if part is not None), key=lambda part: part.monthly, reverse=True)


def monthly_cost(facts: DatabaseFacts, prices: dict[str, float]) -> float | None:
    """
    The bill a month, None when it can't be worked out.
    """
    parts = database_cost(facts, prices)
    return sum(part.monthly for part in parts) if parts else None


def optimized_saving(facts: DatabaseFacts, prices: dict[str, float]) -> float | None:
    """
    What Aurora's I/O-Optimized storage would save a month: requests cost nothing, instances and storage more.
    """
    requests, storage, instances = (_requests_part(facts, prices), _storage_part(facts, prices),
                                    instances_cost(facts, prices))
    if requests is None or storage is None or instances is None:
        return None
    dearer = instances * (AURORA_OPTIMIZED_TIMES - 1) + storage.monthly * (
        prices["aurora_optimized_gb_month"] / prices["aurora_gb_month"] - 1)
    saving = requests.monthly - dearer
    return saving if saving > 0 else None
