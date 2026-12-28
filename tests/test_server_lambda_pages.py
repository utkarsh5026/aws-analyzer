"""
A Lambda function's page as data (src/aws_analyzer/server/lambda_pages.py and its routes in app.py): what each
endpoint answers on moto's etl-nightly (test_lambda_functions' seeded functions), what it leaves out, and how each
kind of problem comes back.
"""

from __future__ import annotations

import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.causes import NEW, STOPPED, cause_cases
from aws_analyzer.lambda_functions.models import CodePackage, ErrorGroup, ErrorReport, Function
from aws_analyzer.server import lambda_pages
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from test_lambda_functions import CODE, REGION, RID, aws, lambda_clients, role, seeded  # noqa: F401

SRC = Path(__file__).resolve().parents[1] / "src"
TOKEN = "t0ken-for-tests"
BASE = "/api/lambda_functions/functions"


@pytest.fixture
def core(seeded):  # noqa: F811
    analyzer = LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})
    analyzer._download = lambda url, most: CODE
    return analyzer


@pytest.fixture
def client(core):
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"{BASE}/{path}", params=params, headers={TOKEN_HEADER: TOKEN})


def test_cause_cases_put_the_causes_still_failing_first():
    until = datetime(2026, 11, 28, 12, tzinfo=timezone.utc)
    since = until.replace(hour=0)
    old = ErrorGroup("KeyError", "KeyError: 'id'", 9, since, since.replace(hour=1), "KeyError: 'id'")
    fresh = ErrorGroup("Timeout", "Task timed out", 2, until.replace(hour=11), until, "Task timed out")
    report = ErrorReport(Function("etl"), "/aws/lambda/etl", since, until, groups=[old, fresh])
    cases = cause_cases(report)
    assert [case.group.kind for case in cases] == ["Timeout", "KeyError"]
    assert [case.state.state for case in cases] == [NEW, STOPPED]
    assert "Lambda stopped the run" in cases[0].advice.means


def test_the_function_page_holds_its_settings_wiring_numbers_cost_and_findings(client):
    answer = _get(client, "etl-nightly")
    assert answer.status_code == 200
    page = answer.json()
    assert page["function"]["name"] == "etl-nightly" and page["function"]["timeout"] == 900
    assert "raw" not in page["function"] and "code_location" not in page["function"]
    assert "hunter2" not in answer.text and page["function"]["env_names"] == ["DB_PASSWORD", "MODE"]
    assert page["runtime"]["runtime"] == "python3.9" and page["runtime"]["label"].startswith("python3.9")
    assert {trigger["kind"] for trigger in page["detail"]["triggers"]} == {"S3 bucket", "SQS queue"}
    assert page["metrics"]["invocations"] == 1000 and page["metrics"]["errors"] == 40
    assert page["monthly_cost"] and all(isinstance(value, float) for value in page["monthly_cost"].values())
    levels = [finding["level"] for finding in page["findings"]]
    assert levels == sorted(levels, key=lambda level: level != "warn") and "warn" in levels
    finding = page["findings"][0]
    assert finding["headline"] and all("text" in part or "call" in part or "money" in part
                                       for part in finding["headline"])
    assert page["read_at"].endswith("Z") and page["days"] == 30
    assert page["verdict"]["headline"] and page["verdict"]["tone"] in ("bad", "warn", "ok", "")
    assert isinstance(page["passing"], list) and "change" in page
    settings = page["settings"]
    assert settings["verdict"]["headline"] and settings["groups"]
    rows = [row for group in settings["groups"] for row in group["rows"]]
    assert all("means_parts" in row for row in rows)
    variables = next(row for row in rows if row["key"] == "variables")
    assert variables["meter"]["label"].endswith("of 4.0 KB") and 0 < variables["meter"]["share"] < 1
    assert "hunter2" not in variables["meter"]["label"]
    assert next(row for row in rows if row["key"] == "recursion")["value"] == "stopped"


def test_the_errors_page_holds_each_cause_its_lane_and_where_it_fails(client):
    page = _get(client, "etl-nightly/errors").json()
    assert page["errors_found"] == 1 and not page["truncated"]
    cause = page["causes"][0]
    assert cause["kind"] == "KeyError" and cause["count"] == 1 and len(cause["times"]) == 1
    assert cause["request_ids"] == [RID] and cause["state"] in (NEW, "still failing")
    assert cause["frame"] == {"path": "app.py", "line": 2, "function": "handler", "library": False}
    assert cause["means"] and cause["steps"] and cause["search"]
    chart = page["chart"]
    assert len(chart["lanes"]) == len(page["causes"]) and sum(chart["lanes"][0]) == 1
    assert len(chart["starts"]) == len(chart["lanes"][0]) and chart["period"] > 0
    assert page["verdict"]["tone"] == "bad" and page["verdict"]["headline"]
    assert page["newest"][0]["level"] == "error" and page["newest"][0]["request_id"] == RID
    assert page["metrics"]["errors"] == 40 and page["since"] < page["until"]
    assert isinstance(page["versions"], list) and isinstance(page["fates"], list)


def test_the_source_page_is_the_lines_around_one(client):
    page = _get(client, "etl-nightly/source", file="app.py", line=2, around=1).json()
    assert page["file"] == "app.py" and page["handler_file"] == "app.py" and page["total_lines"] == 2
    assert [line["number"] for line in page["lines"]] == [1, 2] and "customer_id" in page["lines"][1]["text"]


def test_problems_come_back_in_words(client):
    missing = _get(client, "no-such-function")
    assert missing.status_code == 404 and "no function no-such-function" in missing.json()["message"]
    secret = _get(client, "etl-nightly/source", file=".env")
    assert secret.status_code == 200 and secret.json()["lines"] == [] and "secrets file" in secret.json()["note"]
    assert "hunter2" not in secret.text
    wrong_file = _get(client, "etl-nightly/source", file="util.py")
    assert wrong_file.status_code == 400 and "utils.py" in wrong_file.json()["message"]
    bad_time = _get(client, "etl-nightly/errors", since="last tuesday")
    assert bad_time.status_code == 400 and "since=" in bad_time.json()["message"]
    too_many = _get(client, "etl-nightly/source", file="app.py", around=lambda_pages.MOST_SOURCE_AROUND + 1)
    assert too_many.status_code == 400 and "around=" in too_many.json()["message"]


def test_a_container_image_has_no_lines_and_says_why_without_a_404(client, core, monkeypatch):
    image = Function(name="etl-image", arn="arn:aws:lambda:us-east-1:123456789012:function:etl-image",
                     region=REGION, package_type="Image", image_uri="123.dkr.ecr/etl:1")
    monkeypatch.setattr(core, "code", lambda *args, **kwargs: CodePackage(image, note="It's a container image."))
    answer = _get(client, "etl-image/source", file="app.py", line=4)
    page = answer.json()
    assert answer.status_code == 200 and page["lines"] == [] and page["total_lines"] == 0
    assert page["note"] == "It's a container image." and page["file"] == "app.py" and page["line"] == 4


def test_the_pages_need_the_token(client):
    assert client.get(f"{BASE}/etl-nightly").status_code == 403


def test_the_server_loads_lambda_only_when_a_page_is_asked_for():
    code = "import sys, aws_analyzer.server.app; print('aws_analyzer.lambda_functions' in sys.modules)"
    environment = {**os.environ, "PYTHONPATH": str(SRC)}
    loaded = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True, env=environment)
    assert loaded.stdout.strip() == "False"


def test_the_function_page_says_how_it_is_wired_and_what_its_numbers_say(client):
    page = _get(client, "etl-nightly").json()
    wiring = page["wiring"]
    assert wiring["name"] == "etl-nightly" and "python3.9" in wiring["runs"]
    kinds = {node["kind"] for node in wiring["inputs"]}
    assert kinds == {"S3 bucket", "SQS queue"}
    assert all(node["arn"].startswith("arn:aws:") for node in wiring["inputs"])
    assert "Logs" in {node["kind"] for node in wiring["outputs"]}
    for node in wiring["inputs"]:
        assert (node["tone"] == "bad") == (f"{node['kind']} {node['name']}" in wiring["clashes"])
        assert bool(node["fix_parts"]) == bool(node["fix"])
    assert set(page["marks"]) == {"errors_level", "near_timeout", "caller_gives_up", "is_public"}


def test_the_performance_page_holds_every_run_and_what_the_what_if_works_from(client):
    page = _get(client, "etl-nightly/performance", since="7d").json()
    assert page["window"] and page["timeout_s"] == 900 and page["stats"]["runs"] == len(page["runs"])
    run = page["runs"][0]
    assert set(run) >= {"request_id", "time", "duration_ms", "billed_ms", "used_mb", "cold", "status"}
    assert run["status"] in ("ok", "timeout", "error")
    basis = page["basis"]
    assert basis["gb_second"] > 0 and basis["month_factor"] > 0 and basis["memory_per_vcpu"] == 1769
    assert basis["cli"] == "--function-name etl-nightly --region us-east-1"
    assert basis["prices"] == "us-east-1 list prices" and 128 in basis["memory_steps"]
    assert "raw" not in page["function"]
    assert isinstance(page["passing"], list)


def test_the_performance_page_ends_where_it_is_asked(client):
    every = _get(client, "etl-nightly/performance", since="7d").json()
    first = min(datetime.fromisoformat(run["time"]) for run in every["runs"])
    before_it = (first - timedelta(minutes=1)).isoformat()
    page = _get(client, "etl-nightly/performance", since="7d", until=before_it).json()
    assert datetime.fromisoformat(page["until"]) < first and page["runs"] == []


def test_the_performance_page_says_a_window_it_cant_read_in_words(client):
    answer = _get(client, "etl-nightly/performance", since="last tuesday")
    assert answer.status_code == 400


def test_the_function_page_shows_how_each_part_of_its_cost_was_worked_out(client):
    page = _get(client, "etl-nightly").json()
    parts = [working["part"] for working in page["cost_workings"]]
    assert parts == list(page["monthly_cost"]) and page["prices"] == "us-east-1 list prices"
    assert all(working["sum"] and working["price"] for working in page["cost_workings"])


def test_the_code_page_lists_every_file_and_shows_the_handlers(client):
    answer = _get(client, "etl-nightly/code")
    assert answer.status_code == 200
    page = answer.json()
    kinds = {file["path"]: file["kind"] for file in page["files"]}
    assert kinds == {"app.py": "own", "utils.py": "own", ".env": "secret"}
    assert page["handler_file"] == "app.py" and page["file"] == "app.py"
    assert page["source"].startswith("def handler(event, context):") and not page["truncated"]
    assert page["unzipped"] == sum(file["size"] for file in page["files"]) and page["size"] > 0
    assert not page["handler_missing"] and not page["too_big"]
    assert any(".env" in finding["message"] for finding in page["findings"])
    assert "raw" not in page["function"] and "code_location" not in page["function"]


def test_the_code_page_shows_another_file_but_never_a_secrets_files_text(client):
    other = _get(client, "etl-nightly/code", file="utils.py").json()
    assert other["file"] == "utils.py" and other["source"]
    secret = _get(client, "etl-nightly/code", file=".env")
    assert secret.status_code == 200
    assert secret.json()["source"] is None and "secrets file" in secret.json()["note"]
    assert "hunter2" not in secret.text
    assert _get(client, "etl-nightly/code", file="nothing.py").status_code == 400


def test_the_code_search_finds_lines_and_says_what_it_cant_search(client):
    page = _get(client, "etl-nightly/code/search", q="customer_id").json()
    assert page["total"] == 1 and page["files_matched"] == 1 and page["files_searched"] == 2
    match = page["matches"][0]
    assert match["file"] == "app.py" and match["line"] == 2 and "customer_id" in match["text"]
    assert [number for number, _ in match["context"]] == [1, 2]
    assert _get(client, "etl-nightly/code/search", q="cust.mer", regex="true").json()["total"] == 1
    assert _get(client, "etl-nightly/code/search", q="(unclosed", regex="true").status_code == 400
    assert _get(client, "etl-nightly/code/search", q="  ").status_code == 400


def test_the_code_search_ignores_case_until_asked_and_offers_close_words(client):
    shouted = _get(client, "etl-nightly/code/search", q="CUSTOMER_ID").json()
    assert shouted["total"] == 1 and not shouted["match_case"] and shouted["matches"][0]["within"] == "handler"
    exact = _get(client, "etl-nightly/code/search", q="CUSTOMER_ID", match_case="true").json()
    assert exact["match_case"] and exact["total"] == 0
    typo = _get(client, "etl-nightly/code/search", q="custmer_id").json()
    assert typo["total"] == 0 and "customer_id" in typo["did_you_mean"]


def test_the_code_symbol_is_found_in_any_case_and_a_typo_gets_the_closest(client):
    assert _get(client, "etl-nightly/code/symbol", symbol="Handler").json()["definitions"][0]["file"] == "app.py"
    typo = _get(client, "etl-nightly/code/symbol", symbol="handlr").json()
    assert not typo["definitions"] and typo["did_you_mean"][0] == "handler"


def test_the_code_symbol_says_where_a_name_is_defined_and_used(client):
    page = _get(client, "etl-nightly/code/symbol", symbol="handler").json()
    assert [(each["file"], each["line"], each["kind"]) for each in page["definitions"]] == [("app.py", 1, "function")]
    assert page["files_read"] == 2
    assert _get(client, "etl-nightly/code/symbol", symbol=" ").status_code == 400


def test_the_code_marks_say_which_lines_are_worth_a_look(client):
    page = _get(client, "etl-nightly/code/marks").json()
    assert page["note"] is None and page["marks"] == []
    assert _get(client, "nothing-here/code/marks").status_code == 404


def test_nim_answers_why_it_fails_and_whether_that_is_serious(client):
    errors = _get(client, "etl-nightly/errors", since="7d").json()
    questions = [answer["question"] for answer in errors["answers"]]
    assert questions[0] == "Why is it failing?"
    assert set(errors["answers"][0]) == {"question", "headline", "points", "tone"}

    why = _get(client, "etl-nightly/why", since="7d")
    assert why.status_code == 200 and why.json()["headline"] == errors["answers"][0]["headline"]
    assert _get(client, "no-such-function/why").status_code == 404


def test_the_overview_says_whether_failing_calls_are_serious_and_nothing_while_they_work(client, core, monkeypatch):
    failing = _get(client, "etl-nightly").json()
    assert [answer["question"] for answer in failing["answers"]] == ["Is it serious?"]

    describe = core.describe

    def without_errors(*args, **kwargs):
        detail = describe(*args, **kwargs)
        detail.metrics.errors = 0
        for day in detail.metrics.daily:
            day.errors = 0
        return detail

    monkeypatch.setattr(core, "describe", without_errors)
    assert _get(client, "etl-nightly").json()["answers"] == []
