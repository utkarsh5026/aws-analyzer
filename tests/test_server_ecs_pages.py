"""
The ECS pages' routes over acme's two clusters: the services in two steps, one service's page and a task's last lines.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import fake_ecs
from aws_analyzer.ecs import ECSAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import PagesOnlyView
from aws_analyzer.server.resources import ecs_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "ecs-test-token"


@pytest.fixture
def core():
    return ECSAnalyzer(region="us-east-1", clients=fake_ecs.clients(fake_ecs.acme()))


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region="us-east-1"), views={"ecs": PagesOnlyView(core)})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_ecs"), headers={TOKEN_HEADER: TOKEN})


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/ecs/{path}", params=params)


def _by_ref(listing: dict) -> dict:
    return {service["ref"]: service for service in listing["services"]}


def test_the_list_comes_first_and_the_usage_after(client):
    first = _get(client, "services").json()
    assert first["steps"] == ["list"] and first["metrics_read"] == 0 and first["notes"] == []
    assert all(service["memory_peak"] is None for service in first["services"])
    whole = _get(client, "services", step="usage").json()
    assert whole["steps"] == ["list", "usage"] and whole["read_at"] == first["read_at"] and whole["read_cost"] > 0
    checkout = _by_ref(whole)["prod/checkout-api"]
    assert (checkout["status"], checkout["running"], checkout["desired"]) == ("Short of tasks", 2, 4)
    assert checkout["memory_peak"] >= 90 and checkout["failed"] == 6


def test_the_list_ranks_whats_down_first_and_failed_jobs_before_the_rest(client):
    listing = _get(client, "services").json()
    worst = max(listing["services"], key=lambda service: service["rank"])
    assert worst["ref"] == "prod/search-indexer" and worst["status"] == "Down"
    assert [task["title"] for task in listing["lone_tasks"]] == ["Crashed (exit code 1)", "Running", "Finished"]


def test_a_services_page(client):
    page = _get(client, "service", ref="prod/checkout-api").json()
    assert page["verdict"]["tone"] == "bad" and page["days"] == 7
    assert page["numbers"]["failed"] == 6 and len(page["usage"]) > 24
    newest, before = page["deployments"]
    assert (newest["status"], newest["is_newest"], before["status"]) == ("Rolling out", True, "Being replaced")
    assert page["service"]["log_groups"] == ["/ecs/checkout-api"] and page["findings"][0]["level"] == "warn"
    dead = next(task for task in page["tasks"] if task["is_stopped"])
    log = _get(client, "task-log", cluster="prod", task=dead["id"]).json()
    assert log["group"] == "/ecs/checkout-api"
    said = {line["text"]: line["level"] for line in log["lines"]}
    assert said["serving"] == "info" and said["GC overhead: 71% of the last 10 s"] == "warn"


def test_a_version_with_no_task_up_isnt_called_running(client):
    page = _get(client, "service", ref="prod/search-indexer").json()
    assert (page["deployments"][0]["status"], page["deployments"][0]["tone"]) == ("Short of tasks", "bad")
    assert page["numbers"]["monthly"] is None and "your own instances" in page["cost_note"]


def test_a_value_of_an_environment_variable_never_leaves_the_server(client):
    page = _get(client, "service", ref="prod/email-sender")
    assert "SMTP_PASSWORD" in page.json()["containers"][0]["env_names"]
    assert "never-shown-anywhere" not in page.text
    assert "never-shown-anywhere" not in _get(client, "services").text


def test_what_cant_be_read_is_said(client, core):
    core.client.denied.add("list_tasks")
    listing = _get(client, "services", refresh=True).json()
    assert len(listing["services"]) == 7 and "ecs:ListTasks" in listing["notes"][0]["message"]
    page = _get(client, "service", ref="prod/checkout-api", refresh=True).json()
    assert any("ecs:ListTasks" in note for note in page["notes"])
    core.client.denied.add("list_clusters")
    assert _get(client, "services", refresh=True).status_code == 502


def test_requests_that_make_no_sense(client):
    assert _get(client, "services", step="everything").status_code == 400
    assert _get(client, "service", ref="prod/checkout-api", days=90).status_code == 400
    assert _get(client, "service", ref="prod/nothing-here").status_code == 404
    assert _get(client, "task-log", cluster="prod", task="0" * 32).status_code == 404


def test_the_search_finds_services_by_cluster_and_name(core):
    names = [resource.arguments["name"] for resource in ecs_resources(core)]
    assert "prod/checkout-api" in names and "staging/checkout-api" in names


def test_nim_answers_for_a_failing_service_only(client):
    page = _get(client, "service", ref="prod/checkout-api").json()
    assert [answer["question"] for answer in page["answers"]] == ["Why is it failing?", "Is it serious?"]
    assert _get(client, "service", ref="prod/storefront-web").json()["answers"] == []
