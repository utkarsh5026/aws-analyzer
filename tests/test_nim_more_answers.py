"""
What Nim answers beside the verdict of a role, a warehouse, a database, a vector store, Athena, SageMaker, the
logs and a folder's space (each service's analysis/answers.py), pure: what its facts say, that a question they can't
answer isn't offered, and that a thing with nothing wrong is asked nothing. A VPC's are in test_vpc.py, the other
services' in test_nim_answers.py.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fake_iam import ACCOUNT, allow, document, trusts

from aws_analyzer._kit.answers import SERIOUS, QuickAnswer
from aws_analyzer.athena.analysis import answers as athena_answers
from aws_analyzer.athena.analysis.cost import query_shapes
from aws_analyzer.athena.models import Overview, Query, QueryHistory
from aws_analyzer.athena.prices import ATHENA_PRICES
from aws_analyzer.cloudwatch_logs.analysis import answers as logs_answers
from aws_analyzer.cloudwatch_logs.analysis.story import found_lines, totals_of
from aws_analyzer.cloudwatch_logs.models import GroupRead, LogGroup, LogLine
from aws_analyzer.iam.analysis import parse_role, role_overview
from aws_analyzer.iam.analysis.answers import role_answers
from aws_analyzer.iam.analysis.parsing import inline_policy
from aws_analyzer.opensearch.analysis.answers import index_answers, store_answers
from aws_analyzer.opensearch.models import Collection, Domain, IndexInfo, StoreReport, VectorField
from aws_analyzer.rds import Database, DatabaseFacts, Member, Storage, Support, database_overview
from aws_analyzer.rds import HourUse as DatabaseHour
from aws_analyzer.rds.analysis.answers import database_answers
from aws_analyzer.rds.prices import RDS_PRICES
from aws_analyzer.redshift import HourUse, Warehouse, WarehouseFacts
from aws_analyzer.redshift.analysis.answers import warehouse_answers
from aws_analyzer.redshift.prices import REDSHIFT_PRICES
from aws_analyzer.s3 import summarize_objects
from aws_analyzer.s3.analysis.answers import space_answers
from aws_analyzer.s3.models import ObjectInfo
from aws_analyzer.sagemaker_env.analysis.answers import job_answers, training_answer
from aws_analyzer.sagemaker_env.analysis.training_story import job_line, job_story
from aws_analyzer.sagemaker_env.models import TrainingJob, TrainingDetail
from aws_analyzer.sagemaker_env.prices import SAGEMAKER_PRICES

NOW = datetime(2026, 12, 20, 12, tzinfo=timezone.utc)
GB = 1024**3


def _by_question(answers: list[QuickAnswer | None]) -> dict[str, QuickAnswer]:
    return {answer.question: answer for answer in answers if answer is not None}


def _said(answer: QuickAnswer) -> str:
    return " ".join([answer.headline, *answer.points])


def _role(*statements: dict, trust: dict | None = None, used: float | None = 1) -> dict[str, QuickAnswer]:
    raw = {"RoleName": "etl", "Path": "/", "Arn": f"arn:aws:iam::{ACCOUNT}:role/etl",
           "CreateDate": NOW - timedelta(days=500), "AssumeRolePolicyDocument": trust or trusts("lambda")}
    if used is not None:
        raw["RoleLastUsed"] = {"LastUsedDate": NOW - timedelta(days=used), "Region": "us-east-1"}
    policy = inline_policy({"PolicyName": "Main", "PolicyDocument": document(*statements)})
    return _by_question(role_answers(role_overview(parse_role(raw, [policy]), NOW), NOW))


def test_a_role_says_how_bad_it_is_by_who_gets_in_and_what_it_can_do():
    narrow = allow("s3:GetObject", "arn:aws:s3:::acme/*")
    assert _role(narrow) == {}
    admin = _role(allow("*"))
    assert admin["Who can get in?"].headline == "Lambda, and nobody else."
    assert admin[SERIOUS].tone == "bad" and "do anything in the account" in _said(admin[SERIOUS])
    is_open = _role(allow("*"), trust=trusts({"AWS": "*"}))
    assert "close it now" in is_open[SERIOUS].headline and is_open["Who can get in?"].tone == "bad"
    closing = _said(is_open["What breaks if I close it?"])
    assert "something does use it" in closing
    assert "--lookup-attributes 'AttributeKey=EventName,AttributeValue=AssumeRole'" in closing


def test_a_role_nothing_uses_can_go_once_its_policies_are_off():
    unused = _role(allow("s3:GetObject", "arn:aws:s3:::acme/*"), used=214)["Can I delete it?"]
    assert unused.headline == "Probably: nothing has used it in 214 days."
    steps = _said(unused)
    assert steps.index("delete-role-policy --role-name etl --policy-name Main") < steps.index("iam delete-role ")


def _warehouse(use: dict, **settings) -> dict[str, QuickAnswer]:
    known = {"status": "available", "availability": "Available", "node_type": "ra3.large", "nodes": 2,
             "snapshot_days": 7, **settings}
    hours = [HourUse(NOW - timedelta(hours=ago), **use) for ago in reversed(range(48))]
    warehouse = Warehouse("cluster", "dw", "arn", "us-east-1", **known)
    return _by_question(warehouse_answers(WarehouseFacts(warehouse, hours=hours), REDSHIFT_PRICES))


def test_an_idle_cluster_says_what_it_wastes_and_whether_it_can_be_paused():
    assert _warehouse({"cpu": 30.0, "connections": 5.0, "disk": 40.0}) == {}
    idle = _warehouse({"cpu": 1.0, "connections": 0.0, "disk": 10.0})
    assert "whether anyone queries it or not" in idle["Why does it cost this?"].headline
    assert idle["Is it safe to pause?"].headline.startswith("Yes")
    bare = _warehouse({"cpu": 1.0, "connections": 0.0, "disk": 10.0}, snapshot_days=0)["Is it safe to pause?"]
    assert bare.headline.startswith("Not yet") and "--automated-snapshot-retention-period 7" in _said(bare)


def test_a_full_or_stopped_warehouse_is_serious_and_its_data_is_safe():
    nearly = _warehouse({"cpu": 30.0, "connections": 5.0, "disk": 91.0})[SERIOUS]
    assert nearly.tone == "warn" and "91% full" in _said(nearly)
    full = _warehouse({"connections": 5.0}, status="storage-full")[SERIOUS]
    assert full.tone == "bad" and "What's stored is safe" in _said(full)


def _database(use: dict, *, support: Support | None = None, **settings) -> dict[str, QuickAnswer]:
    known = {"engine": "postgres", "version": "16.4", "status": "available", "backup_days": 7, "is_encrypted": True,
             "is_protected": True, "storage": Storage("gp3", 100),
             "members": [Member("db", "arn", "db-1", "db.m7g.large", "available")], **settings}
    growth = use.pop("fills_by", 0.0)
    hours = [DatabaseHour(NOW - timedelta(hours=ago), **use) for ago in reversed(range(72))]
    for place, hour in enumerate(hours):
        if hour.disk_free is not None:
            hour.disk_free -= growth * place / 24
    facts = DatabaseFacts(Database("instance", "db", "arn", "us-east-1", **known), read_at=NOW, days=3,
                          hours={"db": hours}, support=support)
    return _by_question(database_answers(database_overview(facts, RDS_PRICES), RDS_PRICES))


def test_a_database_running_out_of_disk_says_when_and_that_fixing_it_interrupts_nobody():
    assert _database({"cpu": 20.0, "connections": 5.0, "disk_free": 60 * GB}) == {}
    filling = _database({"cpu": 20.0, "disk_free": 20 * GB, "fills_by": 4 * GB})
    assert "4.0 GB a day" in filling["Why is its disk filling?"].headline
    assert filling[SERIOUS].tone == "bad" and "it stops, for everyone" in filling[SERIOUS].headline
    assert filling["Will fixing it interrupt anyone?"].headline.startswith("No")


def test_a_busy_database_is_slow_and_a_bigger_size_restarts_it():
    busy = _database({"cpu": 97.0, "disk_free": 60 * GB})
    assert busy[SERIOUS].headline == "It's slow, not broken."
    assert "count on several minutes" in _said(busy["Will fixing it interrupt anyone?"])
    paired = _database({"cpu": 97.0, "disk_free": 60 * GB}, is_multi_az=True)
    assert "takes over" in _said(paired["Will fixing it interrupt anyone?"])


def test_a_database_without_backups_and_one_past_its_support():
    bare = _database({"cpu": 20.0, "disk_free": 60 * GB}, backup_days=0)[SERIOUS]
    assert bare.headline == "Not today, but a mistake couldn't be undone."
    ended = NOW - timedelta(days=30)
    old = _database({"cpu": 20.0, "disk_free": 60 * GB}, version="12.4",
                    support=Support("12", ended, ended, ended + timedelta(days=1000)))
    assert "$" in _said(old["Why am I charged extra?"])


def _index(have: int, total: int, **more) -> IndexInfo:
    return IndexInfo("docs", top_docs=total, docs=total, vectors=[VectorField("vector", 1024)],
                     with_vector={"vector": have}, **more)


def test_documents_without_a_vector_are_missed_quietly():
    store = Domain("prod", vpc="vpc-1", fine_grained=True)
    assert _by_question(index_answers(store, _index(100, 100))) == {}
    short = _by_question(store_answers(store, StoreReport(store, [_index(90, 100)])))
    assert short["Why can't it find some documents?"].headline.startswith("10 of them have no vector")
    assert short[SERIOUS].headline.startswith("Quietly, yes") and "10.0%" in _said(short[SERIOUS])
    tight = _by_question(index_answers(store, _index(10**6, 10**6), knn_memory=1024.0))
    assert tight[SERIOUS].headline.startswith("It's slow, not wrong")


def test_an_empty_collection_says_what_its_money_is_for():
    store = Collection("sandbox", id="c1")
    empty = _by_question(store_answers(store, StoreReport(store), monthly=175.2))
    assert "minimum of capacity" in empty["Why does it cost this?"].headline
    assert store_answers(store, None, monthly=175.2)[-1] is None
    assert store_answers(store, StoreReport(store), monthly=None)[-1] is None


def _athena(*queries: Query) -> dict[str, dict[str, QuickAnswer]]:
    overview = Overview("us-east-1", 7, history=QueryHistory(NOW - timedelta(days=7), NOW, list(queries)))
    said = athena_answers.region_answers(overview, [], query_shapes(list(queries), ATHENA_PRICES))
    return {tab: _by_question(answers) for tab, answers in said.items()}


def test_failed_queries_are_free_and_ones_a_limit_stopped_are_not():
    failed = Query("q1", "select * from sales.order", "FAILED", error_message="TABLE_NOT_FOUND: no such table")
    limited = Query("q2", "select 1 from sales.orders", "CANCELLED", scanned_bytes=100 * GB,
                    error_message="Query cancelled! : Bytes scanned limit was exceeded")
    assert _athena(Query("q0", "select 1", "SUCCEEDED"))["overview"] == {}
    free = _athena(failed)["failures"]
    assert free["Do I pay for the failed ones?"].headline.startswith("No")
    assert "TABLE_NOT_FOUND" in _said(free["Why do queries fail?"])
    paid = _athena(failed, limited)["failures"]["Do I pay for the failed ones?"]
    assert "scan limit" in paid.headline and "100.0 GB" in _said(paid)


def _job(**more) -> TrainingJob:
    return TrainingJob("churn", **{"status": "Failed", "secondary": "Failed", "created": NOW, "started": NOW,
                                          "failure": "ClientError: CUDA out of memory", **more})


def test_a_failed_training_job_says_what_to_try_and_what_it_lost():
    def answers(job: TrainingJob) -> dict[str, QuickAnswer]:
        return _by_question(job_answers(job, job_story(TrainingDetail(job), SAGEMAKER_PRICES)))

    lost = answers(_job())
    assert lost["What do I do first?"].headline == "Lower the batch size."
    assert lost["What do I do first?"].points[0].startswith("Or use gradient accumulation")
    assert lost["Did I lose the work?"].tone == "warn"
    kept = answers(_job(checkpoints="s3://acme/checkpoints/"))["Did I lose the work?"]
    assert kept.tone == "ok" and "s3://acme/checkpoints/" in _said(kept)
    assert answers(_job(status="Completed", secondary="Completed", failure="")) == {}


def test_the_failure_to_fix_first_is_the_one_that_stopped_the_most_jobs():
    jobs = [_job(), _job(), _job(failure="ModuleNotFoundError: No module named 'lightgbm'")]
    first = training_answer([job_line(job, None, SAGEMAKER_PRICES, NOW) for job in jobs])
    assert "2 of the 3 that failed" in _said(first)
    assert training_answer([]) is None


def _totals(*minutes_ago: int):
    lines = [LogLine(NOW - timedelta(minutes=ago), "/aws/lambda/etl", "s", "ERROR boom", str(ago)) for ago in minutes_ago]
    reads = [GroupRead("/aws/lambda/etl", lines, NOW - timedelta(hours=3))]
    return totals_of(reads, found_lines(reads))


def test_the_logs_say_whether_a_problem_goes_on_and_never_guess_from_one_line():
    start = NOW - timedelta(hours=3)

    def going_on(*minutes_ago: int) -> QuickAnswer | None:
        return logs_answers.going_on_answer(_totals(*minutes_ago), start, NOW)

    assert going_on() is None
    assert going_on(1, 3, 5, 7).tone == "bad"
    assert going_on(150, 152, 154, 156).headline.startswith("It doesn't look like it")
    assert going_on(90).headline.startswith("I can't tell yet")
    assert logs_answers.where_answer(_totals(1, 3), start, NOW).headline == "In etl."


def test_a_retention_is_asked_about_only_when_lines_are_kept_for_ever():
    forever = [LogGroup("/aws/lambda/etl", stored_bytes=500 * GB)]
    keeping = logs_answers.keeping_answer(forever)
    assert "put-retention-policy" in _said(keeping) and "500.0 GB" in _said(keeping)
    assert logs_answers.keeping_answer([LogGroup("/a", stored_bytes=GB, retention_days=30)]) is None
    assert logs_answers.cost_answer(forever) is None


def test_old_files_are_safe_to_move_once_someone_says_who_reads_them():
    def answers(days: int) -> dict[str, QuickAnswer]:
        file = ObjectInfo("acme", "raw/a.csv", 900 * GB, NOW - timedelta(days=days), "STANDARD")
        return _by_question(space_answers(summarize_objects([file], "s3://acme/", now=NOW)))

    assert answers(1) == {}
    old = answers(200)
    assert old["Why does it cost this?"].headline.startswith("100% of it is files in STANDARD")
    assert "Unchanged isn't unread" in _said(old["Is it safe to move the old files?"])
