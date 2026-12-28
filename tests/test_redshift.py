"""
redshift: acme's warehouses read from the fakes, and the pure analysis on its own.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

import fake_redshift
from aws_analyzer._kit.errors import _Hint
from aws_analyzer.redshift import (
    HourUse, QueryUse, RedshiftAnalyzer, UsageLimit, Warehouse, WarehouseFacts, parse_warehouse_ref, sql_questions,
    warehouse_findings, warehouse_overview,
)
from aws_analyzer.redshift.analysis.parsing import parse_role
from aws_analyzer.redshift.prices import REDSHIFT_PRICES

NOW = datetime(2026, 12, 23, 15, 30, tzinfo=timezone.utc)


@pytest.fixture
def world():
    return fake_redshift.acme()


@pytest.fixture
def core(world):
    return RedshiftAnalyzer(region="us-east-1", clients=fake_redshift.clients(world))


def _cluster(**more) -> Warehouse:
    settings = {"status": "available", "availability": "Available", "node_type": "rg.xlarge", "nodes": 2,
                "snapshot_days": 7, "capacity_mb": 1024 * 1024, **more}
    return Warehouse("cluster", "dw", "arn", "us-east-1", **settings)


def _facts(warehouse: Warehouse, *, hours: int = 48, **use) -> WarehouseFacts:
    points = [HourUse(NOW - timedelta(hours=ago), **use) for ago in reversed(range(hours))]
    return WarehouseFacts(warehouse, hours=points)


def _said(facts: WarehouseFacts) -> str:
    return "\n".join(message for _, message in warehouse_findings(facts, REDSHIFT_PRICES))


@pytest.mark.parametrize(("text", "kind", "name"), [
    ("cluster/orders-dw", "cluster", "orders-dw"),
    ("serverless/analytics", "serverless", "analytics"),
    ("orders-dw", "", "orders-dw"),
    ("arn:aws:redshift:us-east-1:123456789012:cluster:orders-dw", "cluster", "orders-dw"),
    ("arn:aws:redshift-serverless:us-east-1:123456789012:workgroup/8c85-06eb", "serverless", "8c85-06eb"),
    ("jdbc:redshift://orders-dw.c1x2.us-east-1.redshift.amazonaws.com:5439/dev", "cluster", "orders-dw"),
    ("analytics.123456789012.us-east-1.redshift-serverless.amazonaws.com", "serverless", "analytics"),
])
def test_a_warehouse_is_named_in_any_way_people_have_it(text, kind, name):
    ref = parse_warehouse_ref(text)
    assert (ref.kind, ref.name) == (kind, name)


@pytest.mark.parametrize("text", ["", "/", "table/orders"])
def test_text_that_names_no_warehouse_is_refused(text):
    with pytest.raises(ValueError, match="cluster/<name>"):
        parse_warehouse_ref(text)


def test_every_warehouse_and_how_it_stands(core):
    region = core.warehouses()
    core.add_usage(region.warehouses)
    stands = {facts.warehouse.ref: warehouse_overview(facts, core.prices).standing for facts in region.warehouses}
    assert region.errors == {}
    assert {ref: (each.label, each.tone) for ref, each in stands.items()} == {
        "cluster/orders-dw": ("Queries wait", "warn"), "cluster/legacy-dw": ("Nearly full", "warn"),
        "cluster/ml-sandbox": ("Not used", "warn"), "cluster/bi-reports": ("Healthy", "ok"),
        "cluster/finance-archive": ("Paused", "idle"), "serverless/analytics": ("Worth fixing", "warn"),
        "serverless/adhoc": ("Queries off", "bad"), "serverless/dev": ("Not used", "idle"),
    }


def test_the_names_alone(core):
    names = [(ref.kind, ref.name) for ref in core.warehouse_names()]
    assert ("cluster", "orders-dw") in names and ("serverless", "dev") in names and len(names) == 8


def test_one_cluster_with_its_events_and_advice(core):
    facts = core.warehouse("orders-dw")
    overview = warehouse_overview(facts, core.prices)
    assert facts.errors == {} and facts.warehouse.log_exports == ["connectionlog", "userlog"]
    assert facts.events[0].time > facts.events[-1].time and sum(event.is_error for event in facts.events) == 1
    assert facts.advice[0].commands == ["ALTER TABLE public.orders_items ALTER SORTKEY (ordered_at);"]
    assert overview.numbers.waiting == pytest.approx(0.34)
    assert overview.cost[0].monthly == pytest.approx(4 * 1.086 * 730)
    assert facts.queries.lengths["short"] > facts.queries.lengths["long"] > 0


def test_one_workgroup_by_its_arn(core, world):
    arn = next(each["workgroupArn"] for each in world.workgroups if each["workgroupName"] == "analytics")
    facts = core.warehouse(arn)
    overview = warehouse_overview(facts, core.prices)
    assert facts.warehouse.ref == "serverless/analytics" and facts.warehouse.roles == ["redshift-loads"]
    assert overview.numbers.rpu_hours > 100 and overview.cost[0].label == "Compute"
    assert facts.queries.failed / (facts.queries.failed + facts.queries.succeeded) == pytest.approx(0.12)
    assert not core.client.calls, "a workgroup needs none of the clusters' calls"


def test_a_warehouse_that_isnt_there(core):
    with pytest.raises(_Hint, match="no Redshift cluster called nope in us-east-1"):
        core.warehouse("cluster/nope")
    with pytest.raises(_Hint, match="cluster or workgroup called nope"):
        core.warehouse("nope")


def test_what_cant_be_read_is_noted_and_the_rest_still_comes(core):
    core.client.denied = {"describe_clusters"}
    core._serverless().denied = {"list_usage_limits"}
    region = core.warehouses()
    assert set(region.errors) == {"clusters", "limits"} and len(region.warehouses) == 3
    analytics = region.warehouses[0]
    assert "caps what it can spend" not in _said(analytics), "a limit it couldn't read may be there"


def test_a_clusters_page_without_its_extras(core):
    core.client.denied = {"describe_events", "list_recommendations", "describe_logging_status"}
    core._cloudwatch().denied = {"get_metric_data"}
    facts = core.warehouse("cluster/orders-dw")
    overview = warehouse_overview(facts, core.prices)
    assert set(facts.errors) == {"events", "advice", "logging", "usage"}
    assert overview.standing.headline == "It's up" and core.metrics_read == 0
    assert "audit log" not in _said(facts) and "It keeps an audit log" not in overview.passing


def test_a_paused_cluster_says_its_cost_isnt_known_and_how_to_resume_it():
    paused = _facts(_cluster(status="paused", availability="Unavailable", node_type="ra3.large"), hours=0)
    overview = warehouse_overview(paused, REDSHIFT_PRICES)
    assert (overview.standing.label, overview.numbers.monthly) == ("Paused", None)
    [(level, said)] = overview.findings
    assert level == "info" and "aws redshift resume-cluster --cluster-identifier" in said


@pytest.mark.parametrize(("settings", "label", "tone"), [
    ({"status": "storage-full"}, "Full", "bad"),
    ({"status": "hardware-failure"}, "Down", "bad"),
    ({"availability": "Unavailable"}, "Down", "bad"),
    ({"status": "resizing", "availability": "Unavailable"}, "Resizing", "warn"),
    ({"availability": "Maintenance"}, "In maintenance", "warn"),
    ({"status": "available, resize-cleanup"}, "Healthy", "ok"),
])
def test_a_clusters_status_in_words(settings, label, tone):
    facts = _facts(_cluster(**settings), cpu=20.0, connections=3)
    stands = warehouse_overview(facts, REDSHIFT_PRICES).standing
    assert (stands.label, stands.tone) == (label, tone)


def test_reserved_nodes_save_nothing_when_paused():
    facts = _facts(_cluster(), connections=0)
    assert "pause-cluster" in _said(facts)
    facts.reserved_nodes = 2
    assert "pause-cluster" not in _said(facts)
    assert "costs" not in warehouse_overview(facts, REDSHIFT_PRICES).standing.headline


def test_too_few_hours_say_nothing_about_being_idle():
    assert warehouse_overview(_facts(_cluster(), hours=5, connections=0), REDSHIFT_PRICES).numbers.idle is None


def test_a_cluster_in_two_zones_pays_for_both():
    one, two = _facts(_cluster()), _facts(_cluster(is_multi_az=True))
    monthly = [warehouse_overview(facts, REDSHIFT_PRICES).numbers.monthly for facts in (one, two)]
    assert monthly[1] == pytest.approx(2 * monthly[0])


def test_a_node_type_without_a_price_has_no_cost():
    assert warehouse_overview(_facts(_cluster(node_type="zz9.large")), REDSHIFT_PRICES).numbers.monthly is None


def test_a_full_disk_names_a_size_the_cluster_can_go_to():
    said = _said(_facts(_cluster(resize_options=[1, 4, 8]), disk=93.0, connections=2))
    assert "--number-of-nodes 4" in said
    retired = _said(_facts(_cluster(node_type="dc2.large"), disk=93.0, connections=2))
    assert "resize-cluster" not in retired and "a type AWS has retired" in retired


@pytest.mark.parametrize(("used", "action", "says"), [
    (10, "deactivate", ""), (85, "deactivate", "close to turning its queries off"),
    (100, "deactivate", "queries are turned off"), (120, "log", "The limit only tells you"),
])
def test_a_usage_limit_as_it_fills_up(used, action, says):
    limit = UsageLimit("id-1", 100, "daily", action, used=used)
    group = Warehouse("serverless", "wg", "arn", "us-east-1", "AVAILABLE", base_rpus=8, max_rpus=16, limits=[limit])
    said = _said(WarehouseFacts(group))
    assert says in said if says else "limit" not in said


def test_a_few_failed_queries_arent_a_finding():
    group = Warehouse("serverless", "wg", "arn", "us-east-1", "AVAILABLE", base_rpus=8, max_rpus=16, log_exports=["userlog"])
    facts = WarehouseFacts(group, queries=QueryUse(succeeded=10, failed=3))
    assert _said(facts) == ""


def test_the_sql_to_copy_only_reads(core):
    for ref in ("cluster/orders-dw", "serverless/dev"):
        questions = sql_questions(core.warehouse(ref).warehouse, core.prices)
        assert all(each.sql.startswith("select ") and each.sql.count(";") == 1 for each in questions)
    assert "sys_serverless_usage" in questions[-1].sql and "0.375" in questions[-1].sql


@pytest.mark.parametrize("text", ["arn:aws:iam::1:role/loads",
                                  "IamRole(applyStatus=in-sync, iamRoleArn=arn:aws:iam::1:role/loads)"])
def test_a_namespaces_role_by_name(text):
    assert parse_role(text) == "loads"


def test_nothing_it_calls_changes_anything(core):
    core.warehouse("cluster/orders-dw")
    core.warehouses()
    called = {name for client in (core.client, core._serverless(), core._cloudwatch()) for name, _ in client.calls}
    assert all(name.startswith(("describe_", "list_", "get_")) for name in called)


def test_a_warehouse_in_another_case_is_found_and_a_typo_gets_the_closest(core):
    assert core.warehouse("Cluster/ORDERS-DW").warehouse.name == "orders-dw"
    with pytest.raises(_Hint, match="Did you mean 'orders-dw'"):
        core.warehouse("ordrs-dw")
