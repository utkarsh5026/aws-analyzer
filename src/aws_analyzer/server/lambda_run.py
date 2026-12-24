"""
One Lambda run's page (`#/lambda_functions/@run/<request id>?function=orders-etl`), in three reads so its log shows at
once: the run and what happened in a sentence (GET /api/lambda_functions/functions/<name>/runs/<request id>), then its
code beside it with what called it, where it stopped and what happens to its event next (.../story), and the run
against the others of that day (.../compare). LambdaAnalyzer's run_reads.py reads them and the pure run_story.py,
run_code.py and run_compare.py work them out. A run that has ended doesn't change, so the last RUNS_KEPT are kept
between a page's reads.
"""

from __future__ import annotations

from collections import OrderedDict
from dataclasses import asdict, dataclass
from datetime import datetime
from threading import Lock
from typing import TYPE_CHECKING, Any

from .._kit.blockjson import _prose_parts
from .._kit.fmt import _utcnow
from .page_parts import page_json as page_json
from .runs import run_json

if TYPE_CHECKING:
    from ..lambda_functions import LambdaAnalyzer
    from ..lambda_functions.analysis.logs import LogRun
    from ..lambda_functions.models import Function
    from ..lambda_functions.run_reads import RunCode, RunsAround
    from .runner import ReportRunner

RUNS_KEPT = 64

SERVICE = "lambda_functions"


class RunNotFound(LookupError):
    """
    A run whose lines aren't in its function's logs. The message says where they were looked for.
    """


@dataclass(frozen=True)
class RunAsked:
    """
    The run a page is about: its function, request ID, when it ran if the address says (so only the logs around then are
    searched) and the region ('' for the analyzer's).
    """

    function: str
    request_id: str
    at: str = ""
    region: str = ""


@dataclass
class RunPage:
    """
    A run as its page opens: the function, the run with its lines, what happened in a sentence, where its time went, and
    when it was read.
    """

    function: str
    region: str
    log_group: str
    timeout_s: int
    memory_mb: int
    run: dict[str, Any]
    verdict: Any
    time_parts: list[dict[str, Any]]
    read_at: datetime


@dataclass
class RunSidePage:
    """
    What a run's page reads second: its verdict with the code read, what the error means and the steps as parts, what
    called it, the places its code goes, what happens to its event next, what it left behind, and its code.
    """

    verdict: Any
    means: list[dict[str, Any]]
    steps: list[list[dict[str, Any]]]
    caller: dict[str, Any]
    stops: list[Any]
    next_step: str
    left_behind: str
    code: RunCode


def _moment(text: str) -> datetime | None:
    if not text:
        return None
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        raise ValueError(f"at= takes a time like 2026-11-09T14:02:00Z; got {text!r}.") from None
    if moment.tzinfo is None:
        raise ValueError(f"at= needs its time zone, like 2026-11-09T14:02:00Z; got {text!r}.")
    return moment


def _caller_json(caller: Any) -> dict[str, Any]:
    trigger = caller.trigger
    return {"kind": trigger.kind if trigger else "", "source": trigger.source if trigger else "",
            "basis": caller.basis}


class LambdaRuns:
    """
    The runs a server's pages are open on: page(), side() and around() of a RunAsked.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._kept: OrderedDict[RunAsked, tuple[Function, LogRun]] = OrderedDict()
        self._lock = Lock()

    def _core(self) -> LambdaAnalyzer:
        return self.runner.core(SERVICE)

    def _read(self, asked: RunAsked) -> tuple[Function, LogRun]:
        """
        The function and the run, kept once it has ended; RunNotFound when its lines aren't in the log.
        """
        with self._lock:
            held = self._kept.get(asked)
        if held is not None:
            return held
        fn, run = self._core().one_run(asked.function, asked.request_id, at=_moment(asked.at),
                                       region=asked.region or None)
        if run is None:
            raise RunNotFound(f"There's no run {asked.request_id} in {fn.name}'s logs of the last 7 days: check the "
                              "function, or its log group may delete lines sooner.")
        if run.report is not None:
            with self._lock:
                self._kept[asked] = (fn, run)
                while len(self._kept) > RUNS_KEPT:
                    self._kept.popitem(last=False)
        return fn, run

    def page(self, asked: RunAsked) -> RunPage:
        """
        The run, its verdict from the log alone, and where its time went.
        """
        from ..lambda_functions.analysis.run_story import run_verdict, time_parts

        fn, run = self._read(asked)
        parts = time_parts(run)
        shown = [{**asdict(part), "seconds": part.seconds} for part in parts]
        return RunPage(fn.name, fn.region, fn.log_group, fn.timeout, fn.memory, run_json(run),
                       run_verdict(run, fn, parts), shown, _utcnow())

    def side(self, asked: RunAsked) -> RunSidePage:
        """
        The run's story and code.
        """
        fn, run = self._read(asked)
        side = self._core().run_side(fn, run)
        story = side.story
        advice = story.advice
        return RunSidePage(story.verdict, _prose_parts(advice.means) if advice else [],
                           [_prose_parts(step) for step in advice.steps] if advice else [], _caller_json(story.caller),
                           story.stops, story.next_step, story.left_behind, side.code)

    def around(self, asked: RunAsked) -> RunsAround:
        """
        The run against the others of that day.
        """
        fn, run = self._read(asked)
        return self._core().runs_around(fn, run)
