"""
What's worth doing about a job, pure: ("warn" | "info", message) pairs, each saying what's wrong, why it matters and what
to do. A command only ever tries a change on one run: Glue's UpdateJob replaces the whole job with what it's given, so a
lasting change is made on the job's details tab.
"""

from __future__ import annotations

from ..._kit.fmt import _fmt_dt, _plural, human_money
from ..helpers import looks_secret, version_number
from ..models import CONDITIONAL, JobFacts
from .cost import dpu_price, monthly_cost, runs_cost, worst_case_cost
from .failures import failure_causes
from .history import (
    failing_streak, last_good, slowdown, time_words, typical_seconds, what_changed, worker_use, workers_to_try,
)
from .versions import LATEST_PYTHON_SHELL, LATEST_VERSION, version_standing

Finding = tuple[str, str]

_LONG_TIMEOUT_RATIO = 6
_LONG_TIMEOUT_MINUTES = 60
_WORTH_CAPPING = 5.0
_WORTH_SAVING = 1.0
_FLEX_FROM = 3.0
_FLEX_WORKERS = ("G.1X", "G.2X")
_MANAGED_SCALING_FROM = 6.0
_SCALES_FROM = 3.0
_ENOUGH_RETRIES = 1
_KEEPS_FAILING = 3


def _lower(text: str) -> str:
    return text if text[1:2].isupper() else f"{text[:1].lower()}{text[1:]}"


def _failure_findings(facts: JobFacts, prices: dict[str, float]) -> list[Finding]:
    found, streak = [], {run.id for run in failing_streak(facts)}
    for cause in failure_causes(facts.runs):
        failure, cost = cause.failure, runs_cost(facts, cause.runs, prices)
        paid = f", costing {human_money(cost)}" if cost >= 0.01 else ""
        is_now = cause.runs[0].id in streak
        since = "none has worked since" if is_now else \
            f"the last was on {_fmt_dt(cause.runs[0].started, zone=True)}, and others have worked since"
        keeps_failing = len(cause.runs) >= _KEEPS_FAILING
        found.append(("warn" if is_now or keeps_failing else "info",
                      f"{failure.title}: {_plural(len(cause.runs), 'run')} failed this way{paid}, and {since}. "
                      f"{failure.means}. {failure.fix}."))
    return found


def _change_finding(facts: JobFacts) -> list[Finding]:
    streak = failing_streak(facts)
    if not streak:
        return []
    first = streak[-1]
    changes = what_changed(facts, last_good(facts, first), first)
    if not changes:
        return []
    return [("warn", f"Something changed just before it began to fail: between the last run that worked and "
                     f"{_fmt_dt(first.started, zone=True)}, {' and '.join(changes)}. Look at that first.")]


def _retry_finding(facts: JobFacts, prices: dict[str, float]) -> list[Finding]:
    retried = [run for run in facts.runs if run.attempt and run.is_failed]
    helped = [run for run in facts.runs if run.attempt and run.is_good]
    if len(retried) <= _ENOUGH_RETRIES or helped:
        return []
    cost = runs_cost(facts, retried, prices)
    return [("info", f"Trying again never helped: {len(retried)} retries failed "
                     f"like the run before and cost {human_money(cost)}. Set its retries to 0 until the cause is fixed.")]


def _version_findings(facts: JobFacts) -> list[Finding]:
    job = facts.job
    until = facts.until
    standing = version_standing(job, until.date()) if until else None
    newest = f"Glue {LATEST_VERSION}" if job.is_spark else f"Python {LATEST_PYTHON_SHELL}"
    if standing and standing.is_gone:
        return [("warn", f"{standing.name} is gone, so it can't run: AWS stopped starting runs on it on "
                         f"{standing.ends:%d %b %Y}. Move it to {newest} on its Job details tab and test it on a copy.")]
    if standing:
        return [("warn", f"{standing.name} is out of support: it gets no security fixes, and its runs stop starting on "
                         f"{standing.ends:%d %b %Y}. Move it to {newest} before then.")]
    return []


def _cheaper_version(facts: JobFacts, prices: dict[str, float]) -> list[Finding]:
    job, capacity = facts.job, facts.job.capacity
    monthly = monthly_cost(facts, prices)
    is_ending = bool(facts.until and version_standing(job, facts.until.date()))
    if is_ending or not job.is_spark or capacity.is_v6 or not capacity.version or not monthly:
        return []
    now = dpu_price(job.kind, capacity, prices)
    newer = prices["v6_flex_dpu_hour" if capacity.is_flex else
                   "v6_memory_dpu_hour" if capacity.worker_type.startswith("R.") else "v6_dpu_hour"]
    saved = monthly * (1 - newer / now)
    if saved < _WORTH_SAVING:
        return []
    return [("info", f"Glue 6 would save about {human_money(saved)} a month: a DPU-hour costs ${newer:g} there and "
                     f"${now:g} on Glue {capacity.version}. It's Spark 4, so test the script on a copy of the job first.")]


def _slow_finding(facts: JobFacts) -> list[Finding]:
    slow = slowdown(facts)
    if slow is None:
        return []
    took = f"is taking {slow.ratio:.1f} times as long as usual: {time_words(slow.seconds)} so far"
    if not slow.run.is_going:
        took = f"took {slow.ratio:.1f} times as long as usual: {time_words(slow.seconds)}"
    return [("warn", f"The newest run {took}, against {time_words(slow.typical)}. See whether it read more data than "
                     f"usual, or one part of it holds most of the rows.")]


def _timeout_finding(facts: JobFacts, prices: dict[str, float]) -> list[Finding]:
    job, typical, worst = facts.job, typical_seconds(facts.runs), worst_case_cost(facts.job, prices)
    if job.is_streaming or typical is None or worst is None or worst < _WORTH_CAPPING:
        return []
    longest = max(run.seconds for run in facts.runs if run.is_good)
    better = max(round(longest * 2 / 60 / 10) * 10, 10)
    minutes = job.timeout_in_use
    if minutes < _LONG_TIMEOUT_MINUTES or minutes < _LONG_TIMEOUT_RATIO * longest / 60:
        return []
    whose = "" if job.timeout else ", Glue's default"
    return [("info", f"A stuck run could cost {human_money(worst)}: its timeout is {time_words(minutes * 60)}{whose}, and "
                     f"its longest run took {time_words(longest)}. Set it to about {better} minutes on its Job details "
                     f"tab.")]


def _waste_finding(facts: JobFacts) -> list[Finding]:
    use, job = worker_use(facts.points), facts.job
    if use is None or not use.is_wasteful or job.scales:
        return []
    fewer = workers_to_try(use)
    try_it = (f"aws glue start-job-run --job-name {job.name} --worker-type {job.capacity.worker_type} "
              f"--number-of-workers {fewer}")
    scale = ("--scaling-profile balanced" if (version_number(job.capacity.version) or 0) >= _MANAGED_SCALING_FROM else
             "--enable-auto-scaling true")
    can_scale = (version_number(job.capacity.version) or 0) >= _SCALES_FROM
    or_scale = f" Or let Glue decide, with {scale} in its job parameters." if can_scale else ""
    return [("warn", f"It pays for workers it doesn't use: its last measured run had {use.had} at work and never had "
                     f"enough to do for more than {use.needed}. Try {fewer} workers on one run: {try_it}.{or_scale}")]


def _flex_finding(facts: JobFacts, prices: dict[str, float]) -> list[Finding]:
    job, capacity = facts.job, facts.job.capacity
    monthly = monthly_cost(facts, prices)
    can_flex = (job.is_spark and not job.is_streaming and capacity.worker_type in _FLEX_WORKERS
                and (version_number(capacity.version) or 0) >= _FLEX_FROM and not capacity.is_flex)
    if not can_flex or not monthly or failing_streak(facts):
        return []
    now = dpu_price(job.kind, capacity, prices)
    flex = prices["v6_flex_dpu_hour" if capacity.is_v6 else "flex_dpu_hour"]
    saved = monthly * (1 - flex / now)
    if saved < _WORTH_SAVING:
        return []
    return [("info", f"Flex would save about {human_money(saved)} a month at today's version: it runs on spare machines, so a run may start "
                     f"late and take longer. If nobody waits for it, try one: aws glue start-job-run --job-name "
                     f"{job.name} --execution-class FLEX")]


def _trigger_findings(facts: JobFacts) -> list[Finding]:
    if "triggers" in facts.errors:
        return []
    off = [trigger for trigger in facts.triggers if trigger.is_off]
    if off and not any(trigger.is_on for trigger in facts.triggers):
        names = ", ".join(trigger.name for trigger in off)
        return [("warn", f"What should start it is switched off: the trigger {names} doesn't start anything until it's "
                         f"activated. Run aws glue start-trigger --name {off[0].name}")]
    waiting = [trigger for trigger in facts.triggers if trigger.kind == CONDITIONAL and not trigger.waits_for]
    if waiting:
        return [("warn", f"The trigger {waiting[0].name} waits for nothing: it has no job or crawler to follow, so it never "
                         f"starts this job. Give it one, or a schedule.")]
    return []


def _secret_finding(facts: JobFacts) -> list[Finding]:
    names = [name for name in facts.job.argument_names if looks_secret(name)]
    if not names:
        return []
    return [("warn", f"{', '.join(names)} may be a password in plain text: anyone who can read the job can read its "
                     f"arguments. Keep it in Secrets Manager, and pass its name instead.")]


def _metrics_finding(facts: JobFacts) -> list[Finding]:
    job = facts.job
    if not job.is_spark or job.is_set("--enable-metrics") or not facts.runs:
        return []
    return [("info", "Its memory and workers aren't measured: without them nobody can say whether it's too big or short of "
                     "memory. Add --enable-metrics to its job parameters.")]


def job_findings(facts: JobFacts, prices: dict[str, float]) -> list[Finding]:
    """
    What's worth doing about a job, warnings first and the most pressing first among them.
    """
    found = [
        *_version_findings(facts), *_failure_findings(facts, prices), *_change_finding(facts),
        *_trigger_findings(facts), *_slow_finding(facts), *_secret_finding(facts), *_waste_finding(facts),
        *_retry_finding(facts, prices), *_timeout_finding(facts, prices), *_cheaper_version(facts, prices),
        *_flex_finding(facts, prices),
        *_metrics_finding(facts),
    ]
    return sorted(found, key=lambda pair: pair[0] != "warn")
