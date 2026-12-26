"""
The IAM pages' routes over acme's roles: the list in two steps, a role's page, what it uses and whether it may do
something.
"""

from __future__ import annotations

import json

import fake_iam
import pytest
from fastapi.testclient import TestClient

from aws_analyzer.iam import IAMAnalyzer
from aws_analyzer.iam import analyzer as analyzer_module
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import PagesOnlyView
from aws_analyzer.server.resources import iam_resources
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "iam-test-token"


@pytest.fixture
def core(monkeypatch):
    monkeypatch.setattr(analyzer_module, "_FIRST_LOOK_SECONDS", 0.001)
    return IAMAnalyzer(region="us-east-1", clients=fake_iam.clients(fake_iam.acme()))


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region="us-east-1"), views={"iam": PagesOnlyView(core)})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_iam"), headers={TOKEN_HEADER: TOKEN})


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/iam/{path}", params=params)


def test_the_list_comes_first_and_the_managed_policies_after(client, core):
    first = _get(client, "roles").json()
    assert first["steps"] == ["list"] and first["account"] == fake_iam.ACCOUNT and not first["notes"]
    assert not core.client.called("get_policy") and any(role["is_partly_read"] for role in first["roles"])
    whole = _get(client, "roles", step="policies").json()
    assert whole["steps"] == ["list", "policies"] and whole["read_at"] == first["read_at"]
    by_name = {role["name"]: role for role in whole["roles"]}
    assert max(whole["roles"], key=lambda role: role["rank"])["name"] == fake_iam.DEPLOY
    assert by_name[fake_iam.GLUE]["status"] == "Too wide" and by_name[fake_iam.LINKED]["owner"] == "aws"
    assert by_name[fake_iam.LEGACY]["is_unused"] and by_name[fake_iam.VENDOR]["is_shared"]
    assert by_name[fake_iam.REPORTS]["is_admin"] and by_name[fake_iam.ETL]["trusted"][0]["words"] == "Lambda"


def test_a_refused_part_is_a_note(client, core):
    core.client.denied = {"get_policy"}
    [note] = _get(client, "roles", step="policies").json()["notes"]
    assert "iam:GetPolicy and iam:GetPolicyVersion" in note["message"]


def test_a_roles_page(client, core):
    page = _get(client, "role", name=f"arn:aws:iam::{fake_iam.ACCOUNT}:role/{fake_iam.GLUE}").json()
    assert page["role"]["name"] == fake_iam.GLUE and page["verdict"]["tone"] == "warn"
    assert {(each["title"], each["level"]) for each in page["reach"]} >= {("S3", "everything"), ("Glue", "everything")}
    assert page["policies"][0]["document"]["Statement"] and page["trust_document"]["Statement"]
    _get(client, "role", name=fake_iam.GLUE)
    assert len(core.client.called("get_role")) == 1


def test_what_a_role_uses(client, core):
    usage = _get(client, "usage", name=fake_iam.ETL).json()
    assert usage["headline"] == "It uses 3 of the 4 services it may use"
    assert usage["unused"][0]["last_used"] is None and "OldQueue" in usage["findings"][0]["message"]
    _get(client, "usage", name=fake_iam.ETL)
    assert len(core.client.called("generate_service_last_accessed_details")) == 1


def test_whether_it_may(client):
    answer = _get(client, "check", name=fake_iam.ETL, actions="s3:GetObject, s3:PutObject",
                  resource="s3://acme-raw/orders.csv").json()
    assert [check["decision"] for check in answer["checks"]] == ["allowed", "denied"]
    [statement] = json.loads(answer["policy"])["Statement"]
    assert statement == {"Effect": "Allow", "Action": "s3:PutObject", "Resource": "arn:aws:s3:::acme-raw/orders.csv"}
    assert answer["command"].startswith("aws iam put-role-policy --role-name acme-lambda-role")
    linked = _get(client, "check", name=fake_iam.LINKED, actions="s3:GetObject").json()
    assert not linked["policy"] and linked["note"].startswith("Asked about any resource")


@pytest.mark.parametrize("path, params, status, said", [
    ("role", {"name": "nope"}, 404, "no role called nope"),
    ("role", {"name": "arn:aws:s3:::acme"}, 400, "isn't a role"),
    ("check", {"name": fake_iam.ETL, "actions": "s3:*"}, 400, "isn't an action"),
    ("roles", {"step": "everything"}, 400, "step= is one of"),
])
def test_what_cannot_be_read(client, path, params, status, said):
    answer = _get(client, path, **params)
    assert answer.status_code == status and said in answer.json()["message"]


def test_a_refusal_from_aws(client, core):
    core.client.denied = {"get_account_authorization_details", "simulate_principal_policy"}
    assert _get(client, "roles").status_code == 502
    assert _get(client, "check", name=fake_iam.ETL, actions="s3:GetObject").status_code == 502


def test_roles_are_in_the_search(core):
    found = {resource.name: resource for resource in iam_resources(core)}
    assert found[fake_iam.ETL].command == "role" and found[fake_iam.ETL].arguments == {"name": fake_iam.ETL}


def test_a_roles_page_answers_what_someone_asks_next(client):
    page = _get(client, "role", name=fake_iam.GLUE).json()
    assert [answer["question"] for answer in page["answers"]] == ["Who can get in?", "Is it serious?"]
