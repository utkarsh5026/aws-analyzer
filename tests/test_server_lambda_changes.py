"""
A Lambda function's Changes tab: what its verdict, checks and versions say (lambda_functions/analysis/
version_changes.py, pure) and GET .../changes (server/lambda_changes.py) on test_lambda_functions' published versions.
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaView
from aws_analyzer.lambda_functions.analysis.version_changes import (
    changes_passing, changes_verdict, telling_file, version_stops,
)
from aws_analyzer.lambda_functions.analysis.versions import diff_packages
from aws_analyzer.lambda_functions.models import LibraryChange, Version, VersionDiff
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from test_lambda_functions import (  # noqa: F401
    CODE, NEW_CODE, OLD_CODE, REGION, aws, released, role, versioned, zipped,
)

TOKEN = "t0ken-for-tests"
PYTHON = "python3.12"
BEFORE = zipped({"app.py": "def handler(event, context):\n    return 1\n", "util.py": "A = 1\n"})
AFTER = zipped({"app.py": "def handler(event, context):\n    return 2\n", "util.py": "A = 1\n"})
CALLING = zipped({"app.py": 'import boto3\n\n\ndef handler(event, context):\n    boto3.client("sqs").purge_queue()\n',
                  "util.py": "A = 1\n"})


def _pair(before: bytes, after: bytes, *, old: dict | None = None, new: dict | None = None) -> VersionDiff:
    settings = {"runtime": PYTHON, "handler": "app.handler"}
    return diff_packages(versioned("1", "a", **settings, **(old or {})), before,
                         versioned("$LATEST", "b", **settings, **(new or {})), after)


def test_the_verdict_leads_with_a_change_that_fails_runs_by_itself():
    old = versioned("2", "old", env_names=["MODE"], runtime=PYTHON)
    diff = diff_packages(old, OLD_CODE, versioned("$LATEST", "new", runtime=PYTHON), NEW_CODE)
    verdict = changes_verdict(diff)
    assert (verdict.headline, verdict.tone) == ("store.py no longer runs: it has a SyntaxError at line 1", "bad")
    assert telling_file(diff) == "store.py"
    diff.broken = {}
    verdict = changes_verdict(diff)
    assert verdict.headline == "MODE was taken out of its environment variables, but app.py:2 still reads it"
    assert verdict.tone == "bad"


def test_the_verdict_says_what_changed_the_part_that_matters_first():
    files = changes_verdict(_pair(BEFORE, AFTER))
    assert (files.headline, files.tone) == ("1 file changed: app.py", "")
    assert files.detail == "$LATEST compared with version 1: 1 of its 2 files (+1 −1 lines) changed."
    calls = _pair(BEFORE, CALLING)
    assert changes_verdict(calls).headline == "It now calls SQS PurgeQueue, which it didn't before"
    assert telling_file(calls) == "app.py"
    only_libraries = _pair(BEFORE, BEFORE)
    only_libraries.library_files = 3
    assert changes_verdict(only_libraries).headline == "Only its libraries' own files changed, on the same versions"
    only_libraries.libraries = [LibraryChange(name, "1.0", "2.0") for name in ("a", "b", "c", "d", "e")]
    assert changes_verdict(only_libraries).headline == "Only its libraries changed: a, b, c and 2 more"


def test_the_verdict_when_the_code_is_the_same():
    rebuilt = changes_verdict(_pair(BEFORE, BEFORE))
    assert (rebuilt.headline, rebuilt.tone) == ("Built again, with the same files inside", "ok")
    same = diff_packages(versioned("2", "a"), None, versioned("3", "a"), None)
    assert (changes_verdict(same).headline, changes_verdict(same).tone) == ("Nothing changed", "ok")
    settings = diff_packages(versioned("2", "a", timeout=60), None, versioned("3", "a", timeout=30, memory=512), None)
    settings.skipped = ["4", "5"]
    verdict = changes_verdict(settings)
    assert verdict.headline.startswith("Only its settings changed: ") and "Timeout" in verdict.headline
    assert verdict.detail.endswith("Passed over versions 4 and 5, which have the same code.")


def test_the_verdict_when_the_code_cant_be_compared():
    image = {"package_type": "Image", "image_uri": "repo@sha256:1"}
    moved = {"package_type": "Image", "image_uri": "repo@sha256:2"}
    diff = diff_packages(versioned("2", "a", **image), None, versioned("3", "b", **moved), None)
    assert changes_verdict(diff).headline == "Image changed" and changes_verdict(diff).tone == ""
    assert "No new AWS calls" not in changes_passing(diff) and "Same libraries" not in changes_passing(diff)
    no_link = diff_packages(versioned("2", "a"), CODE, versioned("3", "b"), None)
    assert changes_verdict(no_link).headline == "Its settings are the same; its code wasn't compared"
    alone = VersionDiff(versioned("1", "a"), note="nothing")
    assert changes_verdict(alone).headline == "Nothing to compare version 1 with" and changes_passing(alone) == []


def test_the_checks_a_version_passed():
    assert changes_passing(_pair(BEFORE, AFTER)) == [
        "No new syntax errors", "No new AWS calls", "Same libraries", "Same settings"]
    taken_out = changes_passing(_pair(BEFORE, AFTER, old={"env_names": ["UNUSED"]}))
    assert "Nothing reads the variables taken out" in taken_out and "Same settings" not in taken_out
    same = diff_packages(versioned("2", "a"), None, versioned("3", "a"), None)
    assert changes_passing(same) == ["Same code", "Same settings"]


def test_version_stops_mark_the_ones_with_the_same_code():
    versions = [Version("10", code_sha="b"), Version("9", code_sha="b", description="hotfix"), Version("2", code_sha="a")]
    stops = version_stops(versions, versioned("$LATEST", "c"))
    assert [(stop.ref, stop.same_code) for stop in stops] == [
        ("$LATEST", False), ("10", True), ("9", False), ("2", None)]
    assert stops[2].description == "hotfix"
    assert version_stops(versions, None)[0].same_code is None
    assert [stop.ref for stop in version_stops([], None)] == ["$LATEST"]


@pytest.fixture
def client(released):  # noqa: F811
    view = LambdaView(released, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _changes(client: TestClient, name: str, **params: str):
    return client.get(f"/api/lambda_functions/functions/{name}/changes", params=params, headers={TOKEN_HEADER: TOKEN})


def test_the_page_compares_the_code_now_with_the_version_before_it(client):
    page = _changes(client, "orders-etl").json()
    assert (page["old"]["ref"], page["new"]["ref"], page["function"]) == ("2", "$LATEST", "orders-etl")
    assert page["verdict"]["tone"] == "bad" and page["first_file"] == "store.py"
    assert {"setting": "MODE", "old": "set", "new": "taken out", "is_env": True, "tone": "bad"} in page["settings"]
    assert [stop["ref"] for stop in page["versions"]] == ["$LATEST", "3", "2", "1"]
    assert page["versions"][0]["same_code"] is True
    assert page["findings"][0]["level"] == "warn" and page["is_code_compared"]
    app = next(change for change in page["files"] if change["path"] == "app.py")
    assert '+    return event["customer_id"]' in app["lines"]


def test_no_secret_reaches_the_page(client):
    body = json.dumps(_changes(client, "orders-etl").json())
    assert "swordfish" not in body and '"prod"' not in body


def test_the_page_compares_the_versions_asked_for(client):
    pair = _changes(client, "orders-etl", old="1", new="2").json()
    assert pair["verdict"]["headline"] == "Only its settings changed: Timeout"
    assert pair["files"] == [] and pair["passing"][0] == "Same code"
    alias = _changes(client, "orders-etl", new="prod").json()
    assert (alias["old"]["ref"], alias["new"]["ref"]) == ("1", "2")


def test_the_page_says_when_theres_nothing_to_compare(client):
    page = _changes(client, "never-published").json()
    assert page["old"] is None and page["verdict"]["headline"] == "Nothing to compare $LATEST with"
    assert any("publish-version" in action["call"] for action in page["findings"][0]["actions"])
    missing = _changes(client, "orders-etl", old="99")
    assert (missing.status_code, missing.json()["message"]) == (400, "orders-etl has no version or alias named 99.")
    assert _changes(client, "no-such-function").status_code == 404
    assert _changes(client, "orders-etl", new="not ok!").status_code == 400
