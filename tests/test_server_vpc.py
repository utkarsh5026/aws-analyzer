"""
The VPC's Can it connect? page as data (server/vpc_pages.py), on fake_vpc's acme network in moto.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.vpc import VPCAnalyzer, VPCView

from fake_vpc import REGION, seed

TOKEN = "t" * 32


@pytest.fixture
def client():
    with mock_aws():
        seed()
        view = VPCView(core=VPCAnalyzer(region=REGION), mode="text", progress="off")
        runner = ReportRunner(Settings(region=REGION), views={"vpc": view})
        yield TestClient(create_app(runner, TOKEN))


def get(client, path, **params):
    return client.get(path, params=params, headers={TOKEN_HEADER: TOKEN})


def test_a_function_that_reaches_the_internet_through_one_subnet_only(client):
    page = get(client, "/api/vpc/reach", source="lambda:orders-etl", to="internet").json()
    assert page["answer"] == "partly"
    assert page["tone"] == "warn"
    assert {p["subnet_name"] for p in page["paths"]} == {"private-a", "private-b"}
    stuck = next(p for p in page["paths"] if p["subnet_name"] == "private-b")
    assert stuck["verdict"] == "blocked"
    assert any("create-route" in fix for fix in page["fixes"])
    assert page["call"] == "ui.reach('lambda:orders-etl', to='internet')"


def test_the_choices_are_the_functions_in_a_vpc(client):
    page = get(client, "/api/vpc/sources").json()
    refs = {s["ref"] for s in page["sources"]}
    assert {"lambda:orders-etl", "lambda:report-api", "lambda:scraper"} <= refs
    assert "lambda:notifier" not in refs


def test_what_isnt_there_is_said_in_words(client):
    answer = get(client, "/api/vpc/reach", source="lambda:no-such-function")
    assert answer.status_code == 404
    assert answer.json()["message"].startswith("lambda:no-such-function wasn't found")
    assert get(client, "/api/vpc/reach", source="lambda:orders-etl").status_code == 200
    assert client.get("/api/vpc/reach", params={"source": "x"}).status_code in (401, 403)
