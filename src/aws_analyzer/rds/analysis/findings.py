"""
What to fix about a database, pure: ("warn" | "info", message) pairs, each saying what's wrong, why it matters and the
command to copy. The first ones are about it working, then its bill, then its safety.
"""

from __future__ import annotations

from datetime import datetime

from ..._kit.days import over_days
from ..._kit.fmt import _plural, human_money
from ..helpers import bigger_class, class_vcpus, smaller_class
from ..models import DatabaseFacts, Member
from . import commands
from .cost import extended_cost, instances_cost, is_past_support, optimized_saving
from .limits import (
    CAPACITY, CONNECTIONS, CPU, MEMORY, SPEED, STORAGE, Limit, gp3_included_iops, member_limits,
)
from .usage import FEWEST_HOURS, busy, highest, is_never_used, percent_words, readings, usual_least

Finding = tuple[str, str]

LAG_HIGH = 60.0
CREDITS_LOW = 10.0
_SUPPORT_SOON_DAYS = 180
_CERTIFICATE_SOON_DAYS = 90
_QUIET_CPU = 20.0
_FREE_ENOUGH = 0.6
_ROOM = 1.5
_GROW_TO = 2
_STEP_GB = 10
_WORTH_SAVING = 5.0
_BYTES_PER_GB = 1024 ** 3


def whose(facts: DatabaseFacts, member: Member) -> str:
    """
    'Its' for a database of one machine, else the member's name: "checkout-2's".
    """
    return "Its" if len(facts.database.members) == 1 else f"{member.name}'s"


def who(facts: DatabaseFacts, member: Member) -> str:
    return "It" if len(facts.database.members) == 1 else member.name


def day_words(days: float) -> str:
    """
    5.7 -> 'about 6 days'; under a day and a half, 'about a day'.
    """
    return "about a day" if days < 1.5 else f"about {days:.0f} days"


def _days_to(moment: datetime | None, now: datetime) -> int | None:
    return None if moment is None else (moment - now).days


def _rounded_up(gigabytes: float) -> int:
    return int(-(-gigabytes // _STEP_GB) * _STEP_GB)


def _storage_finding(facts: DatabaseFacts, member: Member, limit: Limit) -> Finding:
    database, size = facts.database, facts.database.storage.size_gb
    when = f" and fills in {day_words(limit.days)}" if limit.days is not None else ""
    bigger = commands.modify_database(
        database, f"--allocated-storage {_rounded_up(size * _ROOM)} --max-allocated-storage {_rounded_up(size * _GROW_TO)}")
    return ("warn", f"{whose(facts, member)} disk is {percent_words(limit.share)} full{when}: a full disk stops the database, and it "
                    f"can't grow by itself. Make it bigger and let it grow; it can't shrink again ({bigger}).")


def _connections_finding(facts: DatabaseFacts, member: Member, limit: Limit) -> Finding:
    return ("warn", f"{whose(facts, member)} connections are nearly used up: {limit.says}, and past that it refuses new "
                    "ones. Close idle ones or share them through a pool, such as RDS Proxy; the Queries tab has the SQL "
                    "that says who holds them.")


def _bigger(member: Member) -> str:
    size = bigger_class(member.instance_class)
    return f" ({commands.modify_member(member, f'--db-instance-class {size}')})" if size else ""


def _memory_finding(facts: DatabaseFacts, member: Member, limit: Limit) -> Finding:
    return ("warn", f"{who(facts, member)} is short of memory: {limit.says}. What doesn't fit is read from disk, which is "
                    f"far slower, and it may restart if it runs out. Look for queries that sort a lot, or move up a size"
                    f"{_bigger(member)}.")


def _cpu_finding(facts: DatabaseFacts, member: Member, limit: Limit) -> Finding:
    return ("warn", f"{whose(facts, member)} CPU is busy: {limit.says}, so queries wait for their turn. The Queries tab "
                    f"says which ones use it. An index often helps more than the next size up{_bigger(member)}.")


def _speed_finding(facts: DatabaseFacts, member: Member, limit: Limit) -> Finding:
    storage = facts.database.storage
    fix = (commands.modify_database(facts.database, "--storage-type gp3") if storage.kind == "gp2"
           else commands.modify_database(facts.database, f"--iops {gp3_included_iops(facts.database) * _GROW_TO}"))
    return ("warn", f"{whose(facts, member)} disk is as fast as it may go: {limit.says} in its busiest hours, and the rest "
                    f"wait. Find what reads so much first, then raise it ({fix}).")


def _capacity_finding(facts: DatabaseFacts, member: Member, limit: Limit) -> Finding:
    most = (facts.database.most_acus or 0) * _GROW_TO
    raised = commands.modify_database(facts.database, "--serverless-v2-scaling-configuration "
                                      f"'MinCapacity={facts.database.least_acus or 0:g},MaxCapacity={most:g}'")
    return ("warn", f"{who(facts, member)} is at the most capacity it may use: {limit.says}, so it can't scale up when more "
                    f"arrives. Raise the most, which costs more only while it's used ({raised}).")


_LIMIT_FINDINGS = {
    STORAGE: _storage_finding, CONNECTIONS: _connections_finding, MEMORY: _memory_finding, CPU: _cpu_finding,
    SPEED: _speed_finding, CAPACITY: _capacity_finding,
}


def _member_findings(facts: DatabaseFacts, member: Member) -> list[Finding]:
    """
    What one machine runs short of, whether its queries queue for the CPU, and how far a replica is behind.
    """
    hours, found = facts.hours.get(member.name, []), []
    limits = [limit for limit in member_limits(facts, member) if limit.tone != "ok"]
    found += [_LIMIT_FINDINGS[limit.key](facts, member, limit) for limit in limits]
    load, vcpus = busy(readings(hours, "load")), class_vcpus(member.instance_class)
    if load is not None and vcpus and load > vcpus and not any(limit.key == CPU for limit in limits):
        found.append(("warn", f"{whose(facts, member)} queries wait on each other or the disk: {load:.1f} were running at "
                              f"once in its busiest hours, more than its {vcpus} vCPUs can work on. The Queries tab says "
                              "what they wait for."))
    credits = usual_least(readings(hours, "credits"))
    if member.is_burstable and credits is not None and credits < CREDITS_LOW:
        found.append(("warn", f"{who(facts, member)} runs out of CPU credits: a {member.instance_class} is made for short "
                              "bursts, and past its credits it slows down or is billed for more. Move to a class that "
                              f"isn't burstable ({commands.modify_member(member, '--db-instance-class db.m7g.large')})."))
    lag = highest(hours, "lag")
    if lag is not None and lag >= LAG_HIGH:
        found.append(("warn", f"{who(facts, member)} fell {lag:,.0f} seconds behind the database it copies: whoever reads "
                              "from it sees old rows. Long queries on it and big writes on the other are the usual reasons."))
    return found


def _support_findings(facts: DatabaseFacts, prices: dict[str, float]) -> list[Finding]:
    database, support = facts.database, facts.support
    if support is None:
        return []
    named, targets = f"{database.engine_title} {support.major}", commands.upgrade_targets(database)
    if is_past_support(facts):
        extra = extended_cost(facts, prices)
        price = f", {human_money(extra)} a month on top" if extra else ""
        return [("warn", f"{named} is past its standard support: AWS charges Extended Support for it{price}. See what it "
                         f"can be upgraded to, and try it on a copy first ({targets}).")]
    left = _days_to(support.standard_ends, facts.read_at)
    if left is None or left > _SUPPORT_SOON_DAYS:
        return []
    then = ("AWS upgrades it by itself then" if not database.has_extended_support
            else "after that AWS charges extra for every vCPU")
    when = f"ends in {_plural(left, 'day')}" if left >= 0 else "has ended"
    return [("warn", f"{named}'s standard support {when}: {then}. See what it can be upgraded to ({targets}).")]


def _waiting_findings(facts: DatabaseFacts) -> list[Finding]:
    """
    Certificates about to end, updates AWS will make, and settings that haven't been applied.
    """
    found: list[Finding] = []
    for member in facts.database.members:
        left = _days_to(member.certificate_ends, facts.read_at)
        if left is not None and left <= _CERTIFICATE_SOON_DAYS:
            when = f"ends in {_plural(left, 'day')}" if left >= 0 else "has ended"
            renew = commands.modify_member(member, "--ca-certificate-identifier rds-ca-rsa2048-g1")
            found.append(("warn", f"{whose(facts, member)} certificate {when}: clients that check it can't connect after "
                                  f"that. Give them RDS's new certificates first, then renew it ({renew})."))
        if member.pending:
            found.append(("info", f"{who(facts, member)} has a change waiting ({', '.join(member.pending)}): it's applied "
                                  "in its maintenance window, or at once with --apply-immediately. Some need a restart."))
    forced = [each for each in facts.maintenance if each.is_forced]
    if forced:
        found.append(("info", f"AWS will update it by itself: {forced[0].about or forced[0].action}. It happens in its "
                              "maintenance window and may restart it."))
    return found


def _can_halve(facts: DatabaseFacts, member: Member) -> bool:
    """
    Whether half the size would do: a quiet CPU even in its busiest hours, and most of its memory free.
    """
    hours, memory = facts.hours.get(member.name, []), facts.database.memory_gb(member)
    cpu, free = busy(readings(hours, "cpu")), usual_least(readings(hours, "memory_free"))
    if cpu is None or free is None or not memory or len(readings(hours, "cpu")) < FEWEST_HOURS:
        return False
    return cpu < _QUIET_CPU and free > memory * _BYTES_PER_GB * _FREE_ENOUGH


def _bill_findings(facts: DatabaseFacts, prices: dict[str, float]) -> list[Finding]:
    database, instances = facts.database, instances_cost(facts, prices)
    if database.is_stopped:
        return []
    if is_never_used(facts):
        price = f"{human_money(instances)} a month" if instances else "money every hour"
        return [("warn", f"Nobody connected to it in {over_days(facts.days, facts.until)}: its instances cost {price} all the "
                         "same. Stop it, though AWS starts it again after 7 days, or take a last snapshot and delete it "
                         f"({commands.stop(database)}).")]
    found: list[Finding] = []
    quiet = [member for member in database.members if smaller_class(member.instance_class) and _can_halve(facts, member)]
    if quiet and instances:
        smaller = smaller_class(quiet[0].instance_class)
        saving = instances / len(database.members) * len(quiet) / 2
        found.append(("info", f"{who(facts, quiet[0])} is bigger than it needs to be: its CPU stays under "
                              f"{_QUIET_CPU:.0f}% and most of its memory is free. Half the size saves about "
                              f"{human_money(saving)} a month, and changing it restarts it "
                              f"({commands.modify_member(quiet[0], f'--db-instance-class {smaller}')})."))
    saving = optimized_saving(facts, prices)
    if saving is not None and saving > _WORTH_SAVING:
        found.append(("info", f"It pays more for reads and writes than it needs to: I/O-Optimized storage charges nothing "
                              f"for them and saves about {human_money(saving)} a month "
                              f"({commands.modify_database(database, '--storage-type aurora-iopt1')})."))
    if database.storage.kind == "gp2" and not database.is_aurora:
        found.append(("info", "Its disk is gp2, the older kind: gp3 costs the same per GB and is at least 3,000 reads and "
                              f"writes a second fast ({commands.modify_database(database, '--storage-type gp3')})."))
    return found


def _recovery_findings(facts: DatabaseFacts) -> list[Finding]:
    """
    What happens when something breaks: its backups, and whether another machine takes over.
    """
    database, found = facts.database, []
    if not database.backup_days and not database.copy_of:
        found.append(("warn", "It keeps no backups: a dropped table or a lost disk can't be undone. Keep a week of them "
                              f"({commands.modify_database(database, '--backup-retention-period 7')})."))
    is_worth_a_standby = not database.is_stopped and not is_never_used(facts) and not database.copy_of
    if is_worth_a_standby and not database.is_cluster and not database.is_multi_az:
        found.append(("info", "It runs in one zone: if that fails, it's down until you restore a backup. A standby in "
                              "another zone takes over in a minute or two, and doubles the price "
                              f"({commands.modify_database(database, '--multi-az')})."))
    if database.is_aurora and len(database.members) == 1:
        found.append(("info", "It has no second instance: when this one fails, Aurora makes a new one, which can take ten "
                              "minutes or more. A reader takes over in under a minute, and costs as much as the writer "
                              f"({commands.add_reader(database, database.members[0].instance_class)})."))
    return found


def _safety_findings(facts: DatabaseFacts) -> list[Finding]:
    database, found = facts.database, []
    if database.is_public:
        exposed = next(member for member in database.members if member.is_public)
        closed = commands.modify_member(exposed, "--no-publicly-accessible")
        found.append(("warn", "It has a public address: only its security groups keep the internet out. Close it unless "
                              f"someone connects from outside the VPC ({closed})."))
    if not database.is_encrypted:
        found.append(("warn", "Its data isn't encrypted: that can't be turned on in place. Copy a snapshot with a KMS key "
                              "and restore the database from the copy."))
    if not database.is_protected:
        protect = commands.modify_database(database, "--deletion-protection")
        found.append(("info", f"Nothing stops it being deleted by mistake: deletion protection is free ({protect})."))
    return found


def _watching_findings(facts: DatabaseFacts) -> list[Finding]:
    dark = [member for member in facts.database.members if not member.load_days]
    if not dark or facts.database.is_stopped:
        return []
    enable = commands.modify_member(dark[0], "--enable-performance-insights --performance-insights-retention-period 7")
    return [("info", f"{who(facts, dark[0])} doesn't record which queries keep it busy: a week of it is free, and the "
                     f"Queries tab reads it. The smallest classes can't ({enable}).")]


def database_findings(facts: DatabaseFacts, prices: dict[str, float]) -> list[Finding]:
    """
    Everything worth fixing about a database, warnings first.
    """
    found = [finding for member in facts.database.members for finding in _member_findings(facts, member)]
    found += _support_findings(facts, prices) + _waiting_findings(facts) + _bill_findings(facts, prices)
    found += _recovery_findings(facts) + _safety_findings(facts) + _watching_findings(facts)
    return sorted(found, key=lambda pair: pair[0] != "warn")
