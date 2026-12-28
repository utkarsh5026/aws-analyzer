"""
Glue's core over acme's jobs (tests/fake_glue.py: every request and answer checked against the service model): whether each
job works, why its runs fail in plain words, what it costs and what would cost less, one run's story and its log.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

import fake_glue
from aws_analyzer._kit.errors import _Hint
from aws_analyzer.glue import GLUE_PRICES, GlueAnalyzer, explain_failure, job_findings, job_overview, run_cost, run_story
from aws_analyzer.glue.analysis import (
    failure_causes, job_status, monthly_cost, problem_rank, runs_cost, slowdown, telling_lines, typical_seconds,
    version_standing,
)
from aws_analyzer.glue.helpers import SPARK, looks_secret, schedule_words
from aws_analyzer.glue.models import Capacity, GlueJob, GlueRun, JobFacts, LogLine

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def world():
    return fake_glue.acme(datetime.now(timezone.utc))


@pytest.fixture
def core(world):
    return GlueAnalyzer(region="us-east-1", clients=fake_glue.clients(world))


def _run(*, state: str = "SUCCEEDED", error: str = "", hours: float = 1, seconds: int = 600, **more) -> GlueRun:
    started = NOW - timedelta(hours=hours)
    capacity = Capacity(version="5.0", worker_type="G.1X", workers=10)
    return GlueRun(id=f"jr_{hours}", job="etl", state=state, error=error, started=started,
                   ended=started + timedelta(seconds=seconds), seconds=seconds, capacity=capacity, **more)


def _facts(*runs: GlueRun, **job) -> JobFacts:
    made = GlueJob(name="etl", kind=SPARK, capacity=Capacity(version="5.0", worker_type="G.1X", workers=10), **job)
    return JobFacts(job=made, region="us-east-1", runs=list(runs), since=NOW - timedelta(days=7), until=NOW,
                    has_runs_read=True)


def _headlines(facts: JobFacts) -> list[tuple[str, str]]:
    return [(level, message.split(":")[0]) for level, message in job_findings(facts, GLUE_PRICES)]


@pytest.mark.parametrize(("error", "kind", "title"), [
    ("AnalysisException: [UNRESOLVED_COLUMN.WITH_SUGGESTION] A column with name `net` cannot be resolved", "column",
     "The column net isn't there"),
    ("Job aborted: ExecutorLostFailure (executor 7) Reason: Command failed with exit code 137", "memory",
     "Ran out of memory"),
    ("ModuleNotFoundError: No module named 'pyarrow'", "module", "The library pyarrow is missing"),
    ("An error occurred (AccessDeniedException) User is not authorized to perform: glue:GetTable on resource: x", "access",
     "Not allowed to call glue:GetTable"),
    ("AnalysisException: Path does not exist: s3://acme/raw/2026/", "path_missing",
     "Nothing to read at s3://acme/raw/2026/"),
    ("java.io.IOException: No space left on device", "disk", "Workers ran out of disk"),
    ("VPC S3 endpoint validation failed for SubnetId: subnet-1. At least one S3 endpoint or NAT gateway is needed",
     "network", "Its network isn't set up"),
    ("Something nobody has seen before", "other", "Something nobody has seen before"),
    ("", "unknown", "Failed without saying why"),
])
def test_why_a_run_failed_in_plain_words(error, kind, title):
    failure = explain_failure(_run(state="FAILED", error=error))
    assert (failure.kind, failure.title) == (kind, title)
    assert failure.means and failure.fix


def test_a_timeout_needs_no_message():
    assert explain_failure(_run(state="TIMEOUT")).title == "Ran out of time"


def test_runs_that_failed_alike_are_one_cause_whatever_ids_they_name():
    runs = [_run(state="FAILED", hours=hours, error=f"Boom in jr_{hours:032d}") for hours in (1, 2, 3)]
    causes = failure_causes([*runs, _run(state="TIMEOUT", hours=4)])
    assert [len(cause.runs) for cause in causes] == [3, 1]


@pytest.mark.parametrize(("schedule", "words"), [
    ("cron(15 2 * * ? *)", "every day at 02:15 UTC"),
    ("cron(0 */3 * * ? *)", "every 3 hours"),
    ("cron(0 6 ? * MON *)", "every Monday at 06:00 UTC"),
    ("cron(0 7 1 * ? *)", "on day 1 of each month at 07:00 UTC"),
])
def test_a_schedule_in_words(schedule, words):
    assert schedule_words(schedule) == words


def test_only_names_that_say_so_look_secret():
    assert looks_secret("--db_password") and looks_secret("--api-token")
    assert not looks_secret("--source_table")


def test_a_runs_cost_is_what_it_was_billed_for_and_a_minute_at_least():
    assert run_cost(_run(seconds=600), SPARK, GLUE_PRICES) == pytest.approx(10 * 600 / 3600 * 0.44)
    assert run_cost(_run(seconds=5), SPARK, GLUE_PRICES) == pytest.approx(10 * 60 / 3600 * 0.44)


def test_a_run_that_began_before_the_window_costs_only_its_part_of_it():
    long = _run(state="RUNNING", hours=24 * 14, seconds=14 * 86_400)
    whole = run_cost(long, SPARK, GLUE_PRICES)
    assert runs_cost(_facts(long), [long], GLUE_PRICES) == pytest.approx(whole / 2)


def test_a_job_failing_now_is_a_warning_and_one_failure_that_passed_a_note():
    broken = _run(state="FAILED", error="KeyError: 'x'", hours=1)
    assert _headlines(_facts(broken, _run(hours=5)))[0][0] == "warn"
    assert ("info", "A column isn't there") in _headlines(_facts(_run(hours=1), _run(
        state="FAILED", error="KeyError: 'x'", hours=5)))


def test_failing_again_and_again_is_a_warning_though_the_last_run_worked():
    failed = [_run(state="FAILED", error="java.lang.OutOfMemoryError", hours=hours) for hours in (3, 5, 7)]
    assert ("warn", "Ran out of memory") in _headlines(_facts(_run(hours=1), *failed))


def test_versions_that_are_gone_cant_run():
    standing = version_standing(GlueJob(name="old", kind=SPARK, capacity=Capacity(version="2.0")), NOW.date())
    assert standing.is_gone
    facts = _facts(_run())
    facts.job.capacity.version = "2.0"
    assert job_status(facts, []).label == "Can't run"
    assert not any("Glue 6 would save" in message for _, message in job_findings(facts, GLUE_PRICES))


def test_slower_than_usual_needs_runs_to_compare_with():
    usual = [_run(hours=24 * day) for day in range(1, 6)]
    assert typical_seconds(usual) == 600
    assert slowdown(_facts(_run(seconds=2400), *usual)).ratio == pytest.approx(4)
    assert slowdown(_facts(_run(seconds=2400), usual[0])) is None


def test_the_lines_that_say_what_went_wrong_are_the_traceback():
    text = ["INFO starting", "Traceback (most recent call last):", '  File "/tmp/etl.py", line 12, in <module>',
            "    load()", "KeyError: 'x'", "INFO stopping"]
    telling = telling_lines([LogLine(NOW, line) for line in text])
    assert (telling.start, telling.end, telling.script_line) == (1, 4, 12)
    assert telling_lines([LogLine(NOW, "INFO fine")]) is None


def test_the_region_in_two_steps_the_worst_job_first(core):
    found = core.jobs()
    assert len(found.jobs) == 8 and not found.errors
    assert not any(facts.has_runs_read for facts in found.jobs)
    core.add_runs(found.jobs)
    ranked = {}
    for facts in found.jobs:
        status = job_overview(facts, core.prices).status
        ranked[facts.job.name] = (problem_rank(status, facts, core.prices), status.label)
    order = sorted(ranked, key=lambda name: ranked[name][0], reverse=True)
    assert order[:3] == [fake_glue.ORDERS, fake_glue.INVENTORY, fake_glue.CLICKS]
    assert {name: label for name, (_, label) in ranked.items()} == {
        fake_glue.ORDERS: "Failing", fake_glue.INVENTORY: "Can't run", fake_glue.CLICKS: "Fails sometimes",
        fake_glue.FEATURES: "Slower than usual", fake_glue.FINANCE: "Switched off", fake_glue.DEDUPE: "Healthy",
        fake_glue.STREAM: "Running", fake_glue.PARTNER: "Healthy",
    }


def test_a_failing_job_says_since_when_why_and_what_it_cost(core):
    overview = job_overview(core.job(fake_glue.ORDERS), core.prices)
    assert overview.verdict.headline == "Its last 8 runs failed: the column discount_code isn't there"
    assert (overview.numbers.runs, overview.numbers.failed) == (11, 8)
    messages = [message for _, message in overview.findings]
    assert any("settings or script were saved" in message for message in messages)
    assert any(message.startswith("Trying again never helped") for message in messages)
    assert sum(part.amount for part in overview.cost) == pytest.approx(overview.numbers.cost)


def test_too_many_workers_are_seen_in_the_newest_runs_metrics(core):
    facts = core.job(fake_glue.DEDUPE)
    waste = next(message for _, message in job_findings(facts, core.prices) if "workers it doesn't use" in message)
    assert "had 39 at work" in waste and "--number-of-workers 15" in waste
    assert core.metrics_read > 0


def test_a_longer_window_reads_further_back(core):
    now = datetime.now(timezone.utc)
    assert len(core.job(fake_glue.ORDERS, since=now - timedelta(days=30)).runs) > 11
    facts = core.job(fake_glue.ORDERS, since=now - timedelta(days=30), until=now - timedelta(days=10))
    assert facts.runs and all(run.is_good for run in facts.runs)
    assert monthly_cost(facts, core.prices) > 0


def test_a_runs_story_names_its_tries_and_what_changed(core):
    newest = core.job(fake_glue.ORDERS).runs[0]
    story = run_story(core.run(fake_glue.ORDERS, newest.id), core.prices)
    assert story.verdict.headline == "It failed: the column discount_code isn't there"
    assert len(story.attempts) == 2 and story.before.is_good and story.changes
    log = core.run_log(fake_glue.ORDERS, newest.id)
    assert [stream.label for stream in log.streams] == ["Errors", "Output"]
    assert telling_lines(log.lines).script_line == 41


def test_a_slow_run_is_still_going(core):
    newest = core.job(fake_glue.FEATURES).runs[0]
    found = core.run(fake_glue.FEATURES, newest.id)
    assert found.points and "longer than usual" in run_story(found, core.prices).verdict.headline


def test_a_run_that_ran_out_of_memory_isnt_told_it_nearly_did(core):
    failed = next(run for run in core.job(fake_glue.CLICKS).runs if run.is_failed)
    story = run_story(core.run(fake_glue.CLICKS, failed.id), core.prices)
    assert "ran out of memory" in story.verdict.headline
    assert not any("memory reached" in message for _, message in story.findings)


def test_values_of_your_own_arguments_never_leave_the_analyzer(core):
    found = core.jobs()
    core.add_runs(found.jobs)
    assert fake_glue.SECRET_VALUE not in repr(found)
    finance = next(facts for facts in found.jobs if facts.job.name == fake_glue.FINANCE)
    assert "--ledger_db_password" in finance.job.argument_names


def test_a_job_or_run_that_isnt_there_is_said_in_words(core):
    with pytest.raises(_Hint, match="no Glue job called nope"):
        core.job("nope")
    with pytest.raises(_Hint):
        core.run(fake_glue.ORDERS, "jr_nope")


def test_a_refused_part_leaves_the_rest(world):
    clients = fake_glue.clients(world)
    clients["cloudwatch"].denied.add("get_metric_data")
    clients["glue"].denied.add("get_triggers")
    core = GlueAnalyzer(region="us-east-1", clients=clients)
    facts = core.job(fake_glue.DEDUPE)
    assert set(facts.errors) == {"triggers", "metrics"} and facts.runs
    assert core.jobs().errors.keys() == {"triggers"}


def test_a_job_in_another_case_is_found_and_a_typo_gets_the_closest(core):
    assert core.job(fake_glue.DEDUPE.upper()).job.name == fake_glue.DEDUPE
    with pytest.raises(_Hint, match=f"Did you mean '{fake_glue.DEDUPE}'"):
        core.job(fake_glue.DEDUPE[1:])


def test_one_runs_status_is_a_single_read(core):
    run = next(run for run in core.job("ml-features-build").runs if run.is_going)
    status = core.run_status("ml-features-build", run.id)
    assert (status.id, status.is_going) == (run.id, True)
