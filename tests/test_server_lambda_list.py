"""
Lambda's function list for the web page (src/aws_analyzer/server/lambda_list.py and its route in app.py): the three
steps on moto's seeded functions, what each adds, what's kept between them, and how a bad step comes back.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.listing import TREND_DAYS, function_tone, problem_rank, trend_days
from aws_analyzer.lambda_functions.models import Function, FunctionMetrics
from aws_analyzer.server import lambda_list
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from test_lambda_functions import REGION, aws, lambda_clients, role, seeded  # noqa: F401

TOKEN = "t0ken-for-tests"
ADDRESS = "/api/lambda_functions/functions"


@pytest.fixture
def core(seeded):  # noqa: F811
    return LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})


@pytest.fixture
def client(core):
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, **params: object):
    return client.get(ADDRESS, params=params, headers={TOKEN_HEADER: TOKEN})


def _by_name(listing: dict) -> dict[str, dict]:
    return {fn["name"]: fn for fn in listing["functions"]}


def test_the_first_step_lists_the_functions_without_numbers(client):
    listing = _get(client).json()
    assert listing["steps"] == ["list"] and listing["region"] == "" and listing["regions"] == [REGION]
    assert listing["region_choices"][0] == REGION and "all" not in listing["region_choices"]
    etl = _by_name(listing)["etl-nightly"]
    assert etl["runtime"] == "python3.9" and etl["timeout_s"] == 900 and etl["memory_mb"]
    assert etl["calls"] is None and etl["monthly_cost"] is None and etl["trend"] == [] and etl["tone"] == "warn"
    assert etl["triggers"] == ["SQS"] and listing["metrics_read"] == 0


def test_the_numbers_step_adds_cloudwatch_and_the_facts_that_follow(client):
    listing = _get(client, step="numbers").json()
    assert listing["steps"] == ["list", "numbers"] and listing["metrics_read"] > 0 and listing["read_cost"] > 0
    etl = _by_name(listing)["etl-nightly"]
    assert etl["calls"] == 1000 and etl["errors"] == 40 and etl["error_rate"] == pytest.approx(0.04)
    assert etl["tone"] == "bad" and etl["error_level"] == "warn" and etl["headline"]
    assert etl["warnings"] >= 1 and etl["findings"][0]["level"] == "warn" and etl["findings"][0]["headline"]
    assert len(etl["trend"]) == TREND_DAYS and etl["monthly_cost"] is not None and etl["last_called"].endswith("Z")
    ranks = sorted(listing["functions"], key=lambda fn: fn["rank"], reverse=True)
    assert ranks[0]["tone"] == "bad"


def test_each_step_is_kept_so_asking_again_reads_nothing(client, core, monkeypatch):
    _get(client, step="numbers")
    calls: list[str] = []
    monkeypatch.setattr(core, "overview_numbers", lambda *a, **k: calls.append("numbers"))
    again = _get(client, step="numbers").json()
    assert again["from_memory"] and not calls
    with_extras = _get(client, step="extras").json()
    assert with_extras["steps"] == ["list", "numbers", "extras"] and not with_extras["from_memory"] and not calls


def test_a_later_step_asked_first_makes_the_ones_before_it(client):
    listing = _get(client, step="extras").json()
    assert listing["steps"] == ["list", "numbers", "extras"]
    assert _by_name(listing)["etl-nightly"]["calls"] == 1000


def test_a_step_there_isnt_is_a_400_in_words(client):
    answer = _get(client, step="everything")
    assert answer.status_code == 400 and "list, numbers, extras" in answer.json()["message"]


def test_the_list_needs_the_token(client):
    assert client.get(ADDRESS).status_code in (401, 403)


def test_a_region_that_cant_be_listed_is_a_note(core, monkeypatch):
    def refused(*args, **kwargs):
        from botocore.exceptions import ClientError

        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListFunctions")

    monkeypatch.setattr(core, "list_functions", refused)
    listing = lambda_list.FunctionLister().read(core)
    assert listing.functions == []
    assert listing.notes[0].level == "warn" and "lambda:ListFunctions" in listing.notes[0].message


def test_the_pure_listing_rules():
    fn = Function("etl", memory=128, timeout=3)
    assert function_tone(fn, None, [], _now()) == ""
    assert function_tone(fn, FunctionMetrics("etl", 0, 86400), [], _now()) == "idle"
    assert function_tone(fn, FunctionMetrics("etl", 0, 86400), [("warn", "x")], _now()) == "warn"
    assert trend_days(FunctionMetrics("etl", 1, 3600), _now()) == []
    assert problem_rank("bad", 1, None) > problem_rank("warn", 5, None)


def _now():
    from aws_analyzer._kit.fmt import _utcnow

    return _utcnow()
