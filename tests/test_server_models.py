"""
aws-analyzer serve's Bedrock models as data (server/bedrock_models.py): the models by company, each with every way to
call it and what each costs, the one in use marked, the match narrowing them, a failed profile list said in words and
a refused model list as an error the page can show. On demo.py's fake Bedrock.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.bedrock_chat import BedrockChatAnalyzer, BedrockChatView
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from test_server_chat import _demo_module

SRC = Path(__file__).resolve().parents[1] / "src"
TOKEN = "t0ken-for-tests"
HEADERS = {TOKEN_HEADER: TOKEN}
HAIKU_US = "us.anthropic.claude-haiku-4-5-20251001-v1:0"


@pytest.fixture
def view():
    with mock_aws():
        clients = _demo_module().seed_bedrock_kb()
        yield BedrockChatView(BedrockChatAnalyzer(region="us-east-1", **clients), mode="html", progress="off")


@pytest.fixture
def client(view):
    runner = ReportRunner(Settings(region="us-east-1"), views={"bedrock_chat": view})
    with TestClient(create_app(runner, TOKEN)) as test_client:
        yield test_client


def _models(client: TestClient, **query) -> dict:
    answer = client.get("/api/bedrock_chat/models", headers=HEADERS, params=query)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _model(page: dict, name: str) -> dict:
    return next(model for provider in page["providers"] for model in provider["models"] if model["name"] == name)


def test_models_come_by_company_with_the_one_in_use_first(client):
    page = _models(client)

    assert page["region"] == "us-east-1" and page["problems"] == []
    assert [p["provider"] for p in page["providers"]] == ["Anthropic", "Amazon", "Meta", "Mistral AI"]
    assert page["count"] == sum(len(p["models"]) for p in page["providers"])
    assert page["in_use"] == HAIKU_US and page["in_use_name"] == "Claude Haiku 4.5"
    assert page["price_basis"] == "us-east-1 list prices"


def test_each_model_lists_every_way_to_call_it_with_its_price(client):
    page = _models(client)

    haiku = _model(page, "Claude Haiku 4.5")
    assert haiku["in_use"]
    assert [(r["label"], r["is_default"], r["in_use"]) for r in haiku["routes"]] == [
        ("US", True, True), ("Global", False, False)]
    assert [r["price_in"] for r in haiku["routes"]] == [1.1, 1.0]
    opus = _model(page, "Claude Opus 5.5")
    assert [r["kind"] for r in opus["routes"]] == ["cross-region", "cross-region", "yours"]
    nova = _model(page, "Nova Pro")
    assert [(r["kind"], r["label"], r["sends_to"]) for r in nova["routes"]] == [
        ("on demand", "This region", "us-east-1")]


def test_match_narrows_the_models(client):
    page = _models(client, match="nova")

    assert page["match"] == "nova"
    assert [p["provider"] for p in page["providers"]] == ["Amazon"]
    assert page["in_use"] == ""


def test_profiles_that_cant_be_listed_are_said_and_the_models_still_come(client, view, monkeypatch):
    def refused(bedrock):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListInferenceProfiles")

    monkeypatch.setattr(view.core, "_inference_profiles", refused)
    page = _models(client, refresh="true")

    assert "ListInferenceProfiles" in page["problems"][0]
    assert _model(page, "Nova Pro")["routes"]


def test_a_refused_model_list_is_an_error_in_words(client, view, monkeypatch):
    def refused(*args, **kwargs):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "ListFoundationModels")

    monkeypatch.setattr(view.core, "models", refused)
    answer = client.get("/api/bedrock_chat/models", headers=HEADERS)

    assert answer.status_code == 403
    assert "bedrock:ListFoundationModels" in answer.json()["message"]


def test_the_models_need_the_token(client):
    assert client.get("/api/bedrock_chat/models").status_code == 403


def test_the_app_alone_loads_no_bedrock_chat():
    code = "import sys, aws_analyzer.server.app; print('aws_analyzer.bedrock_chat' in sys.modules)"
    environment = {**os.environ, "PYTHONPATH": str(SRC)}
    loaded = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True, env=environment)
    assert loaded.stdout.strip() == "False"
