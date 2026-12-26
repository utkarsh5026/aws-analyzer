"""
SQS, SNS and EventBridge's page as data (src/aws_analyzer/server/messaging_pages.py, its route and the pure
messaging/analysis/region.py behind it), on fake_messaging's acme region in moto: the verdict, the strip, the map,
what passed, the side column's rows, the tabs' lists, each queue's, topic's
and rule's own page, and how bad input and a region with nothing in it come back.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.messaging import MessagingAnalyzer, MessagingView
from aws_analyzer.messaging.analysis.listing import listings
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


def test_the_page_holds_the_strip_side_column_and_lists(client):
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
    assert "tables" not in page and set(page["lists"]["verdicts"]) == {"queues", "topics", "rules", "dead_letters"}


def _thing(client: TestClient, kind: str, name: str, **params: object):
    return client.get("/api/messaging/thing", params={"kind": kind, "name": name, **params},
                      headers={TOKEN_HEADER: TOKEN})


def test_the_lists_put_what_needs_a_look_first(client):
    lists = _get(client).json()["lists"]
    standing = {row["name"]: (row["status"], row["tone"]) for row in [*lists["queues"], *lists["topics"], *lists["rules"]]}
    assert lists["queues"][0]["name"] == "orders-dlq" and standing["orders-dlq"] == ("holds failures", "bad")
    assert standing["partner-webhooks"] == ("keeps senders out", "bad")
    assert standing["email-jobs"] == ("about to expire", "warn")
    assert standing["orders"] == ("keeps up", "ok") and standing["shipping-dlq"] == ("empty", "ok")
    assert standing["orders-events"] == ("losing messages", "bad") and standing["ops-alarms"][0] == "not confirmed"
    assert standing["shop/refund-requested"] == ("turned off", "warn") and standing["s3-upload"][1] == ""
    orders = next(row for row in lists["queues"] if row["name"] == "orders")
    assert (orders["readers"], orders["senders"], orders["dlq"]) == (["orders-etl"], ["s3-upload"], "orders-dlq")
    assert len(orders["daily"]) == 7 and orders["sent"] == 31_000


def test_a_dead_letter_queues_arrivals_arent_claimed(client):
    dead = _get(client).json()["lists"]["queues"][0]
    assert dead["sent"] is None and dead["daily"] == []
    story = _thing(client, "queue", "orders-dlq").json()["story"]
    assert not any(number["label"].startswith("Came in") for number in story["strip"])


def test_each_tab_opens_with_its_own_sentence(client):
    verdicts = _get(client).json()["lists"]["verdicts"]
    assert verdicts["queues"]["headline"] == "4 of 9 queues need a look"
    assert "partner-webhooks and audit-events turn it away" in verdicts["topics"]["detail"]
    assert "shop/refund-requested is turned off" in verdicts["rules"]["detail"]
    assert verdicts["dead_letters"]["headline"] == "42 messages failed for good and wait in orders-dlq"


def test_a_dead_letter_queue_says_whose_logs_say_why(client):
    dead = _get(client).json()["dead_letters"][0]
    assert dead["failed_in"] == ["orders-etl"] and dead["findings"][0]["level"] == "warn"


def test_a_queues_page_tells_its_story(client):
    page = _thing(client, "queue", "orders").json()
    story = page["story"]
    assert story["verdict"]["headline"].endswith("wait in orders-dlq") and story["verdict"]["tone"] == "warn"
    assert [each["name"] for each in story["after"]] == ["orders-etl"]
    assert story["after"][0]["opens"]["service"] == "lambda_functions"
    assert {setting["name"] for setting in story["settings"]} >= {"Visibility timeout", "Kept for", "After failing"}
    here = [box["name"] for box in page["map"]["boxes"] if box["is_here"]]
    assert here == ["orders"]
    assert {box["name"] for box in page["map"]["boxes"]} == {"s3-upload", "orders", "orders-etl", "orders-dlq"}


def test_a_topics_page_says_who_turns_it_away_and_how_to_let_it_in(client):
    page = _thing(client, "topic", "orders-events").json()
    assert page["story"]["verdict"]["headline"].startswith("partner-webhooks and audit-events turn away")
    assert [each["status"] for each in page["story"]["after"][:2]] == ["turns it away", "turns it away"]
    assert {letin["receiver"] for letin in page["let_in"]} == {"partner-webhooks", "audit-events"}
    shipping = next(each for each in page["story"]["after"] if each["name"] == "shipping-updates")
    assert shipping["source"] and ["What fails", "goes to shipping-dlq"] in shipping["facts"]


def test_a_rule_on_its_own_bus_is_named_with_it(client):
    page = _thing(client, "rule", "shop/order-placed").json()
    assert page["name"] == "shop/order-placed" and page["story"]["source"]["source"] == ["shop.orders"]
    assert page["story"]["settings"][0]["value"].startswith("OrderPlaced events from shop.orders")


def test_a_name_that_isnt_there_offers_the_closest(client):
    answer = _thing(client, "queue", "order")
    assert answer.status_code == 404 and "orders" in answer.text
    assert _thing(client, "queue", "orders-events").status_code == 404
    assert _thing(client, "bucket", "orders").status_code == 400


def test_a_name_alone_finds_its_kind(client):
    page = _thing(client, "any", "orders-events").json()
    assert (page["kind"], page["name"]) == ("topic", "orders-events")
    bus = _thing(client, "any", "shop")
    assert bus.status_code == 404 and "Rules tab" in bus.text


def test_a_things_page_reads_nothing_more(client, core, monkeypatch):
    _get(client)
    monkeypatch.setattr(core, "overview", lambda **kwargs: pytest.fail("read again"))
    assert _thing(client, "queue", "orders").status_code == 200


def test_an_empty_region_has_a_sentence_for_every_tab():
    with mock_aws():
        lists = listings(MessagingAnalyzer(region="eu-west-2").overview(), [], {})
    assert all(verdict.headline.startswith("No ") for verdict in lists.verdicts.values())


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


def test_nim_answers_why_a_queues_messages_are_stuck(client):
    def questions(name: str) -> list[str]:
        params = {"kind": "queue", "name": name}
        page = client.get("/api/messaging/thing", params=params, headers={TOKEN_HEADER: TOKEN}).json()
        return [answer["question"] for answer in page["answers"]]

    assert questions("orders-dlq") == ["Why did they fail?", "Is it serious?"]
    assert questions("shipping-updates") == []
