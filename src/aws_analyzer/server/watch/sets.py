"""
Saved sets: a wall kept under a name ("Checkout", "Nightly ETL"), so its things come back together with a click. A set
is only names; opening one puts its things on the wall in place of what's there. Pure: the watcher holds the wall, the
store keeps the file.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from .model import SetShown, Watch

LONGEST_NAME = 40
MOST_SETS = 20


@dataclass(frozen=True)
class WatchSet:
    """
    Things watched together under a name, in the wall's order, without what to tell about them.
    """

    name: str
    things: tuple[Watch, ...]

    def holds(self, watch: Watch) -> bool:
        """
        Whether a watched thing is in it.
        """
        return any(each.id == watch.id for each in self.things)


@dataclass(frozen=True)
class SetShelf:
    """
    Every saved set, in the order they were first saved, and the name of the one opened or saved last ('' for none).
    """

    sets: tuple[WatchSet, ...] = ()
    open: str = ""

    def named(self, name: str) -> WatchSet | None:
        """
        The set of that name, however its capitals and spaces are written.
        """
        wanted = _key(name)
        return next((each for each in self.sets if _key(each.name) == wanted), None)

    def with_set(self, name: str, watches: Iterable[Watch]) -> SetShelf:
        """
        The shelf once these are saved as `name`, which is then the open one. A set of that name is replaced where it
        stands. A ValueError in words when they can't be.
        """
        clean = " ".join(name.split())
        things = tuple(Watch(each.kind, each.name) for each in watches)
        if not clean:
            raise ValueError("Give the set a name.")
        if len(clean) > LONGEST_NAME:
            raise ValueError(f"A set's name can have {LONGEST_NAME} characters at most.")
        if not things:
            raise ValueError("There's nothing on the wall to save: watch something first.")
        saved, before = WatchSet(clean, things), self.named(clean)
        if before is not None:
            return SetShelf(tuple(saved if each is before else each for each in self.sets), clean)
        if len(self.sets) >= MOST_SETS:
            raise ValueError(f"That's {MOST_SETS} sets already: delete one first.")
        return SetShelf((*self.sets, saved), clean)

    def without(self, name: str) -> SetShelf:
        """
        The shelf once the set of that name is deleted.
        """
        gone = self.named(name)
        if gone is None:
            return self
        return SetShelf(tuple(each for each in self.sets if each is not gone), "" if gone.name == self.open else self.open)


def _key(name: str) -> str:
    return " ".join(name.split()).casefold()


def _short(watch: Watch) -> str:
    return watch.name.rsplit(":", 1)[-1] if watch.name.startswith("arn:") else watch.name


def _is_waited_for(watch: Watch) -> bool:
    return any(wait.done_at is None for wait in watch.waits)


def _is_changed(opened: WatchSet, watches: list[Watch]) -> bool:
    """
    Whether the wall isn't what the set holds any more. A thing that only stayed because it's waited for doesn't count.
    """
    there = {watch.id for watch in watches}
    extra = [watch for watch in watches if not opened.holds(watch) and not _is_waited_for(watch)]
    return bool(extra) or any(thing.id not in there for thing in opened.things)


def shown_sets(shelf: SetShelf, watches: list[Watch]) -> list[SetShown]:
    """
    The sets as the page lists them, the open one saying whether the wall has changed since.
    """
    return [SetShown(each.name, [_short(thing) for thing in each.things], each.name == shelf.open,
                     each.name == shelf.open and _is_changed(each, watches)) for each in shelf.sets]


def unsaved_names(shelf: SetShelf, watches: list[Watch]) -> list[str]:
    """
    The things on the wall that opening a set would lose: in no set, and not waited for (those stay).
    """
    return [_short(watch) for watch in watches
            if not _is_waited_for(watch) and not any(each.holds(watch) for each in shelf.sets)]


def opened_wall(wanted: WatchSet, watches: list[Watch]) -> list[Watch]:
    """
    The wall once a set is opened: its things in their order, one that's watched already with what's to tell about it,
    then whatever else is still waited for, so nothing asked to be told is lost.
    """
    there = {watch.id: watch for watch in watches}
    of_set = [there.get(thing.id, thing) for thing in wanted.things]
    return of_set + [watch for watch in watches if _is_waited_for(watch) and not wanted.holds(watch)]
