"""
What's new (src/aws_analyzer/server/whats_new.py and its route): the changelog read into releases, a change's headline,
points, service and pull requests, which releases are new since a version, and that this repo's own changelog reads.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from aws_analyzer import __version__
from aws_analyzer.server import whats_new as module
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.whats_new import Part, PullRequest, read_changelog, text_parts, version_key, whats_new

TOKEN = "t0ken-for-tests"
CHANGELOG = """# Changelog

Words before the first release.

## [Unreleased]

## [0.10.0] - 2026-12-22

### Added

- 🪣 **S3: upload `files`** ([#449](https://github.com/o/r/pull/449))
  - Start it with `serve --allow-uploads`,
    then drop them.
  - See the [guide](https://example.com/guide).
- 🧰 **Browser: tidier** ([#1](https://github.com/o/r/pull/1), [#2](https://github.com/o/r/pull/2))

### Fixed

- `chat()`: a long line that
  wraps. ([#3](https://github.com/o/r/pull/3))

## [0.9.0] - 2026-12-11

### Changed

- 🤖 **Agent: asks first**

## [0.8.0] - 2026-12-01

### Added

- ⚡ **Lambda: runs**

[0.10.0]: https://github.com/o/r/compare/v0.9.0...v0.10.0
"""


def _words(parts: list[Part]) -> str:
    return "".join(part.text for part in parts)


def test_releases_come_newest_first_without_an_empty_unreleased():
    releases = read_changelog(CHANGELOG)
    assert [(each.version, each.date) for each in releases] == [
        ("0.10.0", "2026-12-22"), ("0.9.0", "2026-12-11"), ("0.8.0", "2026-12-01")]
    assert [group.title for group in releases[0].groups] == ["Added", "Fixed"]


def test_a_change_has_its_service_headline_points_and_pull_requests():
    added, fixed = read_changelog(CHANGELOG)[0].groups
    upload, tidier = added.changes
    assert upload.service == "s3" and tidier.service == ""
    assert upload.headline == [Part("S3: upload ", bold=True), Part("files", code=True, bold=True)]
    assert [_words(point) for point in upload.points] == [
        "Start it with serve --allow-uploads, then drop them.", "See the guide."]
    assert upload.pulls == [PullRequest("#449", "https://github.com/o/r/pull/449")]
    assert [pull.label for pull in tidier.pulls] == ["#1", "#2"]
    assert _words(fixed.changes[0].headline) == "chat(): a long line that wraps."


def test_only_https_links_become_links():
    assert text_parts("[a](https://example.com)") == [Part("a", href="https://example.com")]
    assert text_parts("[a](javascript:x)") == [Part("[a](javascript:x)")]


def test_changes_not_released_yet_have_no_version():
    pending = CHANGELOG.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Added\n\n- 🛜 **VPC: soon**\n")
    first = read_changelog(pending)[0]
    assert (first.version, first.date, first.groups[0].changes[0].service) == ("", "", "vpc")


def test_versions_compare_as_numbers():
    assert version_key("0.10.0") > version_key("0.9.3") and version_key("nope") == ()


def test_the_releases_after_a_version_are_new_however_many_they_are():
    news = whats_new(read_changelog(CHANGELOG), version="0.10.0", since="0.8.0", count=1)
    assert [(each.version, each.is_new) for each in news.releases] == [("0.10.0", True), ("0.9.0", True)]
    assert news.since == "0.8.0" and news.earlier == 1


@pytest.mark.parametrize("since", ["", "nope", "0.10.0", "0.11.0"])
def test_nothing_is_new_without_an_older_version(since):
    news = whats_new(read_changelog(CHANGELOG), version="0.10.0", since=since, count=2)
    assert news.since == "" and not any(each.is_new for each in news.releases)
    assert len(news.releases) == 2 and news.earlier == 1


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app(ReportRunner(Settings(region="us-east-1")), TOKEN, cookie="aws_analyzer_8765"))


def test_the_route_gives_this_repos_own_releases(client):
    answer = client.get("/api/whats-new", params={"since": "0.1.0"}, headers={TOKEN_HEADER: TOKEN})
    news = answer.json()
    released = [each for each in news["releases"] if each["version"]]
    assert answer.status_code == 200 and news["version"] == __version__ == released[0]["version"]
    assert released[-1]["version"] == "0.2.0" and all(each["is_new"] for each in released) and news["earlier"] == 1
    for release in news["releases"]:
        for group in release["groups"]:
            assert group["changes"] and all(change["headline"] for change in group["changes"])


def test_the_route_needs_the_token(client):
    assert client.get("/api/whats-new").status_code == 403


def test_a_copy_without_its_changelog_has_no_releases(monkeypatch, tmp_path, client):
    monkeypatch.setattr(module, "INSTALLED_CHANGELOG", tmp_path / "none.md")
    monkeypatch.setattr(module, "CHECKOUT_CHANGELOG", tmp_path / "none.md")
    module.releases.cache_clear()
    news = client.get("/api/whats-new", headers={TOKEN_HEADER: TOKEN}).json()
    module.releases.cache_clear()
    assert news["releases"] == [] and news["earlier"] == 0
