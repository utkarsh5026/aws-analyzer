"""
The Redshift pages' routes over acme's warehouses: the list in two steps and one warehouse's page.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import fake_redshift
from aws_analyzer.redshift import RedshiftAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import PagesOnlyView
from aws_analyzer.server.resources import redshift_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "redshift-test-token"


@pytest.fixture
def core():
    return RedshiftAnalyzer(region="us-east-1", clients=fake_redshift.clients(fake_redshift.acme()))


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region="us-east-1"), views={"redshift": PagesOnlyView(core)})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_redshift"), headers={TOKEN_HEADER: TOKEN})


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/redshift/{path}", params=params)


def _by_ref(listing: dict) -> dict:
    return {warehouse["ref"]: warehouse for warehouse in listing["warehouses"]}


def test_the_list_comes_first_and_the_numbers_after(client):
    first = _get(client, "warehouses").json()
    assert first["steps"] == ["list"] and first["metrics_read"] == 0 and first["notes"] == []
    assert all(warehouse["waiting"] is None for warehouse in first["warehouses"])
    whole = _get(client, "warehouses", step="usage").json()
    assert whole["steps"] == ["list", "usage"] and whole["read_at"] == first["read_at"] and whole["read_cost"] > 0
    orders = _by_ref(whole)["cluster/orders-dw"]
    assert (orders["status"], orders["size"]) == ("Queries wait", "4 × ra3.xlplus")
    assert orders["monthly_cost"] > 3000 and orders["findings"][0]["level"] == "warn"


def test_the_list_ranks_whats_off_first(client):
    listing = _get(client, "warehouses", step="usage").json()
    ranked = sorted(listing["warehouses"], key=lambda warehouse: warehouse["rank"], reverse=True)
    assert [each["name"] for each in ranked[:2]] == ["adhoc", "orders-dw"]


def test_a_list_step_there_isnt(client):
    assert _get(client, "warehouses", step="nope").status_code == 400


def test_what_the_list_couldnt_read_is_a_note_with_its_permission(client, core):
    core._serverless().denied = {"list_workgroups"}
    listing = _get(client, "warehouses").json()
    assert "redshift-serverless:ListWorkgroups" in listing["notes"][0]["message"]
    assert {each["kind"] for each in listing["warehouses"]} == {"cluster"}


def test_a_clusters_page(client):
    page = _get(client, "warehouse", ref="cluster/orders-dw").json()
    assert page["verdict"]["label"] == "Queries wait" and page["days"] == 7 and len(page["hours"]) > 24
    waiting = page["stages"][0]
    assert (waiting["key"], waiting["label"]) == ("QueryWaiting", "Waiting in line")
    assert waiting["share"] == pytest.approx(0.34) and sum(part["share"] for part in page["stages"]) == pytest.approx(1)
    assert [part["key"] for part in page["lengths"]] == ["short", "medium", "long"]
    assert page["advice"] and page["events"][0]["message"] and page["questions"][0]["sql"].startswith("select")
    assert "Spectrum" in page["cost_note"] and page["notes"] == []


def test_a_workgroups_page(client):
    page = _get(client, "warehouse", ref="serverless/adhoc", days=2).json()
    assert page["days"] == 2 and page["warehouse"]["limits"][0]["used"] == 200
    assert page["verdict"]["tone"] == "bad" and page["events"] == [] and page["numbers"]["cpu_peak"] is None


def test_a_page_is_kept_until_its_refreshed(client, core):
    _get(client, "warehouse", ref="cluster/orders-dw")
    read = core.metrics_read
    _get(client, "warehouse", ref="cluster/orders-dw")
    assert core.metrics_read == read
    _get(client, "warehouse", ref="cluster/orders-dw", refresh=True)
    assert core.metrics_read == 2 * read


@pytest.mark.parametrize(("params", "status"), [
    ({"ref": "cluster/nope"}, 404), ({"ref": "table/orders"}, 400), ({"ref": "cluster/orders-dw", "days": 90}, 400),
])
def test_a_page_that_cant_be_read_says_why(client, params, status):
    answer = _get(client, "warehouse", **params)
    assert answer.status_code == status and answer.json()["message"]


def test_a_refusal_names_the_permission(client, core):
    core.client.denied = {"describe_clusters"}
    answer = _get(client, "warehouse", ref="cluster/orders-dw")
    assert answer.status_code == 502 and "AccessDenied" in answer.json()["message"]


def test_what_the_page_couldnt_read_is_a_note(client, core):
    core.client.denied = {"list_recommendations"}
    page = _get(client, "warehouse", ref="cluster/orders-dw").json()
    assert page["notes"] == ["The Advisor's suggestions couldn't be read "
                             "(AccessDeniedException; needs redshift:ListRecommendations)."]


def test_every_warehouse_can_be_searched(core):
    found = {each.name: each for each in redshift_resources(core)}
    assert found["orders-dw"].arguments == {"name": "cluster/orders-dw"}
    assert found["analytics"].arguments == {"name": "serverless/analytics"}


def test_the_routes_need_the_token(client):
    assert client.get("/api/redshift/warehouses", headers={TOKEN_HEADER: "wrong"}).status_code == 403


def test_a_warehouses_page_answers_what_someone_asks_next(client):
    page = _get(client, "warehouse", ref="cluster/orders-dw").json()
    assert [answer["question"] for answer in page["answers"]] == ["Why do queries wait?", "Is it serious?"]
    idle = _get(client, "warehouse", ref="cluster/ml-sandbox").json()
    assert [answer["question"] for answer in idle["answers"]] == ["Why does it cost this?", "Is it safe to pause?"]
