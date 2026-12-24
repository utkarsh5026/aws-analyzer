"""
What the web page says when AWS refuses a read: the permission in the error's words (src/aws_analyzer/_kit/errors.py),
and the permissions each service's pages read with (server/permissions.py), the same ones the guides' policies and
README list.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer._kit.errors import _aws_refusal
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import SERVICES
from aws_analyzer.server.permissions import READ_PERMISSIONS, read_permissions
from aws_analyzer.server.runner import ReportRunner, Settings

ROOT = Path(__file__).resolve().parents[1]
TOKEN = "t0ken-for-tests"
JSON_BLOCK = re.compile(r"```json[^\n]*\n(.*?)```", re.S)


def _refused(operation: str, message: str, code: str = "AccessDenied") -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": message}}, operation)


def _guide_actions(service: str) -> set[str]:
    """
    Every action the IAM policies in a service's guide allow.
    """
    actions: set[str] = set()
    for block in JSON_BLOCK.findall((ROOT / "docs" / f"{service}.md").read_text(encoding="utf-8")):
        if '"Statement"' not in block:
            continue
        for statement in json.loads(block)["Statement"]:
            allowed = statement["Action"]
            actions |= {allowed} if isinstance(allowed, str) else set(allowed)
    return actions


def test_aws_own_words_are_kept_when_they_name_the_permission():
    message = "User: arn:aws:iam::1:user/bo is not authorized to perform: s3:ListBucket on resource: x"
    assert _aws_refusal(_refused("ListObjectsV2", message)) == f"AWS refused it (AccessDenied): {message}"


def test_a_bare_access_denied_gets_the_permission_the_call_needs():
    assert _aws_refusal(_refused("ListObjectsV2", "Access Denied")).endswith("Access Denied; needs s3:ListBucket")
    assert _aws_refusal(_refused("HeadObject", "Forbidden", "403")).endswith("Forbidden; needs s3:GetObject")


def test_other_errors_name_no_permission():
    assert _aws_refusal(_refused("GetObject", "Slow down.", "SlowDown")) == "AWS refused it (SlowDown): Slow down."


def test_ec2_encoded_reason_is_left_out():
    message = "You are not authorized to perform this operation. Encoded authorization failure message: aB3_x-9"
    words = _aws_refusal(_refused("DescribeVpcs", message, "UnauthorizedOperation"))
    assert words.endswith("You are not authorized to perform this operation.")


@pytest.mark.parametrize("service", [each.key for each in SERVICES])
def test_every_service_lists_what_its_pages_read_with(service):
    assert read_permissions(service)
    assert len(set(read_permissions(service))) == len(read_permissions(service))


@pytest.mark.parametrize("service", sorted(READ_PERMISSIONS))
def test_the_guides_and_readme_name_the_same_permissions(service):
    listed = set(read_permissions(service))
    if (ROOT / "docs" / f"{service}.md").exists():
        assert _guide_actions(service) <= listed
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert {action for action in listed if f"`{action}`" not in readme} == set()


def test_the_page_gets_the_permissions_and_the_refusal(monkeypatch):
    with mock_aws():
        runner = ReportRunner(Settings(region="us-east-1"))
        client = TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))
        headers = {TOKEN_HEADER: TOKEN}
        catalog = client.get("/api/catalog", headers=headers).json()
        vpc = next(service for service in catalog["services"] if service["key"] == "vpc")
        assert "ec2:DescribeVpcs" in vpc["permissions"]

        message = "User: arn:aws:iam::1:user/bo is not authorized to perform: ec2:DescribeVpcs"

        def refuse(*_, **__):
            raise _refused("DescribeVpcs", message, "UnauthorizedOperation")

        monkeypatch.setattr(runner.core("vpc"), "read", refuse)
        answer = client.get("/api/vpc/vpcs/acme-prod", headers=headers)
        assert answer.status_code == 502
        assert answer.json()["message"] == f"AWS refused it (UnauthorizedOperation): {message}"
