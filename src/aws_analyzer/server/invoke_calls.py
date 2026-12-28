"""
The calls the Invoke tab made to each Lambda function, side by side: each with an event of its own, sent while others
still run. Calls live here, not in the page, so leaving the tab or reloading it loses none; a restart forgets them.

- At most CALLS_AT_ONCE run at a time, over every function, on threads of their own; the rest wait for their turn and
  can still be taken back (`FunctionCalls.cancel`). One that was sent can't.
- While any call to a function is under way, one thread follows its log (the lambda_functions/lines feed) for all of
  them. Lambda says which run is a call's only when it answers, so until then `match_runs` guesses by when each began.
  The lines that come with an answer have no times, so it goes on for up to SETTLES_WITHIN after the last one, and the
  run as CloudWatch Logs holds it, each line with its time, takes their place.
- The page asks for the calls that changed since it last looked (`FunctionCalls.look`), as often as it likes: nothing
  is read from AWS for it.
- Each call is also a Job and an errand (jobs.py, notifications/errands.py), so the bell tells how it ended.
"""

from __future__ import annotations

import logging
import secrets
import threading
import time
import traceback
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.datasets import json_value
from .._kit.errors import _aws_refusal, _error_code
from .._kit.fmt import _utcnow
from .._kit.text import _clip
from ..lambda_functions.analysis.invoke import event_payload
from ..lambda_functions.analyzer import LambdaAnalyzer
from .feeds import FEEDS
from .jobs import DONE as JOB_DONE
from .jobs import FAILED as JOB_FAILED
from .jobs import STOPPED as JOB_STOPPED
from .jobs import Job
from .lambda_invoke import (
    LATEST, SENT_SLACK, SERVICE, CantInvoke, InvokeAsked, InvokeBusy, InvokePage, function_page, invoke_outcome,
    invoke_page, moment_of, runs_since,
)
from .notifications.errands import INVOKE, Errand

log = logging.getLogger("aws_analyzer.server")
CALLS_AT_ONCE = 10
WAITING_MOST = 100
ANSWERED_KEPT = 50
RUNS_REMEMBERED = 200
LABEL_CHARS = 80
LINES_EVERY = 2.0
SETTLES_WITHIN = timedelta(seconds=20)
TAIL, LOG_GROUP = "tail", "cloudwatch"
WAITING, RUNNING, ANSWERED, FAILED, CANCELLED = "waiting", "running", "answered", "failed", "cancelled"
UNANSWERED = (WAITING, RUNNING)


@dataclass
class Call:
    """
    One call: its number (from 1, per function), what the page calls its event (`label`), what was asked, the job that
    makes it, and how far it got. `run` is the run its lines are most likely from until it answers; `page` is the
    call as the tab draws it, once it has. `changed` is the board's version when it last changed.
    """

    number: int
    label: str
    asked: InvokeAsked
    payload: bytes
    job: Job
    state: str = WAITING
    asked_at: datetime = field(default_factory=_utcnow)
    sent_at: datetime | None = None
    ended_at: datetime | None = None
    run: dict[str, Any] | None = None
    page: InvokePage | None = None
    notes: list[dict[str, str]] = field(default_factory=list)
    changed: int = 0

    def as_json(self) -> dict[str, Any]:
        return {
            "number": self.number, "label": self.label, "event": self.asked.event,
            "qualifier": self.asked.qualifier or LATEST, "dry_run": self.asked.dry_run, "job": self.job.id,
            "state": self.state, "asked_at": json_value(self.asked_at), "sent_at": json_value(self.sent_at),
            "ended_at": json_value(self.ended_at), "run": self.run,
            "page": json_value(asdict(self.page)) if self.page is not None else None, "notes": list(self.notes),
        }


@dataclass(frozen=True)
class Awaited:
    """
    A call whose run is looked for: its number, when it was sent, and the key of the run it was given before ('').
    """

    number: int
    sent: datetime
    given: str = ""


def match_runs(awaited: list[Awaited], runs: list[dict[str, Any]], answered: set[str]) -> dict[int, dict[str, Any]]:
    """
    The run each call under way most likely is, by its number, from the runs its log holds: never one whose request ID
    an answered call has. A call keeps the run it was given before; the others take, in the order they were sent, the
    first free run that began after them (SENT_SLACK early, for clocks a little apart).
    """
    free = {run["key"]: run for run in sorted(runs, key=lambda run: run["start"])
            if run["request_id"] not in answered}
    matched = {call.number: free.pop(call.given) for call in awaited if call.given in free}

    for call in sorted(awaited, key=lambda call: call.sent):
        if call.number in matched:
            continue
        key = next((key for key, run in free.items() if _began_after(run, call.sent)), None)
        if key is not None:
            matched[call.number] = free.pop(key)
    return matched


def _began_after(run: dict[str, Any], sent: datetime) -> bool:
    began = moment_of(run["start"])
    return began is not None and began >= sent - SENT_SLACK


class FunctionCalls:
    """
    The calls to one function, newest last, behind a lock. `version` goes up with every change, and `id` tells this
    board from the one a restarted server makes, whose versions start again.
    """

    def __init__(self) -> None:
        self.id = secrets.token_hex(4)
        self.version = 0
        self.is_watched = False
        self._calls: list[Call] = []
        self._made = 0
        self._lock = threading.Lock()

    def add(self, label: str, asked: InvokeAsked, payload: bytes, job: Job) -> Call:
        """
        A new call, waiting for its turn; InvokeBusy when WAITING_MOST wait already.
        """
        with self._lock:
            if sum(call.state == WAITING for call in self._calls) >= WAITING_MOST:
                raise InvokeBusy(f"{WAITING_MOST} calls to {asked.name} are waiting already: let some answer first.")
            self._made += 1
            call = Call(self._made, _clip(" ".join(label.split()), LABEL_CHARS), asked, payload, job)
            self._calls.append(call)
            self._touch(call)
            self._forget_old()
            return call

    def begin(self, call: Call) -> bool:
        """
        Marks a waiting call as sent, unless it was taken back or the server is stopping.
        """
        with self._lock:
            if call.state != WAITING or call.job.stop.is_set():
                return False
            call.state, call.sent_at = RUNNING, _utcnow()
            self._touch(call)
            return True

    def end(self, call: Call, state: str, *, page: InvokePage | None = None, note: str = "") -> None:
        with self._lock:
            call.state, call.ended_at, call.page = state, _utcnow(), page
            if page is not None:
                call.run = None
            if note:
                call.notes.append({"text": note, "level": "warn"})
            self._touch(call)

    def cancel(self, number: int) -> Call | None:
        """
        Takes back a call that's still waiting; None for one that was sent, or isn't there.
        """
        with self._lock:
            call = next((call for call in self._calls if call.number == number and call.state == WAITING), None)
            if call is None:
                return None
            call.state, call.ended_at = CANCELLED, _utcnow()
            self._touch(call)
            return call

    def clear(self) -> None:
        """
        Forgets every call that's over.
        """
        with self._lock:
            self._calls = [call for call in self._calls if call.state in UNANSWERED]
            self.version += 1

    def look(self, board: str = "", after: int = 0) -> dict[str, Any]:
        """
        What changed since version `after` of the board `board`, or everything for another board: the calls that
        changed whole, and the numbers of all there are, so the page drops the ones forgotten. `now` is this
        machine's clock, which the calls' times are in.
        """
        with self._lock:
            since = after if board == self.id else 0
            return {"board": self.id, "version": self.version, "now": json_value(_utcnow()),
                    "at_once": CALLS_AT_ONCE, "is_watched": self.is_watched, "numbers": [call.number for call in self._calls],
                    "calls": [call.as_json() for call in self._calls if call.changed > since]}

    def under_way(self) -> list[Call]:
        """
        The calls sent and not answered, whose lines are worth following: a dry run has none.
        """
        with self._lock:
            return self._followed()

    def start_watch(self) -> bool:
        """
        Whether the caller is to follow the log: true once, until `watch_is_over` ends it.
        """
        with self._lock:
            is_mine = not self.is_watched
            self.is_watched = True
            return is_mine

    def watch_is_over(self) -> bool:
        """
        Ends the watch when no call is under way and none waits for its lines' times; said under the lock, so a call sent just now finds it still on or
        starts another.
        """
        with self._lock:
            if not self._followed() and not self._unsettled():
                self.is_watched = False
                self.version += 1
            return not self.is_watched

    def stop_watch(self, note: str) -> None:
        """
        Ends a watch that couldn't read the log, and says so on the calls it was for.
        """
        with self._lock:
            self.is_watched = False
            for call in self._followed():
                call.notes.append({"text": note, "level": "info"})
                self._touch(call)

    def give_runs(self, runs: list[dict[str, Any]]) -> None:
        """
        Gives each call under way the run match_runs finds for it, as it stands now, and each one that answered its
        own as the log holds it, once that's all there.
        """
        with self._lock:
            whole = {run["request_id"]: run for run in runs if run["duration_ms"] is not None}
            for call in self._unsettled():
                page = call.page
                if page is not None and page.request_id in whole:
                    page.run, page.logs_from = whole[page.request_id], LOG_GROUP
                    self._touch(call)
            going = self._followed()
            answered = {call.page.request_id for call in self._calls if call.page is not None}
            awaited = [Awaited(call.number, call.sent_at, call.run["key"] if call.run else "")
                       for call in going if call.sent_at is not None]
            matched = match_runs(awaited, runs, answered)
            for call in going:
                run = matched.get(call.number)
                if run != call.run:
                    call.run = run
                    self._touch(call)

    def _followed(self) -> list[Call]:
        return [call for call in self._calls if call.state == RUNNING and not call.asked.dry_run]

    def _unsettled(self) -> list[Call]:
        """
        The calls that answered just now whose lines are still the answer's own, without times.
        """
        since = _utcnow() - SETTLES_WITHIN
        return [call for call in self._calls if call.page is not None and call.page.logs_from == TAIL
                and not call.asked.dry_run and call.ended_at is not None and call.ended_at >= since]

    def _touch(self, call: Call) -> None:
        self.version += 1
        call.changed = self.version

    def _forget_old(self) -> None:
        over = [call for call in self._calls if call.state not in UNANSWERED]
        for call in over[:max(0, len(over) - ANSWERED_KEPT)]:
            self._calls.remove(call)


def follow_log(
    core: LambdaAnalyzer, calls: FunctionCalls, name: str, *, since: datetime, wait: Callable[[float], Any],
) -> None:
    """
    Reads the function's log from `since` on, every LINES_EVERY seconds while any of its calls is under way or its
    lines have no times yet, giving each its run. A read that fails ends it with a note on the calls; they go on.
    """
    try:
        read = FEEDS[(SERVICE, "lines")].make(core, {"name": name, "since": json_value(since)})
        runs: dict[str, dict[str, Any]] = {}
        wait(LINES_EVERY)
        while not calls.watch_is_over():
            runs |= {run["key"]: run for run in runs_since(read(), since)["runs"]}
            runs = dict(list(runs.items())[-RUNS_REMEMBERED:])
            calls.give_runs(list(runs.values()))
            wait(LINES_EVERY)
    except (ClientError, BotoCoreError) as exc:
        code = _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__
        calls.stop_watch(f"Couldn't follow its log while it ran ({code}): its lines come with the answer.")
    except Exception:  # noqa: BLE001 - the thread's guard: the calls go on, and the log gets the traceback
        log.error("following %s's log failed:\n%s", name, traceback.format_exc())
        calls.stop_watch("Couldn't follow its log while it ran: its lines come with the answer.")


class LambdaCalls:
    """
    The page's calls to Lambda functions: a FunctionCalls per function and region, sent by CALLS_AT_ONCE threads.
    """

    def __init__(self, runner: Any):
        self.runner = runner
        self._pool = ThreadPoolExecutor(max_workers=CALLS_AT_ONCE, thread_name_prefix="aws-analyzer-invoke")
        self._boards: dict[tuple[str, str], FunctionCalls] = {}
        self._lock = threading.Lock()

    def of(self, name: str, region: str | None = None) -> FunctionCalls:
        with self._lock:
            return self._boards.setdefault((region or "", name), FunctionCalls())

    def start(self, asked: InvokeAsked, label: str = "") -> Call:
        """
        Queues the call and returns it at once. CantInvoke first, before anything is sent, for an event that can't be
        sent; InvokeBusy when too many wait already.
        """
        try:
            payload = event_payload(asked.event)
        except ValueError as exc:
            raise CantInvoke(str(exc)) from exc
        errand = None if asked.dry_run else Errand(
            INVOKE, SERVICE, f"Call to {asked.name}", function_page(asked.name, asked.region or "", "invoke"),
            thing=f"function|{asked.name}")
        job = Job(SERVICE, "invoke", f"invoke({asked.name!r}, event)", {"name": asked.name}, errand=errand)
        calls = self.of(asked.name, asked.region)
        call = calls.add(label, asked, payload, job)
        job.on_stop = lambda: self.cancel(call.number, asked.name, asked.region)
        self.runner.jobs.keep(job)
        self._pool.submit(self._send, calls, call)
        return call

    def cancel(self, number: int, name: str, region: str | None = None) -> bool:
        """
        Takes back a call that's still waiting for its turn, and says whether it could.
        """
        call = self.of(name, region).cancel(number)
        if call is not None:
            call.job.finish(JOB_STOPPED)
        return call is not None

    def _send(self, calls: FunctionCalls, call: Call) -> None:
        """
        The call's work, on one of the board's threads: the call sent with its log followed meanwhile, then the call
        as the tab draws it, or a note when AWS refused it.
        """
        if not calls.begin(call):
            return
        job = call.job
        try:
            page = self._invoked(calls, call)
        except ClientError as exc:
            self._failed(calls, call, _aws_refusal(exc))
        except BotoCoreError as exc:
            self._failed(calls, call, f"AWS couldn't be reached ({type(exc).__name__}).")
        except Exception as exc:  # noqa: BLE001 - the server's guard: the page gets a note, the log the traceback
            log.error("lambda invoke failed:\n%s", traceback.format_exc())
            self._failed(calls, call, f"The call stopped with {type(exc).__name__}: {exc}. The details are in the "
                                      "terminal running aws-analyzer serve.")
        else:
            job.outcome = invoke_outcome(page)
            calls.end(call, ANSWERED, page=page)
            job.finish(JOB_DONE)

    def _failed(self, calls: FunctionCalls, call: Call, note: str) -> None:
        calls.end(call, FAILED, note=note)
        call.job.add("note", {"text": note, "level": "warn"})
        call.job.finish(JOB_FAILED)

    def _invoked(self, calls: FunctionCalls, call: Call) -> InvokePage:
        core: LambdaAnalyzer = self.runner.core(SERVICE)
        asked = call.asked
        ref = f"{asked.name}:{asked.qualifier}" if asked.qualifier and asked.qualifier != LATEST else asked.name
        _, qualifier, _ = core.locate(ref, asked.region)
        fn = core.function(ref, region=asked.region)
        if not asked.dry_run and calls.start_watch():
            since = min(each.sent_at for each in calls.under_way() if each.sent_at is not None)
            threading.Thread(target=follow_log, args=(core, calls, fn.arn or fn.name), name="aa-invoke-lines",
                             kwargs={"since": since, "wait": time.sleep}, daemon=True).start()
        return invoke_page(core._invoke_function(fn, call.payload, qualifier=qualifier, dry_run=asked.dry_run))
