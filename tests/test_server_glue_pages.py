"""
The Glue pages' routes over acme's jobs: the list in two steps, a job's page over a window, one run and its log.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import fake_glue
from aws_analyzer.glue import GlueAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import PagesOnlyView
from aws_analyzer.server.resources import glue_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "glue-test-token"


@pytest.fixture
def core():
    return GlueAnalyzer(region="us-east-1", clients=fake_glue.clients(fake_glue.acme()))


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region="us-east-1"), views={"glue": PagesOnlyView(core)})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_glue"), headers={TOKEN_HEADER: TOKEN})


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/glue/{path}", params=params)


def test_the_list_comes_first_and_the_runs_after(client):
    first = _get(client, "jobs").json()
    assert first["steps"] == ["list"] and len(first["jobs"]) == 8 and first["notes"] == []
    assert all(job["monthly"] is None and not job["recent"] for job in first["jobs"])
    whole = _get(client, "jobs", step="runs").json()
    assert whole["steps"] == ["list", "runs"] and whole["read_at"] == first["read_at"]
    worst = max(whole["jobs"], key=lambda job: job["rank"])
    assert (worst["name"], worst["status"], worst["failed"]) == (fake_glue.ORDERS, "Failing", 8)
    assert worst["starts"] == "every day at 02:15 UTC"
    assert worst["recent"][-1]["tone"] == "bad" and worst["recent"][0]["tone"] == "ok"


def test_a_jobs_page(client):
    page = _get(client, "job", name=fake_glue.ORDERS).json()
    assert page["verdict"]["tone"] == "bad" and page["numbers"]["runs"] == len(page["runs"]) == 11
    [cause] = page["causes"]
    assert (cause["kind"], cause["runs"], cause["line"], cause["is_now"]) == ("column", 8, 41, True)
    assert cause["newest"]["id"] == page["runs"][0]["id"]
    assert page["triggers"][0]["status"] == "On" and page["job"]["argument_names"]
    longer = _get(client, "job", name=fake_glue.ORDERS, since="30d").json()
    assert longer["numbers"]["runs"] > 11


def test_a_runs_page_and_its_log(client):
    run = _get(client, "job", name=fake_glue.ORDERS).json()["runs"][0]["id"]
    page = _get(client, "run", job=fake_glue.ORDERS, run=run).json()
    assert page["line"] == 41 and page["before"]["tone"] == "ok" and len(page["attempts"]) == 2
    assert page["said"].startswith("AnalysisException")
    log = _get(client, "run-log", job=fake_glue.ORDERS, run=run).json()
    levels = {line["text"]: line["level"] for line in log["lines"]}
    assert levels["SparkContext: Invoking stop() from shutdown hook"] == "info"
    assert levels["Traceback (most recent call last):"] == "error" and levels["    main()"] == ""
    telling = [line["text"] for line in log["lines"] if line["is_telling"]]
    assert telling[0].startswith("Traceback") and "discount_code" in telling[-1]
    output = next(stream for stream in log["streams"] if stream["label"] == "Output")
    other = _get(client, "run-log", job=fake_glue.ORDERS, run=run, stream=output["key"]).json()
    assert other["group"] == "/aws-glue/jobs/output" and not any(line["is_telling"] for line in other["lines"])


def test_a_measured_run_brings_its_metrics(client):
    run = _get(client, "job", name=fake_glue.DEDUPE).json()["runs"][0]["id"]
    page = _get(client, "run", job=fake_glue.DEDUPE, run=run).json()
    assert page["use"] == {"needed": 11, "had": 39} and len(page["points"]) > 10


def test_no_value_of_an_argument_leaves_the_server(client):
    answers = [_get(client, "jobs", step="runs").text, _get(client, "job", name=fake_glue.FINANCE).text]
    assert all(fake_glue.SECRET_VALUE not in answer for answer in answers)
    assert "--ledger_db_password" in answers[1]


@pytest.mark.parametrize(("path", "params", "status"), [
    ("jobs", {"step": "nope"}, 400),
    ("job", {"name": "nope"}, 404),
    ("job", {"name": fake_glue.ORDERS, "since": "2030-01-01"}, 400),
    ("job", {"name": fake_glue.ORDERS, "since": "soon"}, 400),
    ("run", {"job": fake_glue.ORDERS, "run": "jr_nope"}, 404),
])
def test_what_cant_be_read_is_said_in_words(client, path, params, status):
    answer = _get(client, path, **params)
    assert answer.status_code == status and answer.json()["message"]


def test_a_refused_part_is_a_note_and_a_refused_job_an_error(core, client):
    core.client.denied.add("get_triggers")
    [note] = _get(client, "jobs").json()["notes"]
    assert "glue:GetTriggers" in note["message"]
    core.client.denied.add("get_job")
    assert _get(client, "job", name=fake_glue.ORDERS).status_code == 502


def test_jobs_are_found_by_the_search(core):
    found = {resource.name: resource for resource in glue_resources(core)}
    assert found[fake_glue.ORDERS].command == "job" and found[fake_glue.ORDERS].arguments == {"name": fake_glue.ORDERS}


def test_nim_answers_for_a_failing_job_only(client):
    page = _get(client, "job", name=fake_glue.ORDERS).json()
    assert [answer["question"] for answer in page["answers"]] == ["Why is it failing?", "Is it serious?"]
    works = next(job["name"] for job in _get(client, "jobs", step="runs").json()["jobs"] if job["tone"] != "bad")
    assert _get(client, "job", name=works).json()["answers"] == []
