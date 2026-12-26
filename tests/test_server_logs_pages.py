"""
The CloudWatch Logs pages' routes on acme's log groups in moto: the lines of the whole region, the log groups, the
lines beside one and the live stream.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

import fake_logs
from aws_analyzer.cloudwatch_logs import CloudWatchLogsAnalyzer
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.catalog import PagesOnlyView
from aws_analyzer.server.feeds import FEEDS, FeedProblem
from aws_analyzer.server.runner import ReportRunner, Settings, style_of

TOKEN = "logs-test-token"


@pytest.fixture
def core():
    with mock_aws():
        fake_logs.seed(datetime.now(timezone.utc).replace(microsecond=0))
        yield CloudWatchLogsAnalyzer(region="us-east-1")


@pytest.fixture
def client(core):
    runner = ReportRunner(Settings(region="us-east-1"), views={"cloudwatch_logs": PagesOnlyView(core)})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_logs"), headers={TOKEN_HEADER: TOKEN})


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/cloudwatch_logs/{path}", params=params)


def test_the_regions_lines_and_what_keeps_failing(client):
    page = _get(client, "lines", since="24h").json()
    assert page["verdict"]["tone"] == "bad" and page["picked_by"] == "busiest"
    assert {group["name"] for group in page["groups"]} == set(fake_logs.GROUPS)
    top = page["problems"][0]
    assert top["headline"].startswith("Payment provider timed out after") and top["groups"][0][0] == fake_logs.CHECKOUT
    assert top["count"] == page["groups"][0]["errors"]
    times = [datetime.fromisoformat(line["time"]) for line in page["lines"]]
    assert times == sorted(times, reverse=True) and len(times) == 600 < page["totals"]["lines"]
    assert sum(bucket["lines"] for bucket in page["buckets"]) == page["totals"]["lines"]


def test_a_request_id_is_found_in_every_service_that_logged_it(client):
    page = _get(client, "lines", since="24h", q=fake_logs.FAILED_REQUEST).json()
    assert page["totals"]["holding"] == 2 and page["words"] == [fake_logs.FAILED_REQUEST]
    line = next(line for line in page["lines"] if line["group"] == fake_logs.CHECKOUT and line["level"] == "error")
    assert line["request_id"] == fake_logs.FAILED_REQUEST and ["path", "/checkout"] in line["fields"]
    beside = _get(client, "around", group=line["group"], stream=line["stream"], at=line["time"]).json()
    assert line["message"] in [each["message"] for each in beside["lines"]]


def test_every_error_and_every_kind_of_line_is_counted(client):
    page = _get(client, "lines", since="24h").json()
    assert page["totals"]["cut_short"] and page["verdict"]["headline"].startswith(f"{page['totals']['errors']} error")
    kinds = {kind["key"]: kind for kind in [*page["problems"], *page["patterns"]]}
    assert all(line["pattern"] in kinds for line in page["lines"] if line["level"] == "error")
    assert all(sum(kind["counts"]) == kind["count"] for kind in kinds.values())
    held = {line["id"] for line in page["lines"]}
    assert not held & {line["id"] for line in page["older"]}
    status = next(facet for facet in page["facets"] if facet["name"] == "status")
    assert status["stands_out"] == "504" and status["values"][0]["errors"] == status["values"][0]["lines"]


def test_a_field_is_searched_for(client):
    page = _get(client, "lines", since="24h", q="status:504").json()
    assert page["totals"]["lines"] and all(dict(line["fields"]).get("status") == "504" or "504" in line["headline"]
                                           for line in page["lines"])


def test_errors_are_compared_with_as_much_time_before(client):
    page = _get(client, "lines", since="1h").json()
    before = _get(client, "earlier", since=page["start"], until=page["end"]).json()
    assert datetime.fromisoformat(before["end"]) <= datetime.fromisoformat(page["start"])
    fresh = next(problem for problem in page["problems"] if problem["headline"].startswith("TokenizerError"))
    assert before["is_whole"] and fresh["key"] not in before["counts"] and fresh["state"] == "going"
    assert fresh["count"] == fake_logs.NEW_ERRORS and before["counts"]


def test_a_request_is_followed_by_the_other_ids_it_goes_by(client):
    page = _get(client, "trace", id=fake_logs.FAILED_REQUEST).json()
    assert page["verdict"]["headline"].startswith("Failed in checkout-api")
    assert [stop["label"] for stop in page["stops"]] == ["checkout-api", "payments-worker"]
    assert [link["id"] for link in page["linked"]] == [fake_logs.FAILED_PAYMENT]
    assert any(fake_logs.FAILED_REQUEST not in line["message"] for line in page["lines"])
    times = [datetime.fromisoformat(line["time"]) for line in page["lines"]]
    assert times == sorted(times) and page["silence"]["seconds"] > 20 and page["not_whole"] == []
    line = page["lines"][0]
    beside = _get(client, "trace", id=fake_logs.FAILED_REQUEST, at=line["time"], group=line["group"]).json()
    assert [each["id"] for each in beside["lines"]] == [each["id"] for each in page["lines"]]


@pytest.mark.parametrize("asked, words", [
    ({"id": "abc"}, "id= is a request's ID"),
    ({"id": 'a"b OR c"d'}, "id= is a request's ID"),
    ({"id": "request-1", "at": "soon"}, "at= is an ISO time"),
    ({"id": "request-1", "since": "never"}, ""),
])
def test_what_cannot_be_followed_is_said(client, asked, words):
    answer = _get(client, "trace", **asked)
    assert answer.status_code == 400 and words in answer.json()["message"]


def test_an_id_no_line_names_is_said_so(client):
    page = _get(client, "trace", id="nobody-wrote-this-1").json()
    assert page["verdict"]["tone"] == "note" and page["lines"] == [] and page["silence"] is None


def test_groups_can_be_named_or_picked_by_kind(client):
    named = _get(client, "lines", since="24h", groups=f"{fake_logs.IMPORT},/gone", errors=True).json()
    assert [group["name"] for group in named["groups"]] == [fake_logs.IMPORT, "/gone"]
    assert named["groups"][1]["problem"] == "There's no log group of this name in the region."
    assert named["lines"][0]["headline"].startswith("ValueError: could not convert")
    ecs = _get(client, "lines", kind="ecs").json()
    assert {group["name"] for group in ecs["groups"]} == {fake_logs.CHECKOUT, fake_logs.PAYMENTS}
    assert ecs["groups_there"] == 2


@pytest.mark.parametrize("asked, words", [
    ({"kind": "nope"}, "kind= is one of"),
    ({"since": "1h", "until": "2h"}, "before until="),
    ({"groups": ",".join(f"/g{n}" for n in range(51))}, "at most 50"),
])
def test_what_cannot_be_asked_is_said(client, asked, words):
    answer = _get(client, "lines", **asked)
    assert answer.status_code == 400 and words in answer.json()["message"]


def test_the_log_groups_in_two_steps(client):
    first = _get(client, "groups").json()
    assert first["steps"] == ["list"] and first["metrics_read"] == 0 and first["groups"][0]["lines"] is None
    second = _get(client, "groups", step="activity").json()
    assert second["steps"] == ["list", "activity"] and second["read_cost"] == pytest.approx(1e-4)
    checkout = next(group for group in second["groups"] if group["name"] == fake_logs.CHECKOUT)
    assert len(checkout["trend"]) == 7 and checkout["monthly_cost"] > checkout["storage_cost"] > 6
    assert "put-retention-policy" in checkout["findings"][0]["message"]
    assert _get(client, "groups", step="nope").status_code == 400


def test_refusals_name_the_permission(client, core, monkeypatch):
    def refuse(*_, **__):
        raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "DescribeLogGroups")

    monkeypatch.setattr(core, "groups", refuse)
    answer = _get(client, "groups")
    assert answer.status_code == 502 and "logs:DescribeLogGroups" in answer.json()["message"]
    assert _get(client, "around", group="/gone", stream="s", at="2026-12-01T00:00:00Z").status_code == 404
    assert _get(client, "around", group="/gone", stream="s", at="soon").status_code == 400
    assert client.get("/api/cloudwatch_logs/lines", headers={TOKEN_HEADER: "x"}).status_code == 403


def test_live_sends_each_line_once(core):
    feed = FEEDS[("cloudwatch_logs", "lines")]
    read = feed.make(core, {"groups": fake_logs.CHECKOUT})
    first = read()
    assert first["groups"] == ["/ecs/checkout-api".rsplit("/", 1)[-1]] and first["lines"]
    assert read()["lines"] == []
    fake_logs.put_lines(fake_logs.CHECKOUT, "later", [(datetime.now(timezone.utc) - timedelta(seconds=1), "ERROR new")])
    assert [line["headline"] for line in read()["lines"]] == ["new"]
    with pytest.raises(FeedProblem, match="at most 10"):
        feed.make(core, {"groups": ",".join(f"/g{n}" for n in range(11))})
    with pytest.raises(FeedProblem, match="kind="):
        feed.make(core, {"kind": "nope"})


def test_live_goes_on_from_a_moment_and_says_when_lines_were_skipped(core, monkeypatch):
    feed = FEEDS[("cloudwatch_logs", "lines")]
    now = datetime.now(timezone.utc)
    fake_logs.put_lines(fake_logs.CHECKOUT, "missed", [(now - timedelta(minutes=30), "ERROR missed")])
    since = {"groups": fake_logs.CHECKOUT, "since": (now - timedelta(hours=1)).isoformat()}
    resumed = feed.make(core, since)()
    assert "missed" in [line["headline"] for line in resumed["lines"]] and not resumed["skipped"]
    assert "missed" not in [line["headline"] for line in feed.make(core, {"groups": fake_logs.CHECKOUT})()["lines"]]
    read_lines = core.read_lines
    monkeypatch.setattr(core, "read_lines", lambda *args, **kwargs: read_lines(*args, **kwargs, limit=1))
    assert feed.make(core, since)()["skipped"]


def test_a_service_with_pages_only_has_no_commands_or_stylesheet(client):
    services = {each["key"]: each for each in client.get("/api/catalog").json()["services"]}
    logs = services["cloudwatch_logs"]
    assert logs["commands"] == [] and logs["searchable"] and not logs["checkable"] and not logs["data"]
    assert style_of("cloudwatch_logs") == ""
    found = client.get("/api/resources/cloudwatch_logs").json()["resources"]
    assert found[0]["command"] == "lines" and found[0]["arguments"] == {"groups": found[0]["name"]}


def test_the_lines_and_the_groups_answer_what_someone_asks_next(client):
    lines = _get(client, "lines", since="24h").json()["answers"]
    assert [answer["question"] for answer in lines] == ["Is it still happening?", "Where do I look first?"]
    groups = _get(client, "groups", step="activity").json()["answers"]
    assert "What does a retention delete?" in [answer["question"] for answer in groups]
