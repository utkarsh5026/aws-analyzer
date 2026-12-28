"""
A Lambda function's Invoke tab: run it with events and watch each run. The one thing the page does that changes a
function's world, so it's what the page's user asks for, once per click, and nothing else calls it.

- GET /api/lambda_functions/functions/<name>/invoke/setup: what the tab starts from (`invoke_setup`): the versions
  and aliases it can run, and the events it can start from (`starting_events`: the ones its newest failed and good
  runs logged, one shaped like each thing that calls it, the usual samples).
- The calls themselves, several side by side, are invoke_calls.py's; here is one of them as the tab draws it
  (`invoke_page`) and as its notification says it (`invoke_outcome`).

A run's lines reach CloudWatch Logs a few seconds after they're written, so a short run is over before any arrive and
only the answer's own lines show; a long one shows them as it goes.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import quote, urlencode

from .._kit.datasets import json_value
from .._kit.fmt import _utcnow
from ..lambda_functions.analysis.causes import Verdict
from ..lambda_functions.analysis.invoke import (
    MAX_EVENT_BYTES, Invoked, invoke_findings, xray_trace,
)
from ..lambda_functions.analysis.invoke_story import (
    StartingEvent, invoke_command, invoke_passing, invoke_verdict, starting_events,
)
from ..lambda_functions.analyzer import LambdaAnalyzer
from .notifications.errands import Outcome
from .page_parts import PageFinding, page_findings
from .runs import run_json

SERVICE = "lambda_functions"
RECENT_RUNS = timedelta(hours=6)
RECENT_LINES = 2_000
ANSWER_MOST = 200_000
SENT_SLACK = timedelta(seconds=2)
LATEST = "$LATEST"


class CantInvoke(ValueError):
    """
    A call that can't be made: an event that can't be sent, or one too many. The message says which, in
    words for the page.
    """


class InvokeBusy(CantInvoke):
    """
    Too many calls to the function wait for their turn already.
    """


@dataclass
class Qualifier:
    """
    What a call can run: $LATEST, an alias (the version it points at) or a published version.
    """

    name: str
    kind: str
    version: str = ""


@dataclass
class InvokeSetup:
    """
    What the Invoke tab starts from: the function's settings that a call meets (timeout, memory, architecture,
    runtime), what it can run (`qualifiers`), the events it can start from, and the sections that couldn't be read.
    """

    function: str
    region: str
    timeout_s: int
    memory_mb: int
    architecture: str
    runtime: str
    qualifiers: list[Qualifier]
    events: list[StartingEvent]
    max_event_bytes: int = MAX_EVENT_BYTES
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class InvokePage:
    """
    One call as the tab draws it: what ran (version, request ID) and how it went (`verdict`, its numbers: the round
    trip from here, run, billed and start-up times in ms, memory, cost in USD), what it returned (`answer`, as JSON
    when it is, cut at ANSWER_MOST bytes as text), its run's lines (`run`, as the Logs tab's run_json), where they were
    read from, its findings worst first and the checks it passed, its X-Ray trace, the AWS CLI command that makes the
    same call, and what couldn't be read.
    """

    function: str
    region: str
    qualifier: str
    version: str
    request_id: str
    dry_run: bool
    ok: bool
    function_error: str
    status_code: int
    verdict: Verdict
    started: datetime | None
    round_trip_s: float | None
    duration_ms: float | None
    billed_ms: float | None
    init_ms: float | None
    memory_mb: int
    max_memory_mb: int | None
    timeout_s: int
    cost: float | None
    answer: Any
    answer_bytes: int
    answer_is_json: bool
    event_bytes: int
    run: dict[str, Any] | None
    logs_from: str
    whole_log: bool
    findings: list[PageFinding]
    passing: list[str]
    trace: dict[str, str] | None
    command: str
    errors: dict[str, str] = field(default_factory=dict)


def _qualifiers(detail: Any) -> list[Qualifier]:
    """
    $LATEST, then its aliases, then its published versions, newest first.
    """
    found = [Qualifier(LATEST, "latest")]
    found += [Qualifier(alias.name, "alias", alias.version) for alias in detail.aliases]
    found += [Qualifier(version.version, "version", version.version) for version in reversed(detail.versions)]
    return found


def invoke_setup(core: LambdaAnalyzer, name: str, region: str | None = None) -> InvokeSetup:
    """
    What the tab starts from, from describe() without CloudWatch's numbers and the last RECENT_RUNS of its log.
    """
    detail = core.describe(name, region=region, metrics=False)
    fn = detail.function
    now = _utcnow()
    page = core._log_runs(fn, now - RECENT_RUNS, now, limit=RECENT_LINES)
    errors = {**detail.errors, **page.errors}
    return InvokeSetup(
        function=fn.name, region=fn.region, timeout_s=fn.timeout, memory_mb=fn.memory,
        architecture=fn.architecture, runtime=fn.runtime or fn.package_type, qualifiers=_qualifiers(detail),
        events=starting_events(detail.triggers, page.runs), errors=errors,
    )


def _answer_shown(invoked: Invoked) -> tuple[Any, bool]:
    """
    What the call returned, as the page shows it: JSON as a value, else text, cut at ANSWER_MOST bytes.
    """
    if len(invoked.payload) > ANSWER_MOST:
        text = invoked.payload[:ANSWER_MOST].decode("utf-8", errors="replace")
        return f"{text}…", False
    answer = invoked.answer
    return json_value(answer), not isinstance(answer, str)


def invoke_page(invoked: Invoked) -> InvokePage:
    """
    The call, as the tab draws it, from what invoke() brought back and the pure analysis of it.
    """
    fn, report = invoked.function, invoked.report
    run = invoked.run
    answer, is_json = _answer_shown(invoked)
    trace = xray_trace(invoked)
    return InvokePage(
        function=fn.name, region=fn.region, qualifier=invoked.qualifier or LATEST,
        version=invoked.executed_version or invoked.qualifier or LATEST, request_id=invoked.request_id,
        dry_run=invoked.dry_run, ok=invoked.ok, function_error=invoked.function_error or "",
        status_code=invoked.status_code, verdict=invoke_verdict(invoked), started=invoked.started,
        round_trip_s=invoked.seconds,
        duration_ms=report.duration if report else None, billed_ms=report.billed if report else None,
        init_ms=report.init if report else None, memory_mb=fn.memory,
        max_memory_mb=report.max_memory if report else None, timeout_s=fn.timeout, cost=invoked.cost,
        answer=answer, answer_bytes=len(invoked.payload), answer_is_json=is_json, event_bytes=len(invoked.event),
        run=run_json(run) if run is not None and run.request_id else None, logs_from=invoked.logs_from,
        whole_log=invoked.whole_log, findings=page_findings(invoke_findings(invoked)),
        passing=invoke_passing(invoked), trace=asdict(trace) if trace is not None else None,
        command=invoke_command(fn, invoked.event, qualifier=invoked.qualifier), errors=dict(invoked.errors),
    )


@dataclass(frozen=True)
class InvokeAsked:
    """
    What the tab asks for: the function, its region (None: the analyzer's), the event as typed ('' sends {}), what to
    run ('' or $LATEST, an alias or a version) and whether only to check the permission.
    """

    name: str
    event: str = ""
    qualifier: str = ""
    region: str | None = None
    dry_run: bool = False


def moment_of(text: str) -> datetime | None:
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None


def runs_since(sample: dict[str, Any], sent: datetime) -> dict[str, Any]:
    """
    What a read of the lines feed holds of the runs that began after the call was sent (SENT_SLACK early, for clocks
    a little apart): those runs, whole, and the ones of them going now.
    """
    after = sent - SENT_SLACK

    def is_after(started: str) -> bool:
        moment = moment_of(started)
        return moment is not None and moment >= after

    runs = [run for run in sample.get("runs", []) if is_after(run.get("start", ""))]
    running = [run for run in sample.get("running", []) if is_after(run.get("started", ""))]
    return {"read_at": sample.get("read_at"), "runs": runs, "running": running}


def function_page(name: str, region: str, tab: str) -> str:
    asked = {"tab": tab, **({"region": region} if region else {})}
    return f"#/{SERVICE}/@function/{quote(name, safe='')}?{urlencode(asked)}"


def _run_page(page: InvokePage) -> str:
    asked = {"function": page.function, "at": json_value(page.started), "region": page.region}
    return f"#/{SERVICE}/@run/{quote(page.request_id, safe='')}?{urlencode(asked)}"


def invoke_outcome(page: InvokePage) -> Outcome:
    """
    How a call went, as its notification says it: the tab's own verdict, and the run's page once it has lines.
    """
    has_run = page.run is not None and page.started is not None
    return Outcome(not page.ok, f"{page.function}: {page.verdict.headline}", page.verdict.detail,
                   href=_run_page(page) if has_run else "", action="See its run" if has_run else "Open it")
