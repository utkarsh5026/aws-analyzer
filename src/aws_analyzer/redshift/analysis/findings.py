"""
What to fix about a warehouse, pure: ("warn" | "info", message) pairs, each saying what's wrong, why it matters and the
command to copy. The first ones are about it working, then its bill, then its safety.
"""

from __future__ import annotations

from ..._kit.days import last_days
from ..._kit.fmt import _plural, human_money
from ..models import UsageLimit, Warehouse, WarehouseFacts
from ..prices import NODE_TYPES, RETIRED_FAMILIES, SAME_SIZE_NEWER
from .cost import monthly_rpu_hours, newer_node_saving, pause_saving
from .usage import PERCENT, failed_share, idle_share, newest, readings, waiting_share

Finding = tuple[str, str]

DISK_HIGH = 80.0
CPU_HIGH = 90.0
WAITING_HIGH = 0.2
FAILED_HIGH = 0.05
LIMIT_NEAR = 0.8
IDLE_WORTH_PAUSING = 0.4
TOP_RPUS = 5632
_FEWEST_FAILED = 10
_FEWEST_BUSY_HOURS = 3
_NEVER = 1.0
_LOG_EXPORTS = "'[\"connectionlog\",\"userlog\"]'"
_ROOM_FOR_LIMIT = 1.5
_PERIOD_WORDS = {"daily": "day", "weekly": "week", "monthly": "month"}


def percent(share: float) -> str:
    """
    0.348 -> '35%'.
    """
    return f"{share * PERCENT:.0f}%"


def period_word(limit: UsageLimit) -> str:
    """
    A limit's period as a noun: 'day', 'week' or 'month'.
    """
    return _PERIOD_WORDS.get(limit.period, limit.period)


def is_never_used(facts: WarehouseFacts) -> bool:
    """
    Whether a running cluster had nobody connected in any hour of the window.
    """
    return facts.warehouse.is_cluster and not facts.warehouse.is_paused and idle_share(facts) == _NEVER


def spent_limit(facts: WarehouseFacts) -> UsageLimit | None:
    """
    The usage limit that has turned a Serverless workgroup's queries off, None when none has.
    """
    return next((limit for limit in facts.warehouse.limits if limit.is_spent and limit.stops_queries), None)


def unhealthy_hours(facts: WarehouseFacts) -> int:
    """
    The hours in which the cluster failed at least one of its health checks, a query Redshift sends it every minute.
    """
    return sum(value < 1 for value in readings(facts, "health"))


def is_retired(warehouse: Warehouse) -> bool:
    """
    Whether its nodes are a type AWS no longer offers.
    """
    return warehouse.node_type.startswith(RETIRED_FAMILIES)


def _more_nodes(warehouse: Warehouse) -> int:
    return next((count for count in warehouse.resize_options if count > warehouse.nodes), warehouse.nodes + 1)


def _resize(warehouse: Warehouse, options: str) -> str:
    return f"aws redshift resize-cluster --cluster-identifier {warehouse.name} {options}"


def _modify(warehouse: Warehouse, option: str) -> str:
    return f"aws redshift modify-cluster --cluster-identifier {warehouse.name} {option}"


def _update(warehouse: Warehouse, option: str) -> str:
    return f"aws redshift-serverless update-workgroup --workgroup-name {warehouse.name} {option}"


def _disk_findings(facts: WarehouseFacts) -> list[Finding]:
    disk = newest(facts, "disk")
    if disk is None or disk < DISK_HIGH:
        return []
    warehouse = facts.warehouse
    more = ("move to nodes with managed storage" if is_retired(warehouse) else
            f"add nodes with {_resize(warehouse, f'--number-of-nodes {_more_nodes(warehouse)}')}")
    return [("warn", f"Its disk is {disk:.0f}% full: queries sort and join on that same disk, so they start failing "
                     f"before it reaches 100%, and at 100% it takes no more writes. Drop tables nobody reads, or {more}")]


def _health_findings(facts: WarehouseFacts) -> list[Finding]:
    hours = unhealthy_hours(facts)
    if not hours:
        return []
    return [("warn", f"It failed its health check in {_plural(hours, 'hour')} of {last_days(facts.days, facts.until)}: "
                     "Redshift sends it a small query every minute, and those didn't come back. The Events tab may say why.")]


def _waiting_findings(facts: WarehouseFacts) -> list[Finding]:
    share = waiting_share(facts)
    if share is None or share < WAITING_HIGH:
        return []
    says = (f"Queries spend {percent(share)} of their time waiting in line: more arrive at once than it runs side by "
            "side, so they're slow before they start.")
    if facts.warehouse.is_serverless:
        raised = _update(facts.warehouse, f"--base-capacity {(facts.warehouse.base_rpus or 0) * 2}")
        return [("warn", f"{says} Find which ones with the SQL on the Queries tab, or start from more RPUs with "
                         f"{raised}")]
    return [("warn", f"{says} Find which ones with the SQL on the Queries tab. If short ones wait behind long ones, "
                     "turn on concurrency scaling for their queue in the cluster's parameter group (each cluster "
                     "earns up to an hour of it free a day).")]


def _busy_findings(facts: WarehouseFacts) -> list[Finding]:
    busy = sum(value >= CPU_HIGH for value in readings(facts, "cpu"))
    if busy < _FEWEST_BUSY_HOURS:
        return []
    return [("info", f"Its CPU averaged over {CPU_HIGH:.0f}% in {_plural(busy, 'hour')}: that's normal while a load "
                     "runs, and only a problem if someone was waiting for a query then.")]


def _failed_findings(facts: WarehouseFacts) -> list[Finding]:
    share, failed = failed_share(facts), facts.queries.failed or 0
    if share is None or share < FAILED_HIGH or failed < _FEWEST_FAILED:
        return []
    return [("warn", f"{failed:,.0f} queries failed in {last_days(facts.days, facts.until)}, {percent(share)} of "
                     "them all: the SQL on the Queries tab groups them by error message.")]


def _limit_finding(limit: UsageLimit) -> Finding | None:
    if limit.used is None or limit.used < limit.amount * LIMIT_NEAR:
        return None
    period = period_word(limit)
    used = f"{limit.used:,.0f} of its {limit.amount:,} RPU-hours for the {period} are used"
    raised = (f"aws redshift-serverless update-usage-limit --usage-limit-id {limit.id} "
              f"--amount {round(limit.amount * _ROOM_FOR_LIMIT)}")
    if limit.is_spent and limit.stops_queries:
        return "warn", f"Its queries are turned off: {used}. They start again next {period}, or now with {raised}"
    if limit.stops_queries:
        return "warn", f"It's close to turning its queries off: {used}, and that's what this limit does. Raise it with {raised}"
    return "info", f"It's close to a usage limit: {used}. The limit only tells you; queries keep running."


def _cap_findings(facts: WarehouseFacts) -> list[Finding]:
    """
    A Serverless workgroup nothing stops from spending: no ceiling on its RPUs and no limit that turns queries off.
    """
    warehouse = facts.warehouse
    if (warehouse.max_rpus or 0) > 0 or any(limit.stops_queries for limit in warehouse.limits):
        return []
    monthly = monthly_rpu_hours(facts) or 0
    amount = max(round(monthly * _ROOM_FOR_LIMIT), 100)
    command = (f"aws redshift-serverless create-usage-limit --resource-arn {warehouse.arn} "
               f"--usage-type serverless-compute --amount {amount} --period monthly --breach-action emit-metric")
    return [("warn", f"Nothing caps what it can spend: one runaway query can scale it up to {TOP_RPUS:,} RPUs. Set a "
                     f"ceiling with {_update(warehouse, f'--max-capacity {max(warehouse.base_rpus or 0, 8) * 4}')} "
                     f"or get a warning past an amount with {command}")]


def _paused_findings(warehouse: Warehouse) -> list[Finding]:
    if not warehouse.is_paused:
        return []
    return [("info", "Resume it when someone needs it: its nodes are billed again from then on. "
                     f"aws redshift resume-cluster --cluster-identifier {warehouse.name}")]


def _idle_findings(facts: WarehouseFacts, prices: dict[str, float]) -> list[Finding]:
    share, warehouse = idle_share(facts), facts.warehouse
    if share is None or warehouse.is_paused or share < IDLE_WORTH_PAUSING:
        return []
    saving = pause_saving(facts, prices, share)
    if saving is None:
        return []
    if share == _NEVER:
        return [("warn", f"Nobody connected in {last_days(facts.days, facts.until)}: its nodes still cost "
                         f"{human_money(saving)}/month. A paused cluster keeps its data and costs only the storage: "
                         f"aws redshift pause-cluster --cluster-identifier {warehouse.name}")]
    schedule = (f"aws redshift create-scheduled-action --scheduled-action-name {warehouse.name}-pause "
                "--schedule 'cron(0 20 ? * MON-FRI *)' --iam-role <role> "
                f"--target-action '{{\"PauseCluster\":{{\"ClusterIdentifier\":\"{warehouse.name}\"}}}}'")
    return [("info", f"Nobody is connected {percent(share)} of the time: its nodes are billed all the same, so pausing "
                     f"it in those hours would save up to {human_money(saving)}/month. A schedule pauses it at 20:00 "
                     f"UTC on weekdays (make another that resumes it): {schedule}")]


def _node_findings(facts: WarehouseFacts, prices: dict[str, float]) -> list[Finding]:
    warehouse = facts.warehouse
    if is_retired(warehouse):
        return [("warn", f"Its {warehouse.node_type} nodes are a type AWS has retired: you can't make more of them. "
                         "Move to RG or RA3, which bill storage apart from the nodes: take a snapshot, restore it to "
                         "a new cluster of the new type, and compare your queries on it before switching.")]
    saving = newer_node_saving(facts, prices)
    if saving is None or warehouse.is_paused:
        return []
    newer = SAME_SIZE_NEWER[warehouse.node_type]
    node = NODE_TYPES[newer]
    command = _resize(warehouse, f"--node-type {newer} --number-of-nodes {warehouse.nodes}")
    return [("info", f"The newer {newer} nodes cost {human_money(saving)}/month less: they have the same "
                     f"{node.vcpus} vCPUs and {node.memory_gb} GB each, on Graviton. Try your queries on a restored "
                     f"snapshot first, then {command}")]


def _public_findings(warehouse: Warehouse) -> list[Finding]:
    if not warehouse.is_public:
        return []
    command = (_modify(warehouse, "--no-publicly-accessible") if warehouse.is_cluster
               else _update(warehouse, "--no-publicly-accessible"))
    return [("warn", "It has a public address: only its security groups and passwords stand between it and the "
                     f"internet. If everything that uses it is in your VPC, turn that off with {command}")]


def _logging_findings(warehouse: Warehouse) -> list[Finding]:
    if warehouse.log_exports is None or warehouse.log_exports:
        return []
    command = (f"aws redshift enable-logging --cluster-identifier {warehouse.name} --log-destination-type cloudwatch "
               f"--log-exports {_LOG_EXPORTS}" if warehouse.is_cluster else
               f"aws redshift-serverless update-namespace --namespace-name {warehouse.namespace} "
               f"--log-exports {_LOG_EXPORTS}")
    return [("info", "It keeps no audit log: who connected, and from where, is gone after a few days. Send it to "
                     f"CloudWatch Logs with {command}")]


def _safety_findings(warehouse: Warehouse) -> list[Finding]:
    found = []
    if warehouse.snapshot_days == 0:
        found.append(("warn", "It takes no automatic snapshots: a dropped table can't be brought back, and it can't "
                              "be paused either. Keep a week of them with "
                              f"{_modify(warehouse, '--automated-snapshot-retention-period 7')}"))
    if not warehouse.is_encrypted:
        found.append(("warn", "Its data isn't encrypted on disk: snapshots of it aren't either. Turning it on copies "
                              f"the data in the background: {_modify(warehouse, '--encrypted')}"))
    if warehouse.is_cluster and warehouse.nodes == 1:
        found.append(("info", "It has a single node: if that node fails, the warehouse is down until it's replaced. "
                              "AWS advises two or more for production."))
    return found


def warehouse_findings(facts: WarehouseFacts, prices: dict[str, float]) -> list[Finding]:
    """
    Everything worth fixing about a warehouse, warnings first. A part that couldn't be read is never a finding.
    """
    warehouse = facts.warehouse
    found = [*_disk_findings(facts), *_health_findings(facts), *_waiting_findings(facts), *_failed_findings(facts)]
    found += [finding for limit in warehouse.limits if (finding := _limit_finding(limit))]
    if warehouse.is_serverless and "limits" not in facts.errors:
        found += _cap_findings(facts)
    if warehouse.is_cluster:
        found += [*_paused_findings(warehouse), *_idle_findings(facts, prices), *_node_findings(facts, prices)]
    found += [*_public_findings(warehouse), *_safety_findings(warehouse), *_busy_findings(facts),
              *_logging_findings(warehouse)]
    return sorted(found, key=lambda pair: pair[0] != "warn")
