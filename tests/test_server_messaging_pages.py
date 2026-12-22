"""
SQS, SNS and EventBridge's page as data (src/aws_analyzer/server/messaging_pages.py, its route and the pure
messaging/analysis/region.py behind it), on fake_messaging's acme region in moto: the verdict, the strip, the map,
what passed, the side column's rows, the tabs' reports, and how bad input and a region with nothing in it come back.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.messaging import MessagingAnalyzer, MessagingView
from aws_analyzer.messaging.analysis.region import (
    LANDS, READS, SENDS, passing_checks, region_map, region_verdict,
)
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from fake_messaging import REGION, seed

TOKEN = "t0ken-for-tests"
ADDRESS = "/api/messaging/overview"


@pytest.fixture
def core():
    with mock_aws():
        seed()
        analyzer = MessagingAnalyzer(region=REGION)
        analyzer.max_workers = 1
        yield analyzer


@pytest.fixture
def client(core):
    view = MessagingView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"messaging": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, **params: object):
    return client.get(ADDRESS, params=params, headers={TOKEN_HEADER: TOKEN})


def _box(region_map_, name):
    return next(box for box in region_map_.boxes if box.name == name)


def test_the_verdict_says_messages_are_lost_and_who_keeps_whom_out(core):
    overview = core.overview()
    verdict = region_verdict(overview, warnings=3)
    assert verdict.tone == "bad"
    assert verdict.headline.startswith("Messages are being lost: 2,720 deliveries failed")
    assert "partner-webhooks keeps orders-events out" in verdict.detail
    assert "orders-dlq" in verdict.detail and "1.5 days" in verdict.detail


def test_only_what_was_read_and_fine_is_said_to_pass(core):
    passing = passing_checks(core.overview())
    assert "shipping-dlq is empty" in passing
    assert not any("dead-letter queue" in check and "Every" in check for check in passing)


def test_the_map_puts_senders_queues_and_readers_in_columns(core):
    found = region_map(core.overview())
    topic, queue, reader = (_box(found, name) for name in ("orders-events", "audit-events", "orders-etl"))
    assert (topic.column, queue.column, reader.column) == (SENDS, LANDS, READS)
    assert topic.tone == "bad" and queue.tone == "bad" and "keeps" in queue.detail
    assert topic.opens == {"service": "messaging", "command": "topic_info", "args": {"name": "orders-events"}}
    refused = [wire for wire in found.wires if wire.target == queue.key]
    assert refused and all(wire.tone == "bad" for wire in refused)
    redrive = next(wire for wire in found.wires if wire.target == _box(found, "orders-dlq").key)
    assert redrive.label == "after 3 tries"
    assert _box(found, "refunds-handler").tone == "bad"


def test_the_map_says_how_much_went_along_each_wire(core):
    found = region_map(core.overview())
    busy = {(wire.source, wire.target): wire.messages for wire in found.wires}
    topic, queue, reader = (_box(found, name).key for name in ("orders-events", "audit-events", "orders-etl"))
    orders, dead, quiet = (_box(found, name) for name in ("orders", "orders-dlq", "s3-upload"))
    assert busy[(topic, queue)] == 18_400 and busy[(orders.key, reader)] == 31_000
    assert busy[(orders.key, dead.key)] == dead.stuck == 42 and orders.stuck == 0
    assert {wire.messages for wire in found.wires if wire.source == quiet.key} == {0}


def test_the_page_holds_the_strip_side_column_and_tabs(client):
    answer = _get(client)
    assert answer.status_code == 200
    page = answer.json()
    numbers = page["numbers"]
    assert (numbers["queues"], numbers["topics"], numbers["rules"]) == (9, 3, 4)
    assert numbers["failed"] == 2_720 and numbers["dead"] == 42 and numbers["unread_queue"] == "email-jobs"
    assert len(numbers["daily"]) == 7
    assert [row["name"] for row in page["dead_letters"]] == ["orders-dlq", "shipping-dlq"]
    assert page["dead_letters"][0]["move_back"].startswith("aws sqs start-message-move-task")
    assert page["waiting"][0]["name"] == "email-jobs" and not page["waiting"][0]["has_reader"]
    assert page["cost"][0]["label"] == "reports-queue" and page["monthly"] > 0
    assert {letin["receiver"] for letin in page["let_in"]} == {"partner-webhooks", "audit-events"}
    assert page["findings"][0]["level"] == "warn"
    assert set(page["tables"]) == {"queues", "topics", "rules", "dead"}
    assert all(table["blocks"] for table in page["tables"].values())


def test_the_page_is_kept_until_read_again(client, core, monkeypatch):
    first = _get(client).json()
    reads = []
    monkeypatch.setattr(core, "overview", lambda **kwargs: reads.append(kwargs) or pytest.fail("read again"))
    assert _get(client).json()["read_at"] == first["read_at"]
    assert not reads


def test_days_out_of_range_is_said_in_words(client):
    answer = _get(client, days=400)
    assert answer.status_code == 400 and "from 1 to 90" in answer.text


def test_the_page_needs_the_token(client):
    assert client.get(ADDRESS).status_code in (401, 403)


def test_an_empty_region_says_so():
    with mock_aws():
        core = MessagingAnalyzer(region="eu-west-2")
        overview = core.overview()
        assert region_verdict(overview, warnings=0).headline.startswith("No queues, topics or rules")
        assert region_map(overview).boxes == []
