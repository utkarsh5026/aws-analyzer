"""
The watcher: one thread that reads everything watched, together, for as long as something is watched. Every
LOOK_SECONDS it takes each thing's own cheap look (a queue's counts); once a minute it asks CloudWatch for every
thing's metrics in one call per region (planner.py), and for what's behind each failure. A thing just added is read
right away.

It goes on with the page closed, so what started failing meanwhile is there on coming back, but not for ever: after
UNSEEN_HOURS without any page asking for the wall it stops reading, and goes on when one does, so a forgotten server
doesn't bill CloudWatch for weeks. It reads and never changes anything.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from collections import deque
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _aws_refusal
from ..._kit.fmt import _utcnow
from ..notifications.center import BAD_NEWS, GOING_ON, GOOD_NEWS, WATCH, Notification, NotificationCenter
from ..runner import ReportRunner
from .alerts import RECOVERED, STARTED, Known, next_known
from .kinds import NotFound, WatchKind, built_in_kinds
from .model import BAD, READING, UNREAD, Event, Found, Number, Reading, Seen, Tile, Wait, WaitShown, Wall, Watch
from .planner import Batch, by_minute, chart_window, plan_batches, watching_cost
from .sets import opened_wall, shown_sets, unsaved_names
from .store import WatchStore
from .story import Clock, story, trouble_began
from .waits import TOLD, after_check, begin

LOOK_SECONDS = 20.0
METRIC_SECONDS = 58.0
FOUND_KEPT_SECONDS = 600.0
UNSEEN_HOURS = 12
LOOKS_KEPT = 180
EVENTS_KEPT = 30
MOST_WATCHES = 30
MOST_WAITS = 10
COST_HOURS = 8
READERS = 8

log = logging.getLogger("aws_analyzer.server")


class TooMany(ValueError):
    """
    One thing more than a wall holds.
    """


@dataclass
class _Held:
    """
    One watched thing and everything kept about it between reads.
    """

    watch: Watch
    kind: WatchKind
    found: Found | None = None
    found_at: float = 0.0
    series: dict[str, list[float | None]] = field(default_factory=dict)
    metrics_at: float = -math.inf
    series_from: datetime | None = None
    looks: deque[tuple[datetime, Any]] = field(default_factory=lambda: deque(maxlen=LOOKS_KEPT))
    cause: Any = None
    reading: Reading = field(default_factory=lambda: Reading(READING, "Reading…"))
    known: Known = field(default_factory=Known)
    read_at: datetime | None = None
    problem: str = ""


def refusal_words(exc: Exception) -> str:
    """
    An AWS refusal in a few words.
    """
    if isinstance(exc, ClientError):
        return _aws_refusal(exc)
    if isinstance(exc, BotoCoreError):
        return f"AWS couldn't be reached ({type(exc).__name__})"
    return str(exc)


class Watcher:
    """
    What's watched and what's known of it. `kinds` are the kinds it can watch (every built-in one), `store` where
    the list is kept, `center` the notifications it adds to (its own when none is given); `starts` False never starts
    the thread (tests call read() themselves).
    """

    def __init__(self, runner: ReportRunner, store: WatchStore, *, kinds: dict[str, WatchKind] | None = None,
                 center: NotificationCenter | None = None, starts: bool = True) -> None:
        self.runner = runner
        self.store = store
        self.kinds = built_in_kinds() if kinds is None else kinds
        self.starts = starts
        self.center = center or NotificationCenter()
        self.events: deque[Event] = deque(maxlen=EVENTS_KEPT)
        self.problem = ""
        self._held: dict[str, _Held] = {}
        self._others: list[Watch] = []
        self._clients: dict[str, Any] = {}
        self._lock = threading.RLock()
        self._reading = threading.Lock()
        self._wake = threading.Event()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._asked_at = time.monotonic()
        self._shelf = store.load_sets()
        for watch in store.load():
            self._hold(watch)
        self.center.keep_going_on(self._held)

    def _hold(self, watch: Watch) -> None:
        """
        Holds a watch from the file; one of a kind this version doesn't know is kept in the file, unread. One that was
        failing when the server stopped is known to be, so its recovery is still told.
        """
        kind = self.kinds.get(watch.kind)
        if kind is None:
            self._others.append(watch)
            return
        failure = self.center.going_on(watch.id)
        known = Known(True, True, failure.at) if failure else Known()
        self._held[watch.id] = _Held(watch, kind, known=known)

    def _save(self) -> None:
        self.store.save(self._watches() + self._others, self._shelf)

    def _watches(self) -> list[Watch]:
        return [held.watch for held in self._held.values()]

    def add(self, kind_key: str, name: str) -> str:
        """
        Watches one more thing, once it's found in the account; one already watched stays as it is. The ID it's
        watched by.
        """
        kind = self.kinds.get(kind_key)
        if kind is None:
            raise NotFound(f"A {kind_key or 'thing without a kind'} can't be watched yet.")
        watch = Watch(kind_key, name.strip())
        if not watch.name:
            raise NotFound(f"Say which {kind.title} to watch.")
        with self._lock:
            if watch.id in self._held:
                return watch.id
            self._check_room()
        found = kind.find(self.runner.core(kind.service), watch.name)
        with self._lock:
            known = self._held_as(kind_key, found)
            if known:
                return known
            self._check_room()
            self._held[watch.id] = _Held(watch, kind, found, time.monotonic())
            self._save()
        self._go()
        return watch.id

    def _held_as(self, kind_key: str, found: Found) -> str:
        """
        The ID this very thing is watched by already, whichever way it was named (its name, its ARN), '' when it isn't.
        """
        return next((held.watch.id for held in self._held.values()
                     if held.watch.kind == kind_key and held.found is not None and held.found.name == found.name
                     and held.found.region == found.region), "")

    def tell_when(self, kind_key: str, name: str, wait_key: str, about: str = "") -> None:
        """
        Tells once when something of a thing is over (its kind's waits), watching the thing too. Asked for again it
        goes on, and one that was told starts anew. A ValueError when it's so already, and the thing is then watched
        only if it was before.
        """
        kind = self.kinds.get(kind_key)
        wait_kind = next((each for each in kind.waits if each.key == wait_key), None) if kind else None
        if kind is None or wait_kind is None:
            raise NotFound(f"There's no telling when that happens to a {kind.title if kind else kind_key}.")
        before = set(self._held)
        watch_id = self.add(kind_key, name)
        held = self._held.get(watch_id)
        if held is None:
            return
        core = self.runner.core(kind.service)
        try:
            found = held.found or kind.find(core, held.watch.name)
            wait = begin(wait_kind, core, found, about, _utcnow())
            self._keep_new(held, wait)
        except (ValueError, ClientError, BotoCoreError):
            if watch_id not in before:
                self.remove(watch_id)
            raise
        self._go()

    def _keep_new(self, held: _Held, wait: Wait) -> None:
        with self._lock:
            same = next((each for each in held.watch.waits if each.id == wait.id), None)
            if same is not None and same.done_at is None:
                return
            others = tuple(each for each in held.watch.waits if each.id != wait.id)
            if len(others) >= MOST_WAITS:
                raise TooMany(f"That's {MOST_WAITS} things to tell about {held.watch.name}: take one away first.")
            held.watch = replace(held.watch, waits=(*others, wait))
            self._save()

    def forget_wait(self, watch_id: str, wait_id: str) -> None:
        """
        Takes one thing to tell away, over or not.
        """
        with self._lock:
            held = self._held.get(watch_id)
            if held is not None:
                held.watch = replace(held.watch, waits=tuple(each for each in held.watch.waits if each.id != wait_id))
                self._save()

    def _check_room(self) -> None:
        if len(self._held) >= MOST_WATCHES:
            raise TooMany(f"The wall holds {MOST_WATCHES} things: stop watching one first.")

    def remove(self, watch_id: str) -> None:
        """
        Stops watching a thing.
        """
        with self._lock:
            if self._held.pop(watch_id, None) is not None:
                self._save()
                self.center.keep_going_on(self._held)

    def save_set(self, name: str) -> None:
        """
        Saves what's on the wall as a set, in place of one of the same name. A ValueError in words when it can't be.
        """
        with self._lock:
            self._shelf = self._shelf.with_set(name, self._watches())
            self._save()

    def open_set(self, name: str) -> None:
        """
        Puts a set's things on the wall in place of what's there. Nothing is read to answer it: a thing that was
        there goes on as it was, a new one is found by the next round, which starts at once.
        """
        with self._lock:
            wanted = self._shelf.named(name)
            if wanted is None:
                raise NotFound(f"There's no set called {name} here.")
            before, self._held = self._held, {}
            for watch in opened_wall(wanted, [held.watch for held in before.values()]):
                if watch.id in before:
                    self._held[watch.id] = before[watch.id]
                elif watch.kind in self.kinds:
                    self._hold(watch)
            self._shelf = replace(self._shelf, open=wanted.name)
            self._save()
            self.center.keep_going_on(self._held)
        self._go()

    def forget_set(self, name: str) -> None:
        """
        Deletes a saved set. What's on the wall stays.
        """
        with self._lock:
            self._shelf = self._shelf.without(name)
            self._save()

    def wall(self) -> Wall:
        """
        Everything as it's known now. Nothing is read here; asking keeps the watcher going.
        """
        self._asked_at = time.monotonic()
        self._go(wakes=False)
        with self._lock:
            held, now, watches = list(self._held.values()), _utcnow(), self._watches()
            events = list(self.events)
            clock = Clock(max((each.series_from for each in held if each.series_from), default=chart_window(now)[0]),
                          events)
            tiles = [self._tile(each, clock) for each in held]
            return Wall(tiles=tiles, events=events, clock=clock.since, story=story(tiles, events, now),
                        kinds=[kind.offered() for kind in self.kinds.values()], most=MOST_WATCHES,
                        cost=watching_cost(sum(self._metric_count(each) for each in held), COST_HOURS),
                        cost_hours=COST_HOURS, problem=self.problem, sets=shown_sets(self._shelf, watches),
                        unsaved=unsaved_names(self._shelf, watches), notified=self.center.revision,
                        read_at=max((each.read_at for each in held if each.read_at), default=None))

    def _metric_count(self, held: _Held) -> int:
        return len(held.kind.metrics(held.found)) if held.found else 0

    def _log_groups(self, held: _Held) -> list[str]:
        """
        The log groups a thing writes to, when they're in the region the server's log pages read.
        """
        if held.found is None or held.kind.logs is None:
            return []
        home = self.runner.core(held.kind.service).region
        return held.kind.logs(held.found) if held.found.region == home else []

    @staticmethod
    def _numbers(held: _Held, clock: Clock) -> list[Number]:
        metrics = held.kind.metrics(held.found) if held.found and held.series else []
        return [Number(metric.label or metric.name, metric.unit,
                       clock.moved(held.series.get(metric.key, []), held.series_from), metric.is_trouble)
                for metric in metrics]

    def _tile(self, held: _Held, clock: Clock) -> Tile:
        reading = Reading(UNREAD, "Couldn't read it", held.problem) if held.problem else held.reading
        began = trouble_began(reading, held.series_from, held.watch.id, clock.events)
        if reading.chart is not None:
            chart = replace(reading.chart, values=clock.moved(reading.chart.values, held.series_from),
                            bad=[value or 0.0 for value in clock.moved(reading.chart.bad, held.series_from)])
            reading = replace(reading, chart=chart)
        found = held.found
        changed = held.kind.changed(found) if found and held.kind.changed else None
        return Tile(id=held.watch.id, kind=held.watch.kind, name=held.watch.name,
                    shown=found.name if found else held.watch.name, service=held.kind.service, title=held.kind.title,
                    region=found.region if found else "", href=held.kind.page(held.watch.name), reading=reading,
                    since=held.known.since, read_at=held.read_at, began=began.at if began else None,
                    began_earlier=began is not None and began.is_older, numbers=self._numbers(held, clock),
                    marks=clock.marks(held.watch.id, changed), log_groups=self._log_groups(held),
                    waits=[WaitShown(wait.id, wait.key, wait.about, wait.label, wait.asked, wait.says, wait.is_bad,
                                     wait.done_at) for wait in held.watch.waits])

    def _go(self, *, wakes: bool = True) -> None:
        """
        Starts the thread when something is watched and it isn't running, or wakes it to read at once.
        """
        if not self.starts or not self._held or self._stop.is_set():
            return
        if wakes:
            self._wake.set()
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._thread = threading.Thread(target=self._run, name="aws-analyzer-watch", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        """
        Ends the thread, when the server stops.
        """
        self._stop.set()
        self._wake.set()

    def _is_wanted(self) -> bool:
        return bool(self._held) and time.monotonic() - self._asked_at < UNSEEN_HOURS * 3600

    def _run(self) -> None:
        while not self._stop.is_set() and self._is_wanted():
            self._wake.clear()
            try:
                self.read()
            except Exception:  # noqa: BLE001
                log.exception("Watch couldn't finish a read; it tries again in %.0f seconds", LOOK_SECONDS)
            self._wake.wait(LOOK_SECONDS)

    def read(self, now: datetime | None = None) -> None:
        """
        One round: finds what isn't found yet, looks at what has a look of its own, reads the metrics that are due,
        and says what each thing's numbers mean.
        """
        with self._reading:
            with self._lock:
                held = list(self._held.values())
            moment = now or _utcnow()
            with ThreadPoolExecutor(max_workers=READERS, thread_name_prefix="aws-analyzer-watch") as pool:
                list(pool.map(lambda each: self._find_and_look(each, moment), held))
                fresh = self._read_metrics([each for each in held if self._is_due(each)], moment)
                list(pool.map(lambda each: self._judge(each, moment, is_fresh=each.watch.id in fresh), held))
                list(pool.map(lambda each: self._check_waits(each, moment), held))

    def _is_due(self, held: _Held) -> bool:
        return held.found is not None and time.monotonic() - held.metrics_at >= METRIC_SECONDS

    def _guarded(self, held: _Held, read: Callable[[], Any]) -> Any:
        """
        What read() returns, or None with the reason kept as the thing's problem.
        """
        try:
            result = read()
        except (ClientError, BotoCoreError, ValueError) as exc:
            held.problem = refusal_words(exc)
            return None
        held.problem = ""
        return result

    def _find_and_look(self, held: _Held, now: datetime) -> None:
        """
        Finds the thing again every FOUND_KEPT_SECONDS (its timeout, its last deploy), then takes its look.
        """
        core = self.runner.core(held.kind.service)
        if held.found is None or time.monotonic() - held.found_at > FOUND_KEPT_SECONDS:
            found = self._guarded(held, lambda: held.kind.find(core, held.watch.name))
            if found is None:
                return
            held.found, held.found_at = found, time.monotonic()
        if held.kind.look is None:
            return
        look = self._guarded(held, lambda: held.kind.look(core, held.found))
        if look is not None:
            held.looks.append((now, look))

    def _client(self, region: str, held: _Held) -> Any:
        """
        CloudWatch's client in a region, made once on the session of the first thing watched there.
        """
        if region not in self._clients:
            core = self.runner.core(held.kind.service)
            self._clients[region] = core.session.client("cloudwatch", region_name=region or None, config=core._config)
        return self._clients[region]

    def _read_metrics(self, due: list[_Held], now: datetime) -> set[str]:
        """
        Every due thing's metrics, together, and the IDs of those read.
        """
        by_id = {each.watch.id: each for each in due}
        batches = plan_batches([(each.watch.id, each.found.region, each.kind.metrics(each.found)) for each in due])
        fresh: set[str] = set()
        problem = ""
        for batch in batches:
            try:
                self._read_batch(batch, by_id, now)
            except (ClientError, BotoCoreError) as exc:
                problem = refusal_words(exc)
                continue
            fresh.update(asked.tile_id for asked in batch.asked)
        if batches:
            self.problem = problem
        return fresh

    def _read_batch(self, batch: Batch, by_id: dict[str, _Held], now: datetime) -> None:
        since, until = chart_window(now)
        client = self._client(batch.region, by_id[batch.asked[0].tile_id])
        points: dict[str, dict[datetime, float]] = {}
        params: dict[str, Any] = {"MetricDataQueries": batch.queries(), "StartTime": since, "EndTime": until}
        while True:
            answer = client.get_metric_data(**params)
            for result in answer.get("MetricDataResults", []):
                moments = [moment.astimezone(timezone.utc) for moment in result.get("Timestamps", [])]
                points.setdefault(result["Id"], {}).update(zip(moments, result.get("Values", [])))
            if not answer.get("NextToken"):
                break
            params["NextToken"] = answer["NextToken"]
        for place, asked in enumerate(batch.asked):
            held = by_id[asked.tile_id]
            held.series[asked.metric.key] = by_minute(points.get(f"m{place}", {}), since)
            held.metrics_at, held.series_from = time.monotonic(), since

    def _seen(self, held: _Held, now: datetime) -> Seen:
        return Seen(held.found, now, dict(held.series), list(held.looks), held.cause, held.series_from)

    def _judge(self, held: _Held, now: datetime, *, is_fresh: bool) -> None:
        """
        What the thing's numbers say now and whether that's news; what's behind a failure is looked up once its
        metrics are fresh. Nothing is said before anything was read.
        """
        if held.found is None:
            return
        if not (held.series or held.looks):
            if self.problem:
                held.reading = Reading(UNREAD, "Couldn't read it", self.problem)
            return
        reading = held.kind.read(self._seen(held, now), held.watch.name)
        if reading.state != BAD:
            held.cause = None
        elif is_fresh and held.kind.dig is not None:
            core = self.runner.core(held.kind.service)
            held.cause = self._dig(held, core, now)
            reading = held.kind.read(self._seen(held, now), held.watch.name)
        with self._lock:
            held.reading, held.read_at = reading, now
            if is_fresh or held.kind.look is not None:
                self._tell(held, reading, now)

    def _check_waits(self, held: _Held, now: datetime) -> None:
        """
        Moves each thing to tell about on, and tells the ones that are over. A round that couldn't read the thing, or
        a check AWS refused, leaves them waiting.
        """
        if held.found is None or held.problem:
            return
        core = self.runner.core(held.kind.service)
        checks = {each.key: each.check for each in held.kind.waits}
        for wait in held.watch.waits:
            if wait.done_at is not None or wait.key not in checks:
                continue
            try:
                checked = checks[wait.key](core, self._seen(held, now), wait.state)
            except (ClientError, BotoCoreError, KeyError, TypeError, ValueError) as exc:
                log.info("Watch couldn't check whether %s of %s: %s", wait.label, held.watch.name, refusal_words(exc))
                continue
            self._keep_checked(held, wait, after_check(wait, checked, now))

    def _keep_checked(self, held: _Held, before: Wait, after: Wait) -> None:
        """
        Puts a checked wait in the place of the one it was, unless that was taken away meanwhile.
        """
        with self._lock:
            is_there = any(each is before for each in held.watch.waits)
            if not is_there or held.watch.id not in self._held:
                return
            held.watch = replace(held.watch, waits=tuple(after if each is before else each for each in held.watch.waits))
            if after.state != before.state or after.done_at:
                self._save()
            if after.done_at:
                self._happened(held, Event(what=TOLD, tile_id=held.watch.id, shown=held.found.name,
                                           service=held.kind.service, says=after.says,
                                           more=f"You asked to be told when {after.label}", at=after.done_at,
                                           wait=after.id, is_bad=after.is_bad))

    def _dig(self, held: _Held, core: Any, now: datetime) -> Any:
        """
        What's behind a failure, or what was known of it when AWS doesn't let it be read: the tile says it's failing
        all the same.
        """
        try:
            return held.kind.dig(core, self._seen(held, now))
        except (ClientError, BotoCoreError) as exc:
            log.info("Watch couldn't read what's behind %s: %s", held.watch.name, refusal_words(exc))
            return held.cause

    def _tell(self, held: _Held, reading: Reading, now: datetime) -> None:
        held.known, news = next_known(held.known, reading.state, now)
        if news and held.watch.id in self._held:
            self._happened(held, Event(what=news, tile_id=held.watch.id, shown=held.found.name,
                                       service=held.kind.service, says=reading.says, more=reading.more, at=now))

    def _happened(self, held: _Held, event: Event) -> None:
        self.events.append(replace(event, notification=self._notify(held, event)))

    def _notify(self, held: _Held, event: Event) -> str:
        """
        Keeps an event in the notification centre and returns its ID there. A recovery ends its failure's notification;
        one of a thing that was failing already when it was added has none to end, and '' is returned.
        """
        if event.what == RECOVERED:
            return self.center.recovered(event.tile_id, event.at)
        has_started = event.what == STARTED
        links = held.reading.links if has_started else []
        href, action = (links[0].href, links[0].label) if links else (held.kind.page(held.watch.name), "Open it")
        return self.center.add(Notification(
            id=f"{WATCH}|{event.tile_id}|{event.wait}|{event.at.isoformat()}", source=WATCH, service=event.service,
            tone=BAD_NEWS if has_started or event.is_bad else GOOD_NEWS, title=f"{event.shown}: {event.says}",
            more=event.more, href=href, at=event.at, action=action, thing=event.tile_id,
            state=GOING_ON if has_started else ""))
