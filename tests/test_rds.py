"""
rds: acme's databases read from the fakes, and the pure analysis on its own.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

import fake_rds
from aws_analyzer._kit.errors import _Hint
from aws_analyzer.rds import (
    Database, DatabaseFacts, DatabaseLoad, HourUse, Member, QueryLoad, RDSAnalyzer, Storage, Support,
    database_findings, database_overview, parse_database_ref,
)
from aws_analyzer.rds.analysis.cost import database_cost, monthly_cost
from aws_analyzer.rds.analysis.formula import connections_allowed
from aws_analyzer.rds.analysis.limits import database_limits, iops_allowed
from aws_analyzer.rds.analysis.load import load_peak, load_verdict, wait_words
from aws_analyzer.rds.analysis.questions import sql_questions
from aws_analyzer.rds.analysis.statements import statement_help
from aws_analyzer.rds.analysis.usage import percent_words
from aws_analyzer.rds.helpers import class_memory_gb, class_vcpus, smaller_class
from aws_analyzer.rds.prices import RDS_PRICES

NOW = datetime(2026, 12, 23, 15, 30, tzinfo=timezone.utc)
GB = 1024 ** 3
HOURS_A_MONTH = 730


@pytest.fixture
def world():
    return fake_rds.acme()


@pytest.fixture
def core(world):
    return RDSAnalyzer(region="us-east-1", clients=fake_rds.clients(world))


def _member(instance_class: str = "db.m7g.large") -> Member:
    return Member("db", "arn", "db-1", instance_class, "available")


def _database(**more) -> Database:
    settings = {"engine": "postgres", "version": "16.4", "status": "available", "backup_days": 7, "is_encrypted": True,
                "is_protected": True, "storage": Storage("gp3", 100), "members": [_member()], **more}
    return Database("instance", "db", "arn", "us-east-1", **settings)


def _facts(database: Database, *, hours: int = 48, **use) -> DatabaseFacts:
    points = [HourUse(NOW - timedelta(hours=ago), **use) for ago in reversed(range(hours))]
    return DatabaseFacts(database, read_at=NOW, days=2, hours={"db": points})


def _support(days: int) -> Support:
    ends = NOW + timedelta(days=days)
    return Support("16", standard_ends=ends, extended_starts=ends, extended_ends=ends + timedelta(days=1095))


def _said(facts: DatabaseFacts) -> str:
    return "\n".join(message for _, message in database_findings(facts, RDS_PRICES))


@pytest.mark.parametrize(("text", "kind", "name"), [
    ("instance/orders-db", "instance", "orders-db"),
    ("cluster/checkout", "cluster", "checkout"),
    ("orders-db", "", "orders-db"),
    ("arn:aws:rds:us-east-1:123456789012:db:orders-db", "instance", "orders-db"),
    ("arn:aws:rds:us-east-1:123456789012:cluster:checkout", "cluster", "checkout"),
    ("orders-db.c1x2.us-east-1.rds.amazonaws.com:5432", "instance", "orders-db"),
    ("checkout.cluster-c1x2.us-east-1.rds.amazonaws.com", "cluster", "checkout"),
    ("checkout.cluster-ro-c1x2.us-east-1.rds.amazonaws.com", "cluster", "checkout"),
])
def test_a_database_is_named_in_any_way_people_have_it(text, kind, name):
    ref = parse_database_ref(text)
    assert (ref.kind, ref.name) == (kind, name)


@pytest.mark.parametrize("text", ["", "/", "table/orders"])
def test_text_that_names_no_database_is_refused(text):
    with pytest.raises(ValueError, match="cluster/<name>"):
        parse_database_ref(text)


def test_every_database_and_how_it_stands(core):
    region = core.databases()
    core.add_usage(region.databases)
    stands = {facts.database.ref: database_overview(facts, core.prices).standing for facts in region.databases}
    assert region.errors == {}
    assert {ref: (each.label, each.tone) for ref, each in stands.items()} == {
        "instance/orders-db": ("Filling up", "warn"), "instance/orders-db-copy": ("Worth fixing", "warn"),
        "instance/sessions-db": ("Few connections left", "warn"), "instance/legacy-crm": ("Worth fixing", "warn"),
        "instance/reports-db": ("Not used", "warn"), "instance/staging-db": ("Stopped", "idle"),
        "cluster/checkout": ("Healthy", "ok"), "cluster/search-api": ("At its most", "warn"),
    }


def test_other_services_databases_are_left_out(core, world):
    assert any(raw["Engine"] == "neptune" for raw in world.instances)
    assert {database.engine for database in core.database_names()}.isdisjoint({"neptune", "docdb"})


def test_a_clusters_instances_arent_listed_on_their_own(core):
    refs = [database.ref for database in core.database_names()]
    assert "cluster/checkout" in refs and not [ref for ref in refs if ref.startswith("instance/checkout")]


def test_a_name_that_isnt_there(core):
    with pytest.raises(_Hint, match="no RDS instance called nope"):
        core.database("instance/nope")


def test_what_cant_be_read_is_an_error_beside_the_rest(core):
    core.client.denied = {"describe_events", "describe_db_parameters"}
    facts = core.database("orders-db")
    assert set(facts.errors) == {"events", "connections"} and facts.hours["orders-db"]


def test_a_disk_that_fills_says_when_and_gives_the_command(core):
    facts = core.database("orders-db")
    storage = database_limits(facts)[0]
    assert storage.key == "storage" and storage.tone == "warn" and 5 < storage.days < 7
    assert "--allocated-storage" in _said(facts) or "--max-allocated-storage" in _said(facts)


def test_a_version_past_its_support_is_priced(core):
    facts = core.database("legacy-crm")
    parts = {part.label: part.monthly for part in database_cost(facts, core.prices)}
    assert parts["Extended Support"] == pytest.approx(146)
    assert "past its standard support" in _said(facts)


def test_the_statements_behind_a_load(core):
    load = core.load("orders-db")
    assert load.queries[0].load == max(query.load for query in load.queries)
    assert load.queries[0].calls_per_second == pytest.approx(41) and load.total >= load.queries[0].load


def test_the_load_over_time_agrees_with_its_average(core):
    load = core.load("orders-db")
    history = load.history
    assert history.minutes == 5 and len(history.times) == 288 and len(history.statements) == 4
    assert sum(history.totals) / len(history.totals) == pytest.approx(sum(query.load for query in load.queries))
    peak, rest = load_peak(load), load_peak(load, without=load.queries[0].id)
    assert peak.load > load.vcpus > rest.load and peak.hours_over > 5 and rest.hours_over == 0
    assert load_verdict(load).tone == "warn"


def test_a_load_that_cant_be_read_over_time_keeps_its_average(core):
    core.load("orders-db")
    core._insights().denied = {"get_resource_metrics"}
    load = core.load("orders-db")
    assert load.history is None and load.errors["history"] and load.queries
    assert load_peak(load) is None and "on average" in load_verdict(load).detail
    assert statement_help(load, load.queries[0]).without == ""


def test_what_helps_a_statement_follows_its_wait(core):
    load = core.load("orders-db")
    read, insert, update, report = (statement_help(load, query) for query in load.queries)
    assert "index" in read.says and "within its 2 vCPUs" in read.without
    assert "Each commit waits" in insert.says and "What blocks what?" in update.says and "reader" in report.says
    assert update.explain.startswith("EXPLAIN UPDATE")
    load.queries[0].text = "SELECT " + "a, " * 300
    assert statement_help(load, load.queries[0]).explain == ""


def test_calls_the_engine_doesnt_count_are_left_unknown(core, world):
    world.counts_calls = False
    load = core.load("orders-db")
    assert load.queries and {query.calls_per_second for query in load.queries} == {None}


def test_a_database_that_records_no_load_says_so(core):
    with pytest.raises(_Hint, match="Performance Insights is off"):
        core.load("legacy-crm")


@pytest.mark.parametrize(("formula", "memory", "allowed"), [
    ("200", 8, 200), ("LEAST({DBInstanceClassMemory/9531392},5000)", 1024, 5000), ("", 8, None),
    ("GREATEST({log(DBInstanceClassMemory/805306368)*45},100)", 1, 100),
    ("__import__('os').getcwd()", 8, None), ("{DBInstanceClassMemory/0}", 8, None),
    ("{DBInstanceClassMemory/12582880}", None, None),
])
def test_max_connections_is_worked_out_from_its_formula_and_never_run(formula, memory, allowed):
    assert connections_allowed(formula, memory) == allowed


def test_a_class_in_words():
    assert (class_memory_gb("db.r7g.2xlarge"), class_vcpus("db.r7g.2xlarge")) == (64, 8)
    assert smaller_class("db.m7g.xlarge") == "db.m7g.large"
    assert class_memory_gb("db.z99.large") is None


@pytest.mark.parametrize(("storage", "allowed"), [
    (Storage("gp2", 20), 100), (Storage("gp2", 200), 600), (Storage("gp3", 100), 3000), (Storage("gp3", 500), 12000),
    (Storage("io1", 100, iops=5000), 5000), (Storage("standard", 100), None),
])
def test_what_a_disk_can_do(storage, allowed):
    assert iops_allowed(_database(storage=storage)) == allowed


def test_a_disk_that_grows_by_itself_is_no_worry_until_its_nearly_full():
    growing = Storage("gp3", 100, grows_to_gb=500)
    [fine] = [limit for limit in database_limits(_facts(_database(storage=growing), disk_free=5 * GB))]
    [full] = [limit for limit in database_limits(_facts(_database(storage=growing), disk_free=1 * GB))]
    assert (fine.tone, full.tone) == ("ok", "bad")


def test_a_standby_doubles_the_instance_and_the_disk():
    alone, paired = (monthly_cost(_facts(_database(is_multi_az=both)), RDS_PRICES) for both in (False, True))
    assert paired == pytest.approx(2 * alone)


def test_a_class_with_no_price_has_an_unknown_cost():
    facts = _facts(_database(members=[_member("db.z99.large")]))
    assert monthly_cost(facts, RDS_PRICES) is None


def test_prices_given_dont_change_the_list(world):
    before = dict(RDS_PRICES)
    RDSAnalyzer(region="us-east-1", clients=fake_rds.clients(world), prices={"gp3_gb_month": 9})
    assert RDS_PRICES == before


def test_support_that_hasnt_ended_isnt_a_finding():
    facts = _facts(_database(), connections=5, cpu=30)
    facts.support = _support(days=900)
    assert "standard support" not in _said(facts)
    facts.support = _support(days=-9)
    assert "past its standard support" in _said(facts)


def test_the_load_verdict_names_what_leads():
    queries = [QueryLoad("a", "SELECT 1", 3.0, {"Lock:transactionid": 3.0}), QueryLoad("b", "SELECT 2", 0.5, {"CPU": 0.5})]
    verdict = load_verdict(DatabaseLoad("db", hours=24, total=3.5, vcpus=2, queries=queries))
    assert "86%" in verdict.headline and "lock" in verdict.headline and verdict.tone == "warn"


def test_waits_and_halves_in_words():
    assert wait_words("CPU") == "Using the CPU" and wait_words("Lock:tuple") == "Waiting for a lock"
    assert [percent_words(share) for share in (0.885, 0.884, 1.0)] == ["89%", "88%", "100%"]


def test_the_sql_to_copy_only_reads():
    for engine in ("postgres", "aurora-postgresql", "mysql", "mariadb"):
        questions = sql_questions(_database(engine=engine))
        assert questions and all(each.sql.lower().startswith(("select", "show")) for each in questions)
    assert sql_questions(_database(engine="oracle-ee")) == []


def test_a_database_in_another_case_is_found_and_a_typo_gets_the_closest(core):
    assert core.database("ORDERS-DB").database.name == "orders-db"
    with pytest.raises(_Hint, match="Did you mean 'orders-db'"):
        core.database("ordrs-db")
