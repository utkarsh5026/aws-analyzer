"""
How the Step Functions executions started from the page end: each one is asked about (one DescribeExecution, which
costs nothing) on a thread of its own until it has, often at first and then less and less, so one that runs for days
is asked about once a minute. Its page needn't be open. An Express execution can't be asked about, so it's no errand.
"""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from typing import Any
from urllib.parse import quote

from botocore.exceptions import BotoCoreError, ClientError

from ..._kit.errors import _aws_refusal, _error_code
from ..._kit.fmt import _duration, _utcnow
from .center import NotificationCenter, UnderWay
from .errands import EXECUTION, Errand, Outcome, ended_notification, errand_id

log = logging.getLogger("aws_analyzer.server")

SERVICE = "stepfunctions"
ASK_FIRST = 2.0
ASK_MOST = 60.0
ASKS_PER_AGE = 20
WONT_CHANGE = frozenset({"AccessDeniedException", "ExecutionDoesNotExist", "InvalidArn"})
RUNNING_STATUSES = frozenset({"RUNNING", "PENDING_REDRIVE"})
ENDED_WORDS = {"SUCCEEDED": "worked", "FAILED": "failed", "TIMED_OUT": "ran out of time", "ABORTED": "was stopped"}


def execution_page(machine: str, name: str) -> str:
    """
    The address of a Standard execution's own page.
    """
    return f"#/{SERVICE}/@execution/{quote(name, safe='')}?machine={quote(machine, safe='')}"


def execution_outcome(execution: Any) -> Outcome:
    """
    How an execution ended: that it worked and how long it took, or the error it failed with.
    """
    took = "" if execution.seconds is None else f" after {_duration(execution.seconds)}"
    title = f"{execution.machine}: {execution.name} {ENDED_WORDS.get(execution.status, execution.status.lower())}{took}"
    if not execution.failed:
        return Outcome(False, title, action="See its steps")
    more = ": ".join(part for part in (execution.error, execution.cause) if part)
    return Outcome(True, title, more, action="See where it failed")


def next_ask(age: float) -> float:
    """
    The seconds to the next question about an execution that has run for `age` seconds.
    """
    return min(ASK_MOST, max(ASK_FIRST, age / ASKS_PER_AGE))


class ExecutionWatch:
    """
    Follows started executions to their end and tells the centre. `core` gives the StepFunctionsAnalyzer to ask through.
    """

    def __init__(self, core: Callable[[], Any], center: Callable[[], NotificationCenter]) -> None:
        self._core = core
        self._center = center
        self._stopped = threading.Event()

    def follow(self, machine: str, arn: str, name: str) -> None:
        """
        Puts a Standard execution under way in the centre and asks about it until it ends; an Express one is left out.
        """
        if ":express:" in arn:
            return
        errand = Errand(EXECUTION, SERVICE, f"{machine}: {name}", execution_page(machine, name),
                        thing=f"state machine|{machine}")
        news_id = errand_id(EXECUTION, arn)
        self._center().begin(UnderWay(id=news_id, source=EXECUTION, service=SERVICE, title=errand.title,
                                      href=errand.href, at=_utcnow()))
        threading.Thread(target=self._until_it_ends, args=(news_id, arn, errand),
                         name="aws-analyzer-execution", daemon=True).start()

    def _until_it_ends(self, news_id: str, arn: str, errand: Errand) -> None:
        since = time.monotonic()
        while not self._stopped.wait(next_ask(time.monotonic() - since)):
            outcome = self._ask(arn, errand)
            if outcome is not None:
                self._center().end(news_id, ended_notification(news_id, errand, outcome))
                return

    def _ask(self, arn: str, errand: Errand) -> Outcome | None:
        """
        How it ended, None while it runs or when AWS couldn't say this once. A refusal that won't change says so.
        """
        try:
            execution = self._core().execution_status(arn)
        except ClientError as exc:
            if _error_code(exc) not in WONT_CHANGE:
                return None
            return Outcome(True, f"{errand.title} was started, but its end can't be told", _aws_refusal(exc))
        except BotoCoreError as exc:
            log.info("Couldn't ask about %s: %s", arn, exc)
            return None
        return None if execution.status in RUNNING_STATUSES else execution_outcome(execution)

    def stop(self) -> None:
        """
        Asks about nothing any more.
        """
        self._stopped.set()
