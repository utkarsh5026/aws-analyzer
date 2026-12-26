"""
What changed in a service since the last visit (server/visits/): a problem told from others whatever its numbers say,
two looks compared, and the looks kept in the history file.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import boto3
import pytest
from moto import mock_aws

from aws_analyzer.s3 import S3Analyzer, S3View
from aws_analyzer.server import runner as runner_module
from aws_analyzer.server.attention import Concern, Target
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.visits.changes import (
    BROKE, CLEARED, COSTS_LESS, COSTS_MORE, EASED, WORSE, compare_looks,
)
from aws_analyzer.server.visits.looks import Look, cost_in, look_entry, look_from, look_of, problem_key, settled
from aws_analyzer.server.visits.memory import remember_look

NOW = datetime(2026, 12, 26, 9, 0, tzinfo=timezone.utc)
YESTERDAY = NOW - timedelta(hours=15)


def _look(*found: tuple[str, str, str], cost: str = "", is_whole: bool = True) -> Look:
    concerns = [Concern(level, headline, "", [Target(name)] if name else []) for level, headline, name in found]
    return look_of(concerns, [["Est. cost / month", cost, ""]] if cost else [], is_whole=is_whole)


def _said(before: Look, now: Look) -> list[tuple[str, str]]:
    return [(change.what, change.target or change.says) for change in compare_looks(before, now, YESTERDAY).changes]


@pytest.mark.parametrize(("yesterday", "today"), [
    ("Notebook instance old-experiment (ml.m5.2xlarge) has been running for 9d 3h, about $100.96 so far",
     "Notebook instance old-experiment (ml.m5.2xlarge) has been running for 10d 1h, about $111.03 so far"),
    ("49 of 1,239 order-pipeline executions didn't succeed in the last 7 days (4.0%, 42 failed, 7 timed out)",
     "3 of 12 order-pipeline executions didn't succeed in the last 7 days (25%, 3 failed)"),
    ("Failures jumped on 23 Dec", "Failures jumped on 24 Dec"),
    ("The last sync finished with 2 documents that failed", "The last sync finished with 1 document that failed"),
    ("3 targets of nightly-report have no queue", "1 target of nightly-report has no queue"),
    ("2,606 messages went to no one (costing <$0.01/month)", "9 messages went to no one (costing $1.20/month)"),
    ("Each read all of it (4.6 TB in all, $23.05)", "Each read all of it (980 GB in all, $4.90)"),
    ("orders-api returns 5xx on 2.9% of calls", "orders-api returns 5xx on 12% of calls"),
])
def test_a_problem_is_the_same_one_whatever_its_numbers_say(yesterday, today):
    assert problem_key(yesterday) == problem_key(today)


@pytest.mark.parametrize(("one", "other"), [
    ("Endpoint churn-v1 got no requests", "Endpoint churn-v2 got no requests"),
    ("sg-57ac7a35 lets anyone reach port 22", "sg-57ac7a35 lets anyone reach port 3306"),
    ("Workgroup etl runs engine version 2", "Workgroup etl runs engine version 3"),
    ("sales.returns points at s3://lake/2024/", "sales.returns points at s3://lake/2025/"),
])
def test_numbers_that_name_something_tell_problems_apart(one, other):
    assert problem_key(one) != problem_key(other)


def test_changes_come_worst_first_and_what_stayed_is_counted():
    before = _look(("warn", "Calls failing", "report-api"), ("warn", "Runtime unpatched", "etl"),
                   ("info", "Logs kept forever", "etl"), ("warn", "Open to anyone", "report-api"),
                   ("warn", "Queue is old", "jobs"), cost="$10.00")
    now = _look(("info", "Calls failing", "report-api"), ("warn", "Runtime unpatched", "etl"),
                ("warn", "Calls failing", "orders-etl"), ("bad", "Queue is old", "jobs"), cost="$14.00")

    found = compare_looks(before, now, YESTERDAY)
    assert [(change.what, change.target) for change in found.changes] == [
        (BROKE, "orders-etl"), (WORSE, "jobs"), (COSTS_MORE, ""), (EASED, "report-api"), (CLEARED, "report-api")]
    assert found.changes[2].says == "Est. cost / month: $14.00, was $10.00"
    assert found.unchanged == 1 and found.since == YESTERDAY


def test_a_remark_coming_or_going_is_no_change():
    remark = _look(("info", "Possibly unused", "fraud-check"))
    assert _said(_look(), remark) == [] and _said(remark, _look()) == []
    assert _said(remark, _look(("warn", "Possibly unused", "fraud-check"))) == [(BROKE, "fraud-check")]


@pytest.mark.parametrize(("before", "now", "expected"), [
    ("$10.00", "$11.50", []), ("$0.10", "$0.90", []), ("$2,078", "$350.40", [COSTS_LESS]), ("", "$50.00", []),
])
def test_a_cost_counts_only_when_it_really_moved(before, now, expected):
    assert [what for what, _ in _said(_look(cost=before), _look(cost=now))] == expected


def test_the_monthly_card_is_the_cost():
    cards = [["Est. cost / hour", "$5.88", ""], ["Est. / month if left on", "$4,289", ""], ["Functions", "14", ""]]
    assert cost_in(cards).amount == 4289.0
    assert cost_in([["Cost · 7d", "$25.16", ""]]).label == "Cost · 7d"
    assert cost_in([["Functions", "14", ""]]) is None


def test_what_couldnt_be_read_hasnt_cleared_and_doesnt_come_back_as_new():
    before = _look(("warn", "Calls failing", "etl"), cost="$10.00")
    partly = _look(is_whole=False)
    found = compare_looks(before, partly, YESTERDAY)
    assert found.changes == [] and not found.is_whole

    kept = settled(partly, before)
    assert _said(kept, before) == []
    assert _said(kept, _look()) == [(CLEARED, "etl")]


def test_a_look_survives_the_file_and_a_broken_one_is_none():
    look = _look(("warn", "Calls failing", "etl"), cost="$10.00")
    assert look_from(look_entry(look)) == look
    assert look_from({}) is None and look_from({"problems": [{"key": 1}], "cost": None, "is_whole": True}) is None


@pytest.fixture
def history(tmp_path, monkeypatch):
    monkeypatch.setenv("AWS_ANALYZER_HISTORY", str(tmp_path / "places.sqlite"))


def test_looks_within_an_hour_are_one_visit(history):
    failing = _look(("warn", "Calls failing", "etl"))
    assert remember_look("me|us-east-1", "lambda_functions", _look(), YESTERDAY) is None
    for minutes in (0, 20):
        found = remember_look("me|us-east-1", "lambda_functions", failing, NOW + timedelta(minutes=minutes))
        assert [change.what for change in found.changes] == [BROKE] and found.since == YESTERDAY
    assert remember_look("me|eu-west-1", "lambda_functions", failing, NOW) is None


def test_no_looks_are_kept_with_the_history_off():
    assert remember_look("me|us-east-1", "s3", _look(), YESTERDAY) is None
    assert remember_look("me|us-east-1", "s3", _look(), NOW) is None


def test_a_services_check_says_what_changed_since_the_last_visit(history, monkeypatch):
    with mock_aws():
        s3 = boto3.client("s3", region_name="us-east-1")
        s3.create_bucket(Bucket="acme-raw")
        view = S3View(S3Analyzer(region="us-east-1"), mode="html", progress="off")
        runner = ReportRunner(Settings(region="us-east-1"), views={"s3": view})
        monkeypatch.setattr(runner_module, "_utcnow", lambda: YESTERDAY)
        assert runner.attention("s3").attention.since is None

        s3.create_bucket(Bucket="acme-new")
        monkeypatch.setattr(runner_module, "_utcnow", lambda: NOW)
        since = runner.attention("s3", refresh=True).attention.since
    assert since.since == YESTERDAY and since.is_whole and since.unchanged > 0
    assert {change.target for change in since.changes if change.what == BROKE} == {"acme-new"}
