"""
A job's answer in one place, pure: does it work, and if not why (the verdict, worst first), the few numbers that matter,
what to fix, the checks it passed and what it costs, worked out once from a JobFacts by `job_overview`.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from ..._kit.fmt import _fmt_dt, _plural
from ..helpers import looks_secret
from ..models import JobFacts
from .cost import CostPart, cost_parts, monthly_cost, runs_cost
from .failures import FailureCause, explain_failure, failure_causes
from .findings import Finding, _lower, job_findings
from .history import failing_streak, last_good, settled_runs, slowdown, time_words, typical_seconds
from .listing import JobStatus, _window_words, job_status
from .versions import version_standing, version_words


@dataclass
class Verdict:
    """
    The answer in one sentence, the facts behind it, and its tone ('bad', 'warn', 'ok' or '').
    """

    headline: str
    detail: str
    tone: str


@dataclass
class JobNumbers:
    """
    The strip of numbers for the window: runs, how many failed and are running, how long one usually takes and the
    longest took (None before one worked), what they cost, what the failed ones cost, and the pace a month.
    """

    runs: int
    failed: int
    going: int
    typical_seconds: float | None
    longest_seconds: float | None
    cost: float
    failed_cost: float
    monthly: float | None


@dataclass
class JobOverview:
    """
    Everything worked out about one job.
    """

    facts: JobFacts
    findings: list[Finding]
    status: JobStatus
    verdict: Verdict
    numbers: JobNumbers
    causes: list[FailureCause]
    cost: list[CostPart]
    passing: list[str] = field(default_factory=list)


def _failing_verdict(facts: JobFacts) -> Verdict | None:
    streak = failing_streak(facts)
    if not streak:
        return None
    failure = explain_failure(streak[0])
    good = last_good(facts, streak[-1])
    since = f"It last worked {_fmt_dt(good.started, zone=True)}." if good else \
        f"None of its runs worked in {_window_words(facts)}."
    count = "Its last run failed" if len(streak) == 1 else f"Its last {len(streak)} runs failed"
    return Verdict(f"{count}: {_lower(failure.title)}", f"{failure.means}. {since}", "bad")


def _idle_verdict(facts: JobFacts) -> Verdict | None:
    window = _window_words(facts)
    if facts.job.is_streaming and not any(run.is_going for run in facts.runs):
        return Verdict("It isn't running", "A streaming job is meant to run all the time, so nothing is being processed.",
                       "warn")
    if facts.runs:
        return None
    if any(trigger.is_off for trigger in facts.triggers) and not any(trigger.is_on for trigger in facts.triggers):
        return Verdict(f"It hasn't run in {window}, and its trigger is switched off",
                       "Nothing in Glue will start it until the trigger is activated.", "warn")
    starts = "Its trigger may just not have been due. Pick a longer time to see its last runs." if facts.triggers else \
        "No Glue trigger starts it, so it runs only when a person or another service starts it."
    return Verdict(f"It hasn't run in {window}", starts, "")


def _sometimes_verdict(facts: JobFacts) -> Verdict | None:
    settled = settled_runs(facts)
    failed = [run for run in settled if run.is_failed]
    if not failed:
        return None
    why = failure_causes(failed)[0].failure
    return Verdict(f"It works now, but {len(failed)} of {_plural(len(settled), 'run')} failed: {_lower(why.title)}",
                   f"{why.means}. It last happened {_fmt_dt(failed[0].started, zone=True)}.", "warn")


def _slow_verdict(facts: JobFacts) -> Verdict | None:
    slow = slowdown(facts)
    if slow is None:
        return None
    verb = "Its run is taking" if slow.run.is_going else "Its last run took"
    return Verdict(f"{verb} {slow.ratio:.1f} times as long as usual",
                   f"{time_words(slow.seconds)}, against {time_words(slow.typical)} for the ones before it.", "warn")


def _healthy_verdict(facts: JobFacts, found: list[Finding]) -> Verdict:
    settled, going = settled_runs(facts), any(run.is_going for run in facts.runs)
    if facts.job.is_streaming and going:
        head = "It's running and nothing failed"
    elif not settled:
        head = "Its first run is under way" if going else "Somebody stopped its runs before they ended"
    else:
        head = "Its one run worked" if len(settled) == 1 else f"All {len(settled):,} runs worked"
    warnings = sum(level == "warn" for level, _ in found)
    if warnings:
        return Verdict(f"{head}, with {_plural(warnings, 'thing')} worth fixing",
                       "The fixes below are about what it costs and keeping it working.", "warn")
    typical = typical_seconds(facts.runs)
    return Verdict(head, f"One usually takes {time_words(typical)}." if typical else "", "ok" if settled or going else "")


def job_verdict(facts: JobFacts, found: list[Finding]) -> Verdict:
    """
    One sentence on whether the job works, worst first: it can't run, it's failing, it isn't running, it fails
    sometimes, it's slow, there are things worth fixing, else that it's healthy.
    """
    standing = version_standing(facts.job, facts.until.date()) if facts.until else None
    if standing and standing.is_gone:
        return Verdict(f"It can't run any more: {standing.name} is gone",
                       f"AWS stopped starting runs on it on {standing.ends:%d %b %Y}. Move it to a newer version.", "bad")
    if "runs" in facts.errors:
        return Verdict("Its runs couldn't be read", "So nothing here says whether it works.", "")
    return (_failing_verdict(facts) or _idle_verdict(facts) or _sometimes_verdict(facts) or _slow_verdict(facts)
            or _healthy_verdict(facts, found))


def job_numbers(facts: JobFacts, prices: dict[str, float]) -> JobNumbers:
    """
    The strip's numbers (see JobNumbers).
    """
    failed = [run for run in facts.runs if run.is_failed]
    good = [run.seconds for run in facts.runs if run.is_good]
    return JobNumbers(
        runs=len(facts.runs), failed=len(failed), going=sum(run.is_going for run in facts.runs),
        typical_seconds=typical_seconds(facts.runs), longest_seconds=max(good, default=None),
        cost=runs_cost(facts, facts.runs, prices), failed_cost=runs_cost(facts, failed, prices),
        monthly=monthly_cost(facts, prices),
    )


def passing_checks(facts: JobFacts, found: list[Finding]) -> list[str]:
    """
    The checks the job passed, leaving out any that couldn't be read.
    """
    job, passed = facts.job, []
    settled = settled_runs(facts)
    if settled and not any(run.is_failed for run in settled):
        passed.append(f"No run failed in {_window_words(facts)}")
    if facts.until and version_words(job) and version_standing(job, facts.until.date()) is None:
        passed.append(f"{version_words(job)} is supported")
    if any(trigger.is_on for trigger in facts.triggers):
        passed.append("Its trigger is switched on")
    if job.argument_names and not any(looks_secret(name) for name in job.argument_names):
        passed.append("No argument is named like a password")
    if job.is_spark and job.scales:
        passed.append("Glue adds and removes its workers as it needs them")
    if settled and typical_seconds(facts.runs) and not any("timeout is" in message for _, message in found):
        passed.append("Its timeout stops a stuck run before it costs much")
    return passed


def job_overview(facts: JobFacts, prices: dict[str, float]) -> JobOverview:
    """
    Everything the page draws about a job, worked out once (see JobOverview).
    """
    found = job_findings(facts, prices)
    return JobOverview(
        facts=facts, findings=found, status=job_status(facts, found), verdict=job_verdict(facts, found),
        numbers=job_numbers(facts, prices), causes=failure_causes(facts.runs), cost=cost_parts(facts, prices),
        passing=passing_checks(facts, found),
    )
