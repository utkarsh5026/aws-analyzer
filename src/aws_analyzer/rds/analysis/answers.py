"""
Answers to what someone asks next about a database, pure: whether what it runs out of is serious, why its disk fills,
whether the fix interrupts anyone, and why it's charged extra for an old version. A sentence that answers the question,
then the facts it rests on. A database with nothing wrong has none.
"""

from __future__ import annotations

from ..._kit.answers import SERIOUS, QuickAnswer
from ..._kit.fmt import human_money, human_size
from ..models import Database, DatabaseFacts
from .cost import extended_cost, is_past_support
from .findings import day_words
from .limits import CAPACITY, CONNECTIONS, CPU, MEMORY, SPEED, STORAGE, Limit, tightest
from .overview import DatabaseOverview
from .questions import sql_questions
from .standing import _down
from .usage import disk_growth

FILLING = "Why is its disk filling?"
INTERRUPTING = "Will fixing it interrupt anyone?"
EXTRA = "Why am I charged extra?"

_THEN = {
    CONNECTIONS: ("Yes, when it gets busier: it turns new connections away.",
                  "Whoever is connected already carries on, and nothing is lost."),
    MEMORY: ("It slows it down first, and can bring it down.",
             "A database that runs out of memory restarts, and every query running then fails."),
    CPU: ("It's slow, not broken.", "Queries wait for their turn on the CPU. Nothing is lost while they do."),
    SPEED: ("It's slow, not broken.", "Reads and writes past what the disk may do wait. Nothing is lost while they do."),
    CAPACITY: ("It's slow when it's busiest, not broken.",
               "It can't scale up past its most, so queries share what there is. Nothing is lost."),
}


def _strain(overview: DatabaseOverview) -> Limit | None:
    """
    The limit the page opens with; None for a database that's down, stopped or far from all of them.
    """
    limit = tightest(overview.limits)
    is_resting = overview.facts.database.is_stopped or _down(overview.facts) is not None
    return None if limit is None or limit.tone == "ok" or is_resting else limit


def _storage_seriousness(limit: Limit) -> QuickAnswer:
    points = [f"{limit.says}.", "A full disk stops reads as well as writes, until it's given more storage.",
              "Giving it more now is quick, and doing it once it has stopped isn't."]
    if limit.days is None:
        return QuickAnswer(SERIOUS, "Yes: there's little room left before it stops.", points, "bad")
    return QuickAnswer(SERIOUS, f"Yes: in {day_words(limit.days)} it stops, for everyone.", points, "bad")


def _unprotected_seriousness(facts: DatabaseFacts) -> QuickAnswer | None:
    database = facts.database
    if database.is_stopped or database.backup_days or database.copy_of:
        return None
    return QuickAnswer(SERIOUS, "Not today, but a mistake couldn't be undone.",
                       ["It keeps no backups: a dropped table, a bad delete or a lost disk is gone for good.",
                        "It works as it should until then, so nothing warns you."], "warn")


def serious_answer(overview: DatabaseOverview) -> QuickAnswer | None:
    """
    Whether what the page opens with is serious: stopped, close to a limit, or with no backup to go back to.
    """
    stands = _down(overview.facts)
    if stands is not None:
        return QuickAnswer(SERIOUS, "Yes: nobody can use it until it's back.", [stands.detail], "bad")
    limit = _strain(overview)
    if limit is None:
        return _unprotected_seriousness(overview.facts)
    if limit.key == STORAGE:
        return _storage_seriousness(limit)
    headline, then = _THEN[limit.key]
    return QuickAnswer(SERIOUS, headline, [f"{limit.label}: {limit.says}.", then], "warn")


def filling_answer(overview: DatabaseOverview) -> QuickAnswer | None:
    """
    How fast the disk fills, and what could be doing it, which only the database itself can say.
    """
    limit, facts = _strain(overview), overview.facts
    if limit is None or limit.key != STORAGE:
        return None
    member = next((each for each in facts.database.members if each.name == limit.member), None)
    daily = disk_growth(facts, member) if member else None
    if daily is None:
        return None
    points = ["From outside I can't see what's growing. It's usually a table, its logs, or old rows a transaction left "
              "open keeps from being cleaned up."]
    if sql_questions(facts.database):
        points.append("The Queries tab has the SQL to run in it: the tables that take the space, and what has been "
                      "running longest.")
    points.append("If it's only more data, more storage is the right fix. If it's something left open, it would fill "
                  "that too.")
    return QuickAnswer(FILLING, f"It grows by about {human_size(int(daily))} a day.", points, "warn")


def _new_size_answer(database: Database) -> QuickAnswer:
    takes_over = database.is_multi_az or len(database.members) > 1
    how_long = ("Another machine takes over meanwhile, so it's usually a minute or two." if takes_over else
                "It has no second machine to take over, so count on several minutes.")
    return QuickAnswer(INTERRUPTING, "A bigger size does, for a moment: it restarts on the new machine.",
                       [how_long, "Without --apply-immediately it waits for the maintenance window"
                                  f"{f' ({database.maintenance_window}, UTC)' if database.maintenance_window else ''}.",
                        "Making a query cheaper interrupts nobody, so look at the Queries tab first."], "warn")


def interrupting_answer(overview: DatabaseOverview) -> QuickAnswer | None:
    """
    Whether the fix for the limit it's closest to takes the database away from whoever uses it.
    """
    limit = _strain(overview)
    if limit is None:
        return None
    if limit.key in (CPU, MEMORY):
        return _new_size_answer(overview.facts.database)
    if limit.key == CONNECTIONS:
        return QuickAnswer(INTERRUPTING, "Closing idle connections doesn't, if the application opens new ones.",
                           ["A pool such as RDS Proxy goes in front: each application changes its address when it "
                            "suits it."], "ok")
    if limit.key == CAPACITY:
        return QuickAnswer(INTERRUPTING, "No: the most capacity can be raised while it's in use.", [], "ok")
    points = ["It may be a little slower while the change is made."]
    points.append("After one storage change RDS makes you wait hours before the next, so ask for enough at once.")
    if limit.key == STORAGE:
        points.append("The disk can't shrink again.")
    return QuickAnswer(INTERRUPTING, "No: its disk is changed while it's in use.", points, "ok")


def extra_answer(overview: DatabaseOverview, prices: dict[str, float]) -> QuickAnswer | None:
    """
    What Extended Support is, and what it costs, for a version past its standard support.
    """
    facts = overview.facts
    extra = extended_cost(facts, prices) if facts.support is not None and is_past_support(facts) else None
    if not extra:
        return None
    named = f"{facts.database.engine_title} {facts.support.major}"
    return QuickAnswer(EXTRA, f"{named} is past its standard support, and AWS charges to keep patching it.",
                       [f"That's about {human_money(extra)} of the bill a month, on top of the instances.",
                        "It ends when you upgrade. A major upgrade takes the database offline for a while and can change "
                        "how queries run, so try it on a copy first."], "warn")


def database_answers(overview: DatabaseOverview, prices: dict[str, float]) -> list[QuickAnswer | None]:
    """
    Everything Nim can say about a database, None where its facts don't answer the question.
    """
    return [filling_answer(overview), serious_answer(overview), interrupting_answer(overview),
            extra_answer(overview, prices)]
