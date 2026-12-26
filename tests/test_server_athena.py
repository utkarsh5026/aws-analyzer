"""
Athena and the Glue Data Catalog's pages as data (src/aws_analyzer/server/athena_*.py over the pure athena/analysis/
listing, region and table_story), on fake_athena's workgroups, week of queries, tables and crawlers: the region read
once for every tab, a query whole, a table's page, a query priced without running it, and problems said in words.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fake_athena import query_id, scene, seed_buckets
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.athena import AthenaAnalyzer, AthenaView
from aws_analyzer.athena.analysis.listing import crawler_status, schedule_words, table_status
from aws_analyzer.athena.analysis.region import (
    failure_causes, failure_title, named, passing_checks, region_verdict, tab_verdicts,
)
from aws_analyzer.athena.models import Catalog, Crawler, Overview, Query, QueryHistory, Table
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.attention import check_for
from aws_analyzer.server.resources import athena_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
NOW = datetime.now(timezone.utc)
HEADERS = {TOKEN_HEADER: TOKEN}


@pytest.fixture
def fakes():
    with mock_aws():
        seed_buckets(NOW)
        yield scene(NOW)


@pytest.fixture
def core(fakes):
    athena, glue = fakes
    return AthenaAnalyzer(region="us-east-1", clients={"athena": athena, "glue": glue})


@pytest.fixture
def client(core):
    view = AthenaView(core, mode="html", progress="off")
    with TestClient(create_app(ReportRunner(Settings(region="us-east-1"), views={"athena": view}), TOKEN)) as made:
        yield made


def _read(client: TestClient, part: str, **params: object) -> dict:
    answer = client.get(f"/api/athena/{part}", params=params, headers=HEADERS)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _by_name(lines: list[dict]) -> dict[str, dict]:
    return {line["name"]: line for line in lines}


def test_the_region_opens_with_a_verdict_and_the_tab_that_shows_more(client):
    page = _read(client, "overview")
    assert page["verdict"]["tab"] == "failures" and page["verdict"]["tone"] == "bad"
    assert page["verdict"]["headline"] == "8 of 52 queries failed, 3 of them with 'table not found'."
    assert "return no rows" in page["verdict"]["detail"]
    assert page["totals"]["queries"] == 52 and page["totals"]["failed"] == 8
    assert page["totals"]["tables"] == 7 and page["totals"]["broken_tables"] == 3
    assert set(page["verdicts"]) == {"costs", "failures", "tables", "crawlers"}
    assert page["findings"][0]["level"] == "warn"


def test_the_days_add_up_to_the_bill_and_name_their_kinds(client):
    page = _read(client, "overview")
    assert sum(day["cost"] for day in page["daily"]) == pytest.approx(page["totals"]["cost"])
    assert sum(day["queries"] for day in page["daily"]) == page["totals"]["queries"]
    dearest = page["kinds"][0]
    assert sum(day["by_kind"][0] for day in page["daily"]) == pytest.approx(dearest["cost"])
    assert dearest["runs"] == 21 and dearest["tables"] == ["sales.events"]
    assert any("Partition sales.events" in step for step in dearest["steps"])


def test_each_failure_is_explained_and_names_its_queries(client):
    page = _read(client, "overview")
    causes = {cause["kind"]: cause for cause in page["causes"]}
    missing = causes["TABLE_NOT_FOUND"]
    assert missing["title"] == "Table not found" and missing["count"] == len(missing["queries"]) == 3
    failed = {query["id"] for query in page["queries"] if query["failure"]}
    assert failed == {each for cause in page["causes"] for each in cause["queries"]}


def test_tables_and_crawlers_say_how_they_stand_the_problems_first(client):
    page = _read(client, "overview")
    tables = _by_name(page["tables"])
    assert [table["tone"] for table in page["tables"][:3]] == ["bad"] * 3
    assert tables["marketing.campaigns"]["status"] == "Bucket gone"
    assert tables["sales.clicks"]["status"] == "No partitions"
    assert tables["sales.events"]["status"] == "Read in full"
    crawlers = _by_name(page["crawlers"])
    assert crawlers["events-crawler"]["status"] == "Last crawl failed" and crawlers["events-crawler"]["error"]
    assert crawlers["orders-crawler"]["status"] == "Healthy"


def test_the_region_is_read_once_until_asked_again(client, core, monkeypatch):
    _read(client, "overview")
    reads = []
    read = core.overview
    monkeypatch.setattr(core, "overview", lambda **kwargs: reads.append(kwargs) or read(**kwargs))
    _read(client, "overview")
    assert not reads
    _read(client, "overview", refresh="true")
    assert len(reads) == 1


def test_a_window_narrows_the_queries_and_a_backwards_one_is_refused(client):
    day_ago = (NOW - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    page = _read(client, "overview", since=day_ago)
    assert page["days"] == 1 and 0 < page["totals"]["queries"] < 52
    earlier = _read(client, "overview", since="7d", until=day_ago)
    assert page["totals"]["queries"] + earlier["totals"]["queries"] == 52
    refused = client.get("/api/athena/overview", params={"since": day_ago, "until": "2020-01-01"}, headers=HEADERS)
    assert refused.status_code == 400 and "before until=" in refused.json()["message"]


def test_what_cant_be_read_is_said_and_the_rest_still_shows(client, fakes):
    _, glue = fakes
    glue.denied.add("get_databases")
    page = _read(client, "overview")
    assert page["totals"]["queries"] == 52 and not page["tables"]
    assert any("glue:GetDatabases" in note for note in page["notes"])


def test_a_query_whole_with_why_it_failed_and_how_to_run_it(client):
    failed = next(query for query in _read(client, "overview")["queries"] if query["failure"])
    page = _read(client, f"query/{failed['id']}")
    assert page["error"] and page["findings"] and page["results"] is None
    assert "start_query_execution" in page["boto3"] and failed["sql"].split()[0] in page["sql"]


def test_a_query_or_table_that_isnt_there_is_said_in_words(client):
    gone = client.get(f"/api/athena/query/{query_id(99999)}", headers=HEADERS)
    assert gone.status_code == 404 and "45 days" in gone.json()["message"]
    missing = client.get("/api/athena/tables/sales.order", headers=HEADERS)
    assert missing.status_code == 404 and "sales.order" in missing.json()["message"]
    assert client.get("/api/athena/overview").status_code == 403


def test_a_table_s_page_says_what_reading_it_gives(client):
    clicks = _read(client, "tables/sales.clicks")
    assert clicks["verdict"]["tone"] == "bad" and "none of its partitions" in clicks["verdict"]["headline"]
    assert any("MSCK REPAIR TABLE" in snippet["sql"] for snippet in clicks["snippets"])
    orders = _read(client, "tables/sales.orders")
    assert orders["query_count"] == 15 and orders["table"]["partitions"] == 30
    assert [key["name"] for key in orders["table"]["keys"]] == ["dt"]
    assert "Its partitions are loaded" in orders["passing"]
    view = _read(client, "tables/sales.daily_revenue")
    assert view["table"]["is_view"] and "SELECT" in view["table"]["view_sql"].upper()


def test_a_query_is_priced_without_running_it(client, fakes, monkeypatch):
    athena, _ = fakes
    monkeypatch.setattr(athena, "start_query_execution", lambda **kwargs: pytest.fail("ran it"), raising=False)
    asked = {"sql": "SELECT * FROM orders", "database": "sales"}
    plan = client.post("/api/athena/plan", json=asked, headers=HEADERS).json()
    assert plan["tables"][0]["name"] == "sales.orders" and not plan["tables"][0]["is_filtered"]
    assert plan["verdict"]["tone"] == "warn" and plan["most_scanned"] > 0
    filtered = client.post("/api/athena/plan", json={**asked, "sql": "SELECT total FROM orders WHERE dt = '2026-01-01'"},
                           headers=HEADERS).json()
    assert filtered["tables"][0]["is_filtered"]


def test_tables_are_in_the_search_and_the_region_is_checked(core):
    found = athena_resources(core)
    assert {(each.kind, each.command) for each in found} == {("table", "table_info")}
    assert "sales.orders" in {each.name for each in found}
    assert check_for("athena")


def _overview(queries: list[Query]) -> Overview:
    history = QueryHistory(queries=queries, since=NOW - timedelta(days=7), until=NOW)
    return Overview(region="us-east-1", days=7, history=history, catalog=Catalog(region="us-east-1"))


def test_a_region_with_nothing_wrong_says_so():
    overview = _overview([Query(id="a", sql="SELECT 1", state="SUCCEEDED", submitted=NOW)])
    verdict = region_verdict(overview, [], [], NOW)
    assert verdict.tone in ("ok", "") and verdict.tab == ""
    assert tab_verdicts(overview, [], [], NOW)["failures"].headline == "No query failed."
    assert tab_verdicts(overview, [], [], NOW)["crawlers"].headline == "There are no crawlers here."
    assert passing_checks(overview, [], NOW) == ["Queries finish"]


def test_the_small_words():
    assert named(["a"]) == "a" and named(["a", "b"]) == "a and b" and named(list("abcde")) == "a, b and 3 more"
    assert failure_title("HIVE_BAD_DATA") == "Bad data" and failure_title("OTHER") == "Another error"
    assert failure_causes([]) == []
    assert table_status(Table(name="v", database="d", kind="VIRTUAL_VIEW"), []).label == "View"
    assert crawler_status(Crawler(name="c", last_status="FAILED", last_start=NOW), NOW).tone == "bad"
    assert schedule_words(Crawler(name="c")) == "on demand"


def test_each_tab_answers_what_someone_asks_next_in_the_pages_words(client):
    answers = _read(client, "overview")["answers"]
    asked = {tab: [answer["question"] for answer in said] for tab, said in answers.items()}
    assert asked["failures"] == ["Why do queries fail?", "Do I pay for the failed ones?"]
    assert asked["tables"] == ["Why do some tables return no rows?"] and asked["costs"] == ["How do I spend less?"]
    assert asked["overview"] == [*asked["failures"], *asked["tables"], *asked["costs"]]
    assert "in the Tables tab" in str(answers["failures"]) and "catalog()" not in str(answers)
