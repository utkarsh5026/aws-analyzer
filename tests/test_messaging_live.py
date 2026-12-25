"""
A queue's Right now panel: the pure sentence (messaging/analysis/live.py) and the live feed behind it
(server/queue_live.py), on fake_messaging's acme region in moto.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

from aws_analyzer.messaging import MessagingAnalyzer
from aws_analyzer.messaging.analysis.live import LiveFacts, live_story
from aws_analyzer.messaging.models import Consumer, Queue, QueueSample
from aws_analyzer.server import queue_live as live_module
from aws_analyzer.server.queue_live import queue_reader

from fake_messaging import REGION, seed

START = datetime(2026, 12, 25, 10, tzinfo=timezone.utc)
QUEUE = Queue(name="orders", url="https://sqs/orders")
READER = "arn:aws:lambda:us-east-1:123456789012:function:orders-etl"


def _looks(visible: list[int], working: int = 2, dead: list[int | None] | None = None,
           every: int = 5) -> list[QueueSample]:
    held = dead or [None] * len(visible)
    return [QueueSample(START + timedelta(seconds=every * i), count, working, 0, held[i])
            for i, count in enumerate(visible)]


def _story(looks: list[QueueSample], *, sources: list[str] | None = None, readers: list[Consumer] | None = None):
    return live_story(LiveFacts(QUEUE, sources or [], "orders-dlq", readers), looks)


def test_one_look_names_no_direction():
    story = _story(_looks([12]))
    assert story.headline == "12 messages wait" and story.tone == "" and story.per_minute is None


def test_a_draining_queue_says_when_its_empty():
    story = _story(_looks([100, 90, 80, 70, 60, 50]))
    assert story.tone == "ok" and story.per_minute == -120
    assert story.headline == "Draining: empty in about 25 seconds"


def test_a_batch_that_just_landed_and_drains_isnt_growing():
    story = _story(_looks([15, 15, 160, 150, 140, 130, 120, 110, 100]))
    assert story.headline.startswith("Draining")


def test_a_queue_its_reader_cant_keep_up_with():
    story = _story(_looks([10, 20, 30, 40, 50]))
    assert story.headline == "Growing by 120 a minute" and story.tone == "warn"


def test_a_few_messages_up_and_down_hold_level():
    assert _story(_looks([10, 11, 10, 9, 10, 11, 10])).headline == "Holding level"
    assert _story(_looks([100_000, 99_998, 99_996, 99_994, 99_992])).headline == "Holding level"


@pytest.mark.parametrize("readers, says", [
    (None, "what reads it is running"),
    ([], "No Lambda function reads it"),
    ([Consumer(READER, state="Disabled")], "orders-etl should read it, but its trigger is off"),
    ([Consumer(READER, state="Enabled")], "look at its errors, its throttles"),
])
def test_messages_nobody_takes_say_what_to_check(readers, says):
    story = _story(_looks([8] * 8, working=0), readers=readers)
    assert story.headline == "Nothing is taking its messages" and says in story.detail


def test_messages_that_just_failed_come_first_and_old_ones_dont_count():
    failed = _story(_looks([9, 8, 7], dead=[42, None, 44]))
    assert failed.headline == "2 messages just failed" and failed.failed == 2 and failed.tone == "bad"
    assert "orders-dlq" in failed.detail
    assert _story(_looks([9, 8, 7], dead=[42, 42, 42])).failed == 0


def test_an_empty_queue_is_fine():
    assert _story(_looks([0, 0], working=0)).detail == "None is being worked on."


@pytest.mark.parametrize("held, headline", [
    ([4, 4], "Nothing new has failed"), ([4, 5], "1 more message just failed"), ([4, 0], "4 messages left it"),
    ([0, 0], "Empty: nothing has failed"),
])
def test_a_dead_letter_queue_is_judged_by_what_changes(held, headline):
    assert _story(_looks(held, working=0), sources=["orders"]).headline == headline


@pytest.fixture
def core():
    with mock_aws():
        seed()
        yield MessagingAnalyzer(region=REGION)


def test_the_feed_reads_a_queue_its_failures_and_its_reader(core):
    read = queue_reader(core, "orders")
    first = read()
    assert first["readers"] == ["orders-etl"] and first["dead"] == 42 and first["dead_letter_queue"] == "orders-dlq"
    core.client.send_message(QueueUrl=core.queue_url("orders-dlq"), MessageBody="{}")
    second = read()
    assert second["dead"] == 43 and second["story"]["failed"] == 1
    assert len(second["history"]) == 2 and second["history"][0]["at"] == first["read_at"]
    assert queue_reader(core, "orders-dlq")()["is_catcher"]


def test_the_feed_never_receives_a_message(core):
    called: list[str] = []
    core.client.meta.events.register("before-call.sqs", lambda model, **_: called.append(model.name))
    queue_reader(core, "orders")()
    assert called and "ReceiveMessage" not in called


def test_what_changes_slowly_is_read_once_a_minute(core, monkeypatch):
    reads: list[str] = []
    monkeypatch.setattr(core, "readers_of", lambda queue: reads.append(queue.name) or [])
    read = queue_reader(core, "orders")
    read(), read()
    assert reads == ["orders"]
    monkeypatch.setattr(live_module, "FACTS_SECONDS", 0)
    read()
    assert len(reads) == 2


def test_the_counts_show_without_the_other_permissions(core, monkeypatch):
    def denied(*_args):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "Any")

    for name in ("readers_of", "oldest_age", "sources_of", "dead_letter_queue"):
        monkeypatch.setattr(core, name, denied)
    sample = queue_reader(core, "orders")()
    assert sample["visible"] >= 0 and sample["dead"] is None and sample["oldest_s"] is None and not sample["readers"]
