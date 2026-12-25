"""
One run's answer, pure: how it ended and why in a sentence, how it compares with the runs that worked, what changed since
the last of them, what to do next, and the lines of its log that say what went wrong.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..._kit.fmt import _fmt_dt
from ..models import EXPIRED, STARTING, STOPPED, SUCCEEDED, WAITING, GlueRun, LogLine, RunFacts
from .cost import run_cost
from .failures import Failure, error_text, explain_failure
from .findings import Finding, _lower
from .history import (
    SLOW_RATIO, last_good, peak_of, seconds_so_far, time_words, typical_seconds, what_changed, worker_use, workers_to_try,
)
from .overview import Verdict

HEAP_HIGH = 0.85
_TRACEBACK = "Traceback (most recent call last)"
_SCRIPT_LINE_RE = re.compile(r'File "[^"]*?([^/"]+\.py)", line (\d+)')
_ERROR_LINE_RE = re.compile(r"^(?:[\w.$]+(?:Error|Exception)\b|.*\b(?:ERROR|FATAL|Error Category)\b)")
_LIBRARY_RE = re.compile(r"site-packages|/usr/lib|dist-packages|pyspark|awsglue|<frozen|/opt/amazon")
_INDENT_RE = re.compile(r"^\s")
_OUT_OF_MEMORY = ("memory", "driver_memory")


@dataclass
class RunStory:
    """
    Everything worked out about one run. `typical` is how long the job's other runs that worked usually take, `changes`
    what's different from `before`, the last run that worked before it.
    """

    verdict: Verdict
    findings: list[Finding]
    failure: Failure | None
    said: str
    seconds: float
    typical: float | None
    cost: float | None
    before: GlueRun | None
    changes: list[str] = field(default_factory=list)
    attempts: list[GlueRun] = field(default_factory=list)


def attempts_of(run: GlueRun, runs: list[GlueRun]) -> list[GlueRun]:
    """
    The run with the tries before and after it, in order: Glue starts a run again under its own ID, naming the one before.
    """
    by_id = {each.id: each for each in [*runs, run]}
    after = {each.previous: each for each in runs if each.previous}
    chain = [run]
    while chain[0].previous in by_id and by_id[chain[0].previous] not in chain:
        chain.insert(0, by_id[chain[0].previous])
    while chain[-1].id in after and after[chain[-1].id] not in chain:
        chain.append(after[chain[-1].id])
    return chain


def _going_verdict(run: GlueRun, seconds: float, typical: float | None) -> Verdict:
    if run.state == WAITING:
        return Verdict("It's waiting for capacity", run.detail or "Glue starts it when there are DPUs to give it.", "warn")
    if run.state == STARTING:
        return Verdict("It's starting", "Glue is getting its workers ready, which isn't billed.", "")
    usual = f" One usually takes {time_words(typical)}." if typical else ""
    is_slow = typical is not None and seconds > SLOW_RATIO * typical
    head = f"It's been running for {time_words(seconds)}"
    return Verdict(f"{head}, longer than usual" if is_slow else head, usual.strip(), "warn" if is_slow else "")


def _ended_verdict(run: GlueRun, typical: float | None) -> Verdict:
    if run.state == STOPPED:
        return Verdict(f"Somebody stopped it after {time_words(run.seconds)}", "It didn't fail, and it didn't finish.", "")
    if run.state != SUCCEEDED:
        return Verdict(f"It ended as {run.state.lower()}", run.detail, "")
    took = f"It worked, in {time_words(run.seconds)}"
    if typical and run.seconds > SLOW_RATIO * typical:
        return Verdict(f"{took}, {run.seconds / typical:.1f} times as long as usual",
                       f"The others usually take {time_words(typical)}.", "warn")
    return Verdict(took, f"The others usually take {time_words(typical)}." if typical else "", "ok")


def run_verdict(run: GlueRun, seconds: float, typical: float | None) -> Verdict:
    """
    How the run went, in one sentence.
    """
    if run.is_failed:
        failure = explain_failure(run)
        after = "" if run.state == EXPIRED or not run.seconds else f" It ran for {time_words(run.seconds)} first."
        return Verdict(f"It failed: {_lower(failure.title)}", f"{failure.means}.{after}", "bad")
    return _going_verdict(run, seconds, typical) if run.is_going else _ended_verdict(run, typical)


def _failure_finding(run: GlueRun, failure: Failure | None) -> list[Finding]:
    if failure is None:
        return []
    names = [*run.settings, *run.argument_names]
    again = f"Then run it again: aws glue start-job-run --job-name {run.job}"
    if names:
        again = f"Then run it again with the arguments this run was given ({', '.join(names)})."
    at = f" It names line {failure.line} of the script." if failure.line else ""
    return [("warn", f"{failure.title}: {_lower(failure.means)}.{at} {failure.fix}. {again}")]


def _measured_findings(run: GlueRun, facts: RunFacts, seconds: float) -> list[Finding]:
    found, driver, executor = [], peak_of(facts.points, "driver_heap"), peak_of(facts.points, "executor_heap")
    ran_out = run.is_failed and explain_failure(run).kind in _OUT_OF_MEMORY
    if driver is not None and driver >= HEAP_HIGH and not ran_out:
        found.append(("warn", f"The driver's memory reached {driver:.0%}: past that a run dies. Don't collect() large "
                              f"results into it, or use a bigger worker type."))
    if executor is not None and executor >= HEAP_HIGH and not ran_out:
        found.append(("warn", f"Its workers' memory reached {executor:.0%}: a little more data and it runs out. Use a "
                              f"bigger worker type, or split the data more."))
    use = worker_use(facts.points)
    if use is not None and use.is_wasteful and run.is_good and not facts.facts.job.scales:
        found.append(("info", f"It kept {use.needed} of its {use.had} workers busy at most: {workers_to_try(use)} would do "
                              f"the same work for less."))
    if use is not None and use.needed > use.had * 2 and seconds >= 600:
        found.append(("info", f"It could have used more workers: at its busiest there was work for {use.needed}, and it had "
                              f"{use.had}. More would finish sooner, for about the same DPU-hours."))
    return found


def run_story(facts: RunFacts, prices: dict[str, float]) -> RunStory:
    """
    Everything the page says about one run (see RunStory).
    """
    run, others = facts.run, [each for each in facts.facts.runs if each.id != facts.run.id]
    typical = None if facts.facts.job.is_streaming else typical_seconds(others)
    seconds = seconds_so_far(run)
    failure = explain_failure(run) if run.is_failed else None
    before = last_good(facts.facts, run)
    changes = what_changed(facts.facts, before, run)
    found = _failure_finding(run, failure)
    if changes and run.is_failed and before is not None:
        found.append(("warn", f"Something changed since it last worked ({_fmt_dt(before.started, zone=True)}): "
                              f"{' and '.join(changes)}. Look at that first."))
    found += _measured_findings(run, facts, seconds)
    return RunStory(
        verdict=run_verdict(run, seconds, typical), findings=found, failure=failure, said=error_text(run.error),
        seconds=seconds, typical=typical, cost=run_cost(run, facts.facts.job.kind, prices), before=before,
        changes=changes, attempts=attempts_of(run, others),
    )


@dataclass
class TellingLines:
    """
    The lines of a log that say what went wrong: from `start` to `end` (their places, both included), and the line of the
    script they name (None when they don't).
    """

    start: int
    end: int
    script_line: int | None = None


def _script_line(lines: list[str]) -> int | None:
    """
    The last line of the job's own script a traceback goes through.
    """
    found = [match for text in lines if not _LIBRARY_RE.search(text) and (match := _SCRIPT_LINE_RE.search(text))]
    return int(found[-1].group(2)) if found else None


def telling_lines(lines: list[LogLine]) -> TellingLines | None:
    """
    Where a log says what went wrong: its last Python traceback to the error that ends it, else its last line that reads
    like an error. None when nothing does.
    """
    texts = [line.text for line in lines]
    starts = [place for place, text in enumerate(texts) if _TRACEBACK in text]
    if starts:
        start = end = starts[-1]
        while end + 1 < len(texts) and _INDENT_RE.match(texts[end + 1]):
            end += 1
        end = min(end + 1, len(texts) - 1)
        block = "\n".join(texts[start:end + 1]).splitlines()
        return TellingLines(start, end, _script_line(block))
    errors = [place for place, text in enumerate(texts) if _ERROR_LINE_RE.search(text)]
    return TellingLines(errors[-1], errors[-1]) if errors else None
