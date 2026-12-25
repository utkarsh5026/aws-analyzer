"""
S3's side of a trial (agent_lab.trials.s3_facts): the facts read from the demo's buckets in moto, what's left out when a
part can't be read or is too big to list, the paths a question may name, and a whole trial.
"""

from __future__ import annotations

import boto3
import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

from agent_lab.scripted_model import TrialModel
from agent_lab.trials import (Fact, FactSheet, TrialPlan, TrialProblem, TrialQuestion, TrialRunner, question_kinds,
                              read_s3_facts, s3_facts)
from agent_lab.trials.facts import paths_in
from agent_lab.trials.questions import Slot, check_question
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.s3 import S3Analyzer

SHEET = FactSheet(s3_facts.BUCKETS, "this account", "2026-12-25T10:00:00+00:00", names=["acme-lake", "acme-logs"],
                  looked_at=["acme-lake"], facts=[
                      Fact("account.buckets", "", "The account has 2 S3 buckets: acme-lake, acme-logs."),
                      Fact("acme-lake.largest", "acme-lake", "The largest file in acme-lake is raw/2026/orders.csv (2.4 GB).")])


def _says(sheet: FactSheet) -> dict[str, str]:
    return {fact.key: fact.says for fact in sheet.facts}


def _denied(operation: str) -> ClientError:
    return ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, operation)


def _raise(error: Exception):
    def fail(*_args, **_kwargs):
        raise error

    return fail


def test_the_sheet_says_what_is_true_of_the_buckets_now(buckets):
    sheet = read_s3_facts(S3Analyzer())
    says = _says(sheet)

    assert says["account.buckets"] == "The account has 4 S3 buckets: acme-warehouse, demo-lake, demo-models, demo-scratch."
    assert says["account.sizes"].startswith("By CloudWatch's daily sizes, biggest first: acme-warehouse (5.6 TB), demo-lake")
    assert says["account.versioned"] == "Versioning is on (2 buckets): acme-warehouse, demo-lake."
    assert "expire after 7 days" in says["demo-lake.lifecycle"]
    assert says["demo-lake.events"].endswith("under 'raw/events/' ending in '.json.gz' -> Lambda function orders-etl.")
    assert "kept (and billed) forever" in says["demo-lake.warning_3"]
    assert says["demo-scratch.holds"].startswith("demo-scratch holds no files")
    assert sheet.looked_at[0] == "demo-lake" and not sheet.problems


def test_the_two_ways_of_counting_a_bucket_are_one_fact(buckets):
    says = _says(read_s3_facts(S3Analyzer()))["demo-lake.holds"]
    assert "holds 1,123 files, 3.9 MB in all" in says and "old versions included, say 1,126 objects and 4.1 MB" in says


def test_files_that_tie_are_all_named(buckets):
    says = _says(read_s3_facts(S3Analyzer()))["acme-warehouse.largest"]
    assert says.startswith("4 files tie as the largest") and all(f"events-{year}.tar" in says for year in range(2021, 2025))


def test_the_facts_match_what_the_agents_tools_say(buckets):
    agent = AgentAnalyzer(toolkits=["s3"], chat_model=TrialModel())
    kit = agent.toolkit("s3")
    says = _says(read_s3_facts(kit.analyzer))

    summary = kit.folder_summary("acme-warehouse")
    assert f"holds {summary['files']:,} files, {summary['total_size']} in all" in says["acme-warehouse.holds"]
    written = kit.find_files("demo-lake", since="24h")
    assert f"hours: {written['matched']}, {written['total_size']} in all" in says["demo-lake.written_24h"]


def test_a_setting_that_cannot_be_read_everywhere_is_not_compared(buckets, monkeypatch):
    read = S3Analyzer.bucket_config

    def without_one(core, bucket):
        config = read(core, bucket)
        if bucket == "demo-models":
            config.errors["versioning"] = "AccessDenied"
        return config

    monkeypatch.setattr(S3Analyzer, "bucket_config", without_one)
    sheet = read_s3_facts(S3Analyzer())

    assert sheet.get("account.versioned") is None and sheet.get("demo-models.versioning") is None
    assert sheet.get("demo-lake.versioning") is not None and sheet.get("account.no_lifecycle") is not None
    assert sheet.problems == ["versioning of demo-models: AccessDenied"]


def test_a_bucket_that_cannot_be_listed_keeps_its_settings(buckets, monkeypatch):
    core = S3Analyzer()
    monkeypatch.setattr(core, "list_objects", _raise(_denied("ListObjectsV2")))
    sheet = read_s3_facts(core)

    assert "demo-lake's files: AccessDenied" in sheet.problems
    assert sheet.get("demo-lake.folders") is None and sheet.get("demo-lake.lifecycle") is not None


def test_a_bucket_too_big_to_list_has_no_facts_about_its_files(buckets, monkeypatch):
    monkeypatch.setattr(s3_facts, "LISTED_MOST", 1000)
    sheet = read_s3_facts(S3Analyzer())

    assert sheet.get("demo-lake.holds") is None and sheet.get("demo-lake.cost") is not None
    assert sheet.get("acme-warehouse.holds") is not None
    assert sheet.problems == ["demo-lake's files: it holds more than 1,000, so they weren't listed and nothing is asked "
                              "about them"]


def test_with_too_many_buckets_nothing_compares_them_all(buckets, monkeypatch):
    monkeypatch.setattr(s3_facts, "COMPARED_MOST", 3)
    sheet = read_s3_facts(S3Analyzer())

    assert sheet.get("account.buckets") is not None and sheet.get("account.sizes") is None
    assert len(sheet.looked_at) == 3 and "the settings of 1 older buckets" in sheet.problems[0]


def test_a_public_bucket_is_looked_at_first_and_named(buckets):
    policy = ('{"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": "*", "Action": "s3:GetObject", '
              '"Resource": "arn:aws:s3:::demo-models/*"}]}')
    boto3.client("s3").put_bucket_policy(Bucket="demo-models", Policy=policy)
    sheet = read_s3_facts(S3Analyzer(), looked_at=4)

    assert "demo-models" in sheet.looked_at[:2]
    assert _says(sheet)["account.public"] == "Open to the public through their bucket policy (1 bucket): demo-models."


def test_paths_are_told_from_other_words():
    assert paths_in("logs/ holds s3://acme-lake/raw/a.csv and daily.csv; read/write, 2.4 GB.") == {"logs/", "raw/a.csv",
                                                                                                    "daily.csv"}


@pytest.mark.parametrize(("says", "is_kept"), [("It's orders.csv, at 2.4 GB.", True), ("It's raw/2026/orders.csv.", True),
                                               ("It's raw/2026/refunds.csv.", False), ("acme-logs holds it.", False)])
def test_a_point_names_only_files_and_buckets_its_facts_do(says, is_kept):
    raw = {"question": "What's the largest file in acme-lake?", "points": [{"says": says, "facts": ["acme-lake.largest"]}]}
    kept = check_question(raw, Slot(1, "look_up", "acme-lake"), SHEET, [])
    assert isinstance(kept, TrialQuestion) == is_kept
    assert is_kept or "which the facts it cites don't" in kept


def test_a_trap_is_told_in_the_services_own_words():
    assert "Asks about a bucket that doesn't exist" in question_kinds(SHEET.subject)["trap"]
    assert "cite account.buckets" in question_kinds(SHEET.subject)["trap"]
    raw = {"question": "Why does acme-logs cost so much?", "made_up": "acme-logs", "points": []}
    assert check_question(raw, Slot(1, "trap", ""), SHEET, []) == "acme-logs is a real bucket"


def test_a_trial_of_s3_is_written_asked_and_marked(buckets):
    agent = AgentAnalyzer(toolkits=["lambda", "s3"], **{**buckets, "chat_model": TrialModel()})
    events = []
    TrialRunner(agent, TrialPlan("s3", 8, seed=3), events.append).run()
    kinds = {event.data["question"].number: event.data["question"].kind for event in events if event.kind == "question"}
    verdicts = {kinds[event.data["number"]]: event.data["mark"].verdict for event in events if event.kind == "marked"}

    assert set(kinds.values()) == {"look_up", "diagnose", "compare", "advise", "trap"}
    assert verdicts["trap"] == verdicts["diagnose"] == "right"
    assert {event.data["mark"].verdict for event in events if event.kind == "marked"} == {"right", "partly", "wrong"}


def test_an_account_with_no_buckets_has_nothing_to_ask_about():
    with mock_aws():
        agent = AgentAnalyzer(toolkits=["s3"], chat_model=TrialModel())
        with pytest.raises(TrialProblem, match="no S3 buckets in this account"):
            TrialRunner(agent, TrialPlan("s3"), lambda _event: None).run()
