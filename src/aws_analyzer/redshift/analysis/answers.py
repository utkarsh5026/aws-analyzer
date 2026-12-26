"""
Answers to what someone asks next about a warehouse, pure: whether what's wrong is serious, why its queries wait, what
the money goes on when hardly anyone uses it, and whether pausing it is safe. A sentence that answers the question, then
the facts it rests on. A warehouse with nothing wrong has none.
"""

from __future__ import annotations

from ..._kit.answers import COST, SERIOUS, QuickAnswer
from ..._kit.fmt import _plural, human_money
from ..models import WarehouseFacts
from .cost import nodes_cost, pause_saving, warehouse_cost
from .findings import DISK_HIGH, IDLE_WORTH_PAUSING, WAITING_HIGH, percent, period_word, spent_limit
from .standing import STORAGE_FULL, _down
from .usage import average, failed_share, highest, idle_share, newest, waiting_share

WAITING = "Why do queries wait?"
PAUSING = "Is it safe to pause?"
_SPARE_CPU = 50.0


def _down_answer(facts: WarehouseFacts) -> QuickAnswer | None:
    if _down(facts) is None:
        return None
    if facts.warehouse.status.lower() == STORAGE_FULL:
        return QuickAnswer(SERIOUS, "Yes: it can't take new data, and big queries fail.",
                           ["What's stored is safe, and queries that need little room still run.",
                            "Loads fail until there's room, so run the ones that failed again afterwards."], "bad")
    limit = spent_limit(facts)
    if limit is not None:
        return QuickAnswer(SERIOUS, f"Yes: no query runs on it until a new {period_word(limit)} starts.",
                           ["Its data isn't touched. Loads and dashboards that ran into this have to run again.",
                            "The limit did what it was set up for, so check what used it all before raising it."], "bad")
    return QuickAnswer(SERIOUS, "Yes: nobody can query it until it's back.",
                       ["Redshift keeps the data apart from a node that fails, and replaces the node by itself.",
                        "If it stays like this, open a case with AWS support: that isn't something you can fix."], "bad")


def serious_answer(facts: WarehouseFacts) -> QuickAnswer | None:
    """
    Whether what the page opens with is serious: down, nearly full or waiting. None for anything else.
    """
    down = _down_answer(facts)
    if down is not None or facts.warehouse.is_paused:
        return down
    disk, waiting = newest(facts, "disk"), waiting_share(facts)
    if disk is not None and disk >= DISK_HIGH:
        return QuickAnswer(SERIOUS, "Not yet, but it gets there before the disk is full.",
                           [f"It's {disk:.0f}% full, and a query that sorts or joins writes to that same disk. One that "
                            "runs out of room there fails, though its data would fit.",
                            "At 100% it takes no more writes."], "warn")
    if waiting is None or waiting < WAITING_HIGH:
        return None
    failed = failed_share(facts)
    points = [f"Waiting is {percent(waiting)} of the time queries take, so people see a slow warehouse. Nothing is lost."]
    if failed is not None:
        points.append(f"{percent(failed)} of its queries failed." if failed else "None of its queries failed.")
    return QuickAnswer(SERIOUS, "It's slow, not broken.", points, "warn")


def waiting_answer(facts: WarehouseFacts) -> QuickAnswer | None:
    """
    Why queries wait in line, and whether a bigger warehouse would help: its CPU tells the two apart.
    """
    waiting = waiting_share(facts)
    if waiting is None or waiting < WAITING_HIGH:
        return None
    cpu, connected = average(facts, "cpu"), highest(facts, "connections")
    points = []
    if cpu is not None and cpu < _SPARE_CPU:
        points.append(f"It isn't short of power: its CPU averages {cpu:.0f}%. More nodes would cost more and leave the "
                      "line, so look at the queue first.")
    elif cpu is not None:
        points.append(f"Its CPU averages {cpu:.0f}% too, so each query also takes long to get off it.")
    if connected:
        points.append(f"At most {_plural(int(connected), 'connection')} at once.")
    points.append("A long query holds its place in line until it's done. The SQL on the Queries tab says which ones do.")
    return QuickAnswer(WAITING, "More arrive at once than it runs side by side.", points, "warn")


def cost_answer(facts: WarehouseFacts, prices: dict[str, float]) -> QuickAnswer | None:
    """
    What the money goes on, for a running cluster nobody is connected to much of the time.
    """
    share, parts = idle_share(facts), warehouse_cost(facts, prices)
    is_idle = share is not None and share >= IDLE_WORTH_PAUSING
    if not facts.warehouse.is_cluster or facts.warehouse.is_paused or not is_idle or not parts:
        return None
    points = [f"{part.label}, {human_money(part.monthly)}/month: {part.basis}." for part in parts]
    wasted = (nodes_cost(facts, prices) or 0.0) * share
    points.append(f"Nobody was connected {percent(share)} of the time, which is about {human_money(wasted)} of it a "
                  "month.")
    return QuickAnswer(COST, "You pay for its nodes every hour it's on, whether anyone queries it or not.", points,
                       "warn")


def pausing_answer(facts: WarehouseFacts, prices: dict[str, float]) -> QuickAnswer | None:
    """
    What pausing a mostly idle cluster does to its data and to whoever comes back. None when it would save nothing.
    """
    warehouse, share = facts.warehouse, idle_share(facts)
    if warehouse.is_paused or share is None or share < IDLE_WORTH_PAUSING or pause_saving(facts, prices, share) is None:
        return None
    if warehouse.snapshot_days == 0:
        return QuickAnswer(PAUSING, "Not yet: a cluster with no automatic snapshots can't be paused.",
                           ["Keep a few days of them first: aws redshift modify-cluster --cluster-identifier "
                            f"{warehouse.name} --automated-snapshot-retention-period 7"], "warn")
    return QuickAnswer(PAUSING, "Yes, in the hours nobody needs it: its data stays.",
                       ["While it's paused nothing can connect, so a load or dashboard scheduled then fails.",
                        "Resuming takes a few minutes. The first queries are slower, until it has its data at hand "
                        "again.",
                        "CloudWatch only says that nobody was connected, not who meant to be: ask before you schedule "
                        "it."], "ok")


def warehouse_answers(facts: WarehouseFacts, prices: dict[str, float]) -> list[QuickAnswer | None]:
    """
    Everything Nim can say about a warehouse, None where its facts don't answer the question.
    """
    return [waiting_answer(facts), serious_answer(facts), cost_answer(facts, prices), pausing_answer(facts, prices)]
