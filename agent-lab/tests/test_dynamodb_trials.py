"""
Trials of DynamoDB: what read_dynamodb_facts() writes down about the demo's tables, that it reads the items of small
tables only and never says what's in one, and a whole trial of them.
"""

from __future__ import annotations

import pytest
from botocore.exceptions import ClientError
from moto import mock_aws

from agent_lab.demo import demo_agent
from agent_lab.scripted_model import TrialModel
from agent_lab.trials import TrialPlan, TrialProblem, TrialQuestion, TrialRunner, dynamodb_facts, read_dynamodb_facts
from agent_lab.trials.facts import Fact, FactSheet
from agent_lab.trials.questions import Slot, check_question
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.dynamodb import DynamoDBAnalyzer

KINDS = {"look_up", "diagnose", "compare", "advise", "trap"}
SHEET = FactSheet(dynamodb_facts.TABLES, "us-east-1", "2026-12-26T10:00:00+00:00", names=["orders", "user-events"],
                  parts=["by-kind", "by-status", "event_kind"],
                  facts=[Fact("user-events.indexes", "user-events", "user-events has a secondary index: by-kind, global, partition "
                                                                    "key event_kind and sort key sent_at.")])


@pytest.fixture
def core(tables):
    return DynamoDBAnalyzer(region="us-east-1")


def _says(sheet: FactSheet) -> dict[str, str]:
    return {fact.key: fact.says for fact in sheet.facts}


def _refuse(core, monkeypatch, operation: str) -> None:
    """
    Has AWS refuse an operation the analyzer's client calls.
    """
    def refused(**_params):
        raise ClientError({"Error": {"Code": "AccessDeniedException", "Message": "not authorized"}}, operation)

    monkeypatch.setattr(core.client, operation, refused)


def test_the_sheet_says_what_is_true_of_the_region_now(core):
    sheet = read_dynamodb_facts(core)
    says = _says(sheet)

    assert says["region.tables"] == "us-east-1 has 5 DynamoDB tables: counters, feature-flags, orders, sessions, user-events."
    assert "largest first: orders (408 items, 432.9 KB), user-events" in says["region.sizes"]
    assert says["region.throttled_24h"].endswith("most first: user-events (126 requests), sessions (12 requests).")
    assert says["region.unused_24h"].endswith("nothing read or wrote: counters, feature-flags.")
    assert says["region.no_recovery"].endswith("rolled back: orders, sessions, counters, feature-flags.")
    assert says["region.expiring"].endswith("(TTL on): user-events (by expires_at).")
    assert "dearest first: sessions ($33.22), feature-flags" in says["region.costs"]
    assert sheet.looked_at[:2] == ["user-events", "sessions"] and len(sheet.looked_at) == 5 and not sheet.problems


def test_what_an_index_turned_away_is_told_from_what_its_table_did(core):
    says = _says(read_dynamodb_facts(core))
    assert "126 requests to user-events were throttled" in says["user-events.throttled_24h"]
    assert "0 reads and 0 writes on the table itself, 0 reads and 126 writes on its index by-kind" in says["user-events.throttled_24h"]
    assert "by-kind 81,000 read and 0 write units" in says["user-events.used_24h"]
    assert "holds only the keys" in says["user-events.indexes"] and "holds every attribute" in says["orders.indexes"]


def test_a_small_tables_items_are_all_read(core):
    says = _says(read_dynamodb_facts(core))
    assert "408 items of orders were read, all it has" in says["orders.item_sizes"] and "330.0 KB" in says["orders.item_sizes"]
    assert "amount (number in 366 items and string in 1 item)" in says["orders.mixed_types"]
    assert says["orders.shapes_sk"].endswith("ORDER#<number> (367 items), PROFILE (40 items), EXPORT (1 item).")
    assert says["sessions.mixed_types"].startswith("Every attribute of sessions holds one type")


def test_no_items_value_reaches_the_sheet(core):
    told = " ".join(_says(read_dynamodb_facts(core)).values())
    profile = next(item for item in core.iter_items("orders") if item["sk"] == "PROFILE")
    values = [profile["pk"], profile["email"], profile["name"], profile["address"]["city"], "gift wrap", "xxxx"]
    assert not [value for value in values if value in told]


@pytest.mark.parametrize(("limit", "most"), [("SMALL_ITEMS", 100), ("SMALL_BYTES", 10_000)])
def test_a_larger_tables_items_are_left_alone(core, monkeypatch, limit, most):
    read = []
    sample = core.sample
    monkeypatch.setattr(dynamodb_facts, limit, most)
    monkeypatch.setattr(core, "sample", lambda name, *args, **kwargs: read.append(name) or sample(name, *args, **kwargs))
    sheet = read_dynamodb_facts(core)

    assert "orders" not in read and "counters" in read
    assert sheet.get("orders.size") is not None and sheet.get("orders.mixed_types") is None


def test_a_table_short_of_reads_is_not_read(core, monkeypatch):
    read_metrics = core._read_metrics

    def turn_reads_away(report):
        read_metrics(report)
        report.metrics.read_throttles = 5 if report.info.name == "orders" else 0

    monkeypatch.setattr(core, "_read_metrics", turn_reads_away)
    sheet = read_dynamodb_facts(core)
    assert sheet.get("orders.item_sizes") is None and sheet.get("sessions.item_sizes") is not None


def test_a_table_that_grew_past_what_is_read_says_nothing_of_its_items(core, monkeypatch):
    sample = core.sample
    monkeypatch.setattr(core, "sample", lambda name, _most, **kwargs: sample(name, 5, **kwargs))
    sheet = read_dynamodb_facts(core)
    assert sheet.get("orders.item_sizes") is None and not sheet.problems


def test_without_the_permission_to_scan_the_rest_is_still_told(core, monkeypatch):
    _refuse(core, monkeypatch, "scan")
    sheet = read_dynamodb_facts(core)
    assert sheet.get("orders.keys") is not None and sheet.get("orders.attributes") is None
    assert "orders's items: AccessDeniedException" in sheet.problems


def test_a_setting_unread_for_one_table_is_not_compared(core, monkeypatch):
    _refuse(core, monkeypatch, "describe_continuous_backups")
    sheet = read_dynamodb_facts(core)
    assert sheet.get("region.no_recovery") is None and sheet.get("orders.recovery") is None
    assert sheet.get("region.expiring") is not None and "orders's pitr: AccessDeniedException" in sheet.problems


def test_without_cloudwatch_no_tables_use_is_compared(core, monkeypatch):
    def refused(*_args, **_kwargs):
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "not authorized"}}, "GetMetricData")

    monkeypatch.setattr(core, "table_metrics", refused)
    sheet = read_dynamodb_facts(core)
    assert not [key for key in _says(sheet) if key.endswith(("_24h", ".cost", ".costs", ".item_sizes"))]
    assert any("so nothing compares every table's use" in problem for problem in sheet.problems)


def test_the_facts_match_what_the_agents_tools_say(core):
    kit = AgentAnalyzer(region="us-east-1", toolkits=["dynamodb"], chat_model=TrialModel()).toolkit("dynamodb")
    says = _says(read_dynamodb_facts(core))

    for row in kit.find_tables()["tables"]:
        name = row["name"]
        assert f"{row['items']:,} items, {row['size']}" in says[f"{name}.size"]
        assert row["estimated_monthly_cost"] in says[f"{name}.cost"]
        assert (f"{row['throttles_last_day']:,} requests" if row["throttles_last_day"] else "no request") in says[f"{name}.throttled_24h"]
        assert ("is on" if row["point_in_time_recovery"] else "is off") in says[f"{name}.recovery"]
        shape = kit.table_shape(name)
        assert f"{shape['items_read']} items" in says[f"{name}.item_sizes"] and shape["largest_item_size"] in says[f"{name}.item_sizes"]


@pytest.mark.parametrize(("says", "is_kept"), [("The index by-kind finds items by event_kind.", True),
                                               ("The index by-status finds items.", False), ("orders has it too.", False)])
def test_a_point_names_only_the_indexes_its_facts_do(says, is_kept):
    raw = {"question": "Is there a faster way into user-events?", "points": [{"says": says, "facts": ["user-events.indexes"]}]}
    kept = check_question(raw, Slot(1, "diagnose", "user-events"), SHEET, [])
    assert isinstance(kept, TrialQuestion) == is_kept


def test_a_trial_of_dynamodb_is_written_asked_and_marked():
    events = []
    with demo_agent(0) as agent:
        TrialRunner(agent, TrialPlan("dynamodb", 16, seed=2), events.append).run()
    questions = {event.data["question"].number: event.data["question"] for event in events if event.kind == "question"}
    marks = {event.data["number"]: event.data["mark"].verdict for event in events if event.kind == "marked"}
    marker = next(event.data["check"] for event in events if event.kind == "marker")

    assert len(questions) == 16 and {question.kind for question in questions.values()} == KINDS
    assert set(marks.values()) == {"right", "partly", "wrong"} and not marker.mistakes
    assert all(marks[number] == "right" for number, question in questions.items() if question.kind in ("trap", "advise"))


def test_a_region_with_no_tables_has_nothing_to_ask_about():
    with mock_aws():
        agent = AgentAnalyzer(region="us-east-1", toolkits=["dynamodb"], chat_model=TrialModel())
        with pytest.raises(TrialProblem, match="no tables in us-east-1"):
            TrialRunner(agent, TrialPlan("dynamodb"), lambda _event: None).run()
