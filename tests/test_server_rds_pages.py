"""
The RDS pages' routes over acme's databases: the list in two steps, one database's page and the load behind it.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import fake_rds
from aws_analyzer.rds import RDSAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import PagesOnlyView
from aws_analyzer.server.resources import rds_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "rds-test-token"


@pytest.fixture
def core():
    return RDSAnalyzer(region="us-east-1", clients=fake_rds.clients(fake_rds.acme()))


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region="us-east-1"), views={"rds": PagesOnlyView(core)})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_rds"), headers={TOKEN_HEADER: TOKEN})


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/rds/{path}", params=params)


def _by_ref(listing: dict) -> dict:
    return {database["ref"]: database for database in listing["databases"]}


def test_the_list_comes_first_and_the_numbers_after(client):
    first = _get(client, "databases").json()
    assert first["steps"] == ["list"] and first["metrics_read"] == 0 and first["notes"] == []
    assert all(database["closest"] is None for database in first["databases"])
    whole = _get(client, "databases", step="usage").json()
    assert whole["steps"] == ["list", "usage"] and whole["read_at"] == first["read_at"] and whole["read_cost"] > 0
    orders = _by_ref(whole)["instance/orders-db"]
    assert (orders["status"], orders["size"], orders["engine"]) == ("Filling up", "db.m7g.large", "PostgreSQL")
    assert orders["closest"]["key"] == "storage" and orders["findings"][0]["level"] == "warn"


def test_a_list_step_there_isnt(client):
    assert _get(client, "databases", step="nope").status_code == 400


def test_what_the_list_couldnt_read_is_a_note_with_its_permission(client, core):
    core.client.denied = {"describe_db_clusters"}
    listing = _get(client, "databases").json()
    assert "rds:DescribeDBClusters" in listing["notes"][0]["message"]
    assert {each["kind"] for each in listing["databases"]} == {"instance"}


def test_an_instances_page(client):
    page = _get(client, "database", ref="instance/orders-db").json()
    assert page["verdict"]["label"] == "Filling up" and page["days"] == 7 and page["notes"] == []
    assert [limit["key"] for limit in page["limits"]] == ["storage", "connections", "memory", "cpu", "speed"]
    [member] = page["members"]
    assert len(member["hours"]) > 24 and member["load_days"] == 7 and member["most_iops"] == 3000
    assert page["database"]["log_groups"] == ["/aws/rds/instance/orders-db/postgresql"]
    assert page["events"] and page["questions"][0]["sql"] and {part["label"] for part in page["cost"]} >= {"Storage"}


def test_a_clusters_page_has_each_of_its_instances(client):
    page = _get(client, "database", ref="cluster/checkout", days=2).json()
    assert page["days"] == 2 and [member["is_writer"] for member in page["members"]] == [True, False]
    assert page["database"]["reader_endpoint"] and page["verdict"]["tone"] == "ok"


def test_a_serverless_cluster_says_its_ceiling(client):
    page = _get(client, "database", ref="cluster/search-api").json()
    assert page["database"]["most_acus"] == 8 and page["members"][0]["hours"][0]["acus"] is not None


def test_the_statements_that_keep_it_busy(client):
    load = _get(client, "load", ref="instance/orders-db").json()
    first = load["queries"][0]
    assert load["member"] == "orders-db" and first["share"] == max(query["share"] for query in load["queries"])
    assert first["waits"][0]["says"] == "Reading or writing the disk" and first["ms_per_call"] > 0
    history = load["history"]
    assert len(first["over_time"]) == len(history["times"]) == len(history["waits"][0]["values"])
    assert history["waits"][0]["says"] == "Reading or writing the disk" and history["peak"]["load"] > load["vcpus"]
    assert not load["notes"] and first["help"]["explain"].startswith("EXPLAIN SELECT")


def test_a_page_is_kept_until_its_refreshed(client, core):
    _get(client, "database", ref="instance/orders-db")
    read = core.metrics_read
    _get(client, "database", ref="instance/orders-db")
    assert core.metrics_read == read
    _get(client, "database", ref="instance/orders-db", refresh=True)
    assert core.metrics_read == 2 * read


@pytest.mark.parametrize(("path", "params", "status"), [
    ("database", {"ref": "instance/nope"}, 404), ("database", {"ref": "table/orders"}, 400),
    ("database", {"ref": "instance/orders-db", "days": 90}, 400), ("load", {"ref": "instance/legacy-crm"}, 404),
    ("load", {"ref": "instance/orders-db", "member": "nope"}, 404),
    ("load", {"ref": "instance/orders-db", "since": "42d"}, 400),
])
def test_what_cant_be_read_says_why(client, path, params, status):
    answer = _get(client, path, **params)
    assert answer.status_code == status and answer.json()["message"]


def test_a_refusal_names_the_permission(client, core):
    core.client.denied = {"describe_db_instances"}
    answer = _get(client, "database", ref="instance/orders-db")
    assert answer.status_code == 502 and "AccessDenied" in answer.json()["message"]


def test_what_the_page_couldnt_read_is_a_note(client, core):
    core.client.denied = {"describe_events"}
    page = _get(client, "database", ref="instance/orders-db").json()
    assert page["notes"] == ["Its events couldn't be read (AccessDeniedException; needs rds:DescribeEvents)."]


def test_no_fix_cuts_its_command(client):
    refs = _by_ref(_get(client, "databases").json())
    findings = [finding for ref in refs for finding in _get(client, "database", ref=ref).json()["findings"]]
    prose = [part.get("text", "") for finding in findings for point in finding["points"] for part in point
             if "text" in part]
    assert any(action["cli"] for finding in findings for action in finding["actions"])
    assert not [text for text in prose if "--" in text or "Capacity=" in text]


def test_every_database_can_be_searched(core):
    found = {each.name: each for each in rds_resources(core)}
    assert found["orders-db"].arguments == {"name": "instance/orders-db"}
    assert found["checkout"].arguments == {"name": "cluster/checkout"}


def test_the_routes_need_the_token(client):
    assert client.get("/api/rds/databases", headers={TOKEN_HEADER: "wrong"}).status_code == 403


def test_a_databases_page_answers_what_someone_asks_next(client):
    page = _get(client, "database", ref="instance/orders-db").json()
    assert [answer["question"] for answer in page["answers"]] == [
        "Why is its disk filling?", "Is it serious?", "Will fixing it interrupt anyone?"]
    assert _get(client, "database", ref="instance/reports-db").json()["answers"] == []
