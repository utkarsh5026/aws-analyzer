"""
Tests of the DynamoDB table page's query advisor and code to copy: the ways a need can be asked and why others can't, the
index it suggests, and snippets that find the same items when they're run (Python as written, the CLI's expressions through
boto3's client).
"""

from __future__ import annotations

import json
import shlex
from decimal import Decimal

import boto3
import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.dynamodb import (
    DYNAMODB_PRICES, DynamoDBAnalyzer, DynamoDBView, IndexInfo, Known, Need, TableInfo, TableMetrics, design_index,
    from_dynamo_item, scan_units, to_dynamo, ways_to_ask,
)
from aws_analyzer.dynamodb.advisor import advice_verdict, with_sampled_size
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

TOKEN = "t0ken-for-tests"
REGION = "us-east-1"
ORDERS = 60
MANY = 600


def _put_all(table: str, items: list[dict]) -> None:
    with boto3.resource("dynamodb", REGION).Table(table).batch_writer() as writer:
        for item in items:
            writer.put_item(Item=item)


def _seed() -> None:
    client = boto3.client("dynamodb", REGION)
    client.create_table(
        TableName="orders", BillingMode="PAY_PER_REQUEST",
        KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
        AttributeDefinitions=[{"AttributeName": name, "AttributeType": "S"} for name in ("pk", "sk", "status", "created")],
        GlobalSecondaryIndexes=[{"IndexName": "by-status", "Projection": {"ProjectionType": "ALL"},
                                 "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"},
                                               {"AttributeName": "created", "KeyType": "RANGE"}]}])
    _put_all("orders", [
        {"pk": f"USER#{number % 4}", "sk": f"ORDER#{number:03d}", "status": "failed" if number < 3 else "paid",
         "created": f"2026-01-{number % 28 + 1:02d}", "total": number, "code": str(number), "name": "it's \"one\"",
         "customer": f"C{number}", "address": {"city": "Pune" if number % 2 else "Oslo"}}
        for number in range(ORDERS)])
    client.create_table(
        TableName="events", BillingMode="PROVISIONED",
        ProvisionedThroughput={"ReadCapacityUnits": 20, "WriteCapacityUnits": 10},
        KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}, {"AttributeName": "at", "KeyType": "RANGE"}],
        AttributeDefinitions=[{"AttributeName": name, "AttributeType": "N"} for name in ("id", "at")])
    _put_all("events", [{"id": 1, "at": at, "kind": "click", "note": "x" * 400} for at in range(MANY)])


@pytest.fixture
def client():
    with mock_aws():
        _seed()
        view = DynamoDBView(DynamoDBAnalyzer(region=REGION), mode="html", progress="off")
        runner = ReportRunner(Settings(region=REGION), views={"dynamodb": view})
        yield TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _get(client: TestClient, path: str, **params: object):
    return client.get(f"/api/dynamodb/{path}", params=params, headers={TOKEN_HEADER: TOKEN})


def _advice(client: TestClient, table: str, known: list, **params: object) -> dict:
    answer = _get(client, f"advice/{table}", known=json.dumps(known), **params)
    assert answer.status_code == 200, answer.text
    return answer.json()


def _code(snippets: list[dict], language: str) -> str:
    return next(each["code"] for each in snippets if each["language"] == language)


def _run_python(code: str) -> list[dict]:
    """
    What a Python snippet finds when it's run as written.
    """
    names: dict = {}
    exec(code, names)
    return [names["item"]] if "item" in names else names["items"]


def _run_cli(code: str) -> list[dict]:
    """
    What a CLI snippet's options find, given to the client method they're for.
    """
    words = shlex.split(code.replace("\\\n", " "))
    options = dict(zip(words, words[1:]))
    asked = {"TableName": options["--table-name"]}
    client = boto3.client("dynamodb", options["--region"])
    if words[2] == "get-item":
        return [from_dynamo_item(client.get_item(Key=json.loads(options["--key"]), **asked)["Item"])]
    for option, name in (("--index-name", "IndexName"), ("--key-condition-expression", "KeyConditionExpression"),
                         ("--filter-expression", "FilterExpression")):
        if option in options:
            asked[name] = options[option]
    for option, name in (("--expression-attribute-names", "ExpressionAttributeNames"),
                         ("--expression-attribute-values", "ExpressionAttributeValues")):
        if option in options:
            asked[name] = json.loads(options[option])
    if "--no-scan-index-forward" in words:
        asked["ScanIndexForward"] = False
    if "--limit" in options:
        asked["Limit"] = int(options["--limit"])
    found = client.query(**asked) if words[2] == "query" else client.scan(**asked)
    return [from_dynamo_item(item) for item in found["Items"]]


def _sort_keys(items: list[dict]) -> list[str]:
    return [item["sk"] for item in items]


@pytest.mark.parametrize("asked", [
    {"partition": "USER#1"},
    {"partition": "USER#1", "op": "begins_with", "sort": "ORDER#01", "descending": True},
    {"partition": "paid", "index": "by-status", "op": ">=", "sort": "2026-01-20"},
    {"partition": "USER#1", "where": [["total", ">", "10.5"], ["address.city", "=", "Pune"], ["gone", "not_exists", ""]]},
    {"where": [["code", "=", "42"], ["name", "contains", "it's"]]},
    {"where": [["code", "!=", "42"], ["total", "type", "N"], ["name", "begins_with", "it's \""]]},
    {},
])
def test_the_code_to_copy_finds_the_items_the_page_shows(client, asked):
    where = asked.get("where")
    page = _get(client, "items/orders", **{**asked, "where": json.dumps(where) if where else ""}).json()
    shown = [json.loads(row["key"])["sk"]["S"] for row in page["rows"]]
    python = _sort_keys(_run_python(_code(page["snippets"], "python")))
    assert python[:len(shown)] == shown and (page["next"] or len(python) == len(shown))
    assert _sort_keys(_run_cli(_code(page["snippets"], "shell")))[:len(shown)] == shown


def test_reserved_words_and_quotes_are_safe_in_every_language(client):
    page = _get(client, "items/orders", where=json.dumps([["name", "=", "it's \"one\""], ["status", "=", "paid"]])).json()
    javascript = _code(page["snippets"], "javascript")
    assert 'FilterExpression: "#name = :name AND #status = :status"' in javascript
    assert '":name": "it\'s \\"one\\""' in javascript and "paginateScan" in javascript


def test_an_open_item_and_a_sample(client):
    row = _get(client, "items/orders", partition="USER#1").json()["rows"][0]
    snippets = _get(client, "item/orders", key=row["key"]).json()["snippets"]
    assert _run_python(_code(snippets, "python"))[0]["sk"] == "ORDER#001" == _run_cli(_code(snippets, "shell"))[0]["sk"]
    assert "GetCommand" in _code(snippets, "javascript")
    assert _get(client, "items/orders", spread=True).json()["snippets"] == []


def test_a_whole_key_is_a_get(client):
    advice = _advice(client, "orders", [["pk", "=", "USER#1"], ["sk", "=", "ORDER#001"]])
    assert advice["verdict"]["headline"] == "Get it by its key" and advice["index"] is None
    best = advice["ways"][0]
    assert best["kind"] == "get" and best["measured"]["items"] == 1
    assert _run_python(_code(best["snippets"], "python"))[0]["total"] == 1


def test_the_newest_of_an_index_stops_at_the_count(client):
    advice = _advice(client, "orders", [["status", "=", "paid"]], order="created", descending=True, count=2)
    best = advice["ways"][0]
    assert (best["index"], best["is_ordered"], best["measured"]) == (
        "by-status", True, {"items": 2, "scanned": 2, "read_units": best["measured"]["read_units"], "is_partial": False})
    assert best["asked"]["descending"] is True
    found = _run_python(_code(best["snippets"], "python"))
    assert [item["created"] for item in found] == ["2026-01-28"] * 2 == [i["created"] for i in _run_cli(_code(best["snippets"], "shell"))]
    assert advice["refused"] == [{"index": "", "why": "it needs an exact pk, which you don't have"}]
    assert advice["index"] is None and "moment behind" in " ".join(best["notes"])


def test_the_way_that_reads_the_least_comes_first(client):
    advice = _advice(client, "orders", [["pk", "=", "USER#1"], ["status", "=", "failed"]])
    assert [(way["index"], way["measured"]["scanned"]) for way in advice["ways"]] in (
        [("by-status", 3), ("", 15)], [("", 15), ("by-status", 3)])
    units = [way["measured"]["read_units"] for way in advice["ways"]]
    assert units == sorted(units) and advice["spent"] >= sum(units)
    assert advice["ways"][0]["filters"]


def test_a_need_with_no_key_gets_a_scan_and_an_index(client):
    advice = _advice(client, "orders", [["customer", "=", "C7"]], order="created", descending=True)
    [scan] = advice["ways"]
    assert scan["measured"]["items"] == 1 and scan["measured"]["scanned"] > 1 and not scan["measured"]["is_partial"]
    assert scan["notes"] == ["They don't come back in created order: sort them in your code."]
    assert scan["kind"] == "scan" and [i["customer"] for i in _run_python(_code(scan["snippets"], "python"))] == ["C7"]
    idea = advice["index"]
    assert (idea["name"], idea["partition_key"], idea["sort_key"], idea["sort_type"]) == (
        "by-customer-created", "customer", "created", "S")
    assert "customer" in advice["attributes"]

    command = shlex.split(idea["command"])
    definitions = [dict(pair.split("=") for pair in word.split(",")) for word in command if word.startswith("AttributeName=")]
    updates = json.loads(command[command.index("--global-secondary-index-updates") + 1])
    boto3.client("dynamodb", REGION).update_table(TableName="orders", AttributeDefinitions=definitions,
                                                  GlobalSecondaryIndexUpdates=updates)
    assert [i["customer"] for i in _run_python(_code(advice["index_snippets"], "python"))] == ["C7"]
    _get(client, "tables/orders", refresh=True)
    after = _advice(client, "orders", [["customer", "=", "C7"]], order="created")
    assert after["ways"][0]["index"] == "by-customer-created" and after["index"] is None


def test_a_filter_that_throws_most_of_it_away_gets_an_index_too(client):
    advice = _advice(client, "events", [["id", "=", "1"], ["kind", "=", "sale"]])
    best = advice["ways"][0]
    assert best["measured"]["scanned"] == MANY and best["measured"]["items"] == 0
    assert advice["index"]["partition_key"] in ("id", "kind") and advice["scan_cost"] is None
    assert "ProvisionedThroughput" in advice["index"]["command"]
    assert any("took only 1 value" in note for note in advice["index"]["notes"])


@pytest.mark.parametrize("known, words", [
    ([], "Say one thing you know"), ([["pk", "=", ""]], "Give an example value for pk"),
    ([["pk", "=", "a"], ["pk", "<", "b"]], "One condition per attribute"), ([["pk", "like", "a"]], "can't be compared"),
])
def test_a_need_that_cant_be_read_says_so(client, known, words):
    answer = _get(client, "advice/orders", known=json.dumps(known))
    assert answer.status_code == 400 and words in answer.json()["message"]


def test_a_number_key_given_as_words_and_a_missing_table(client):
    answer = _get(client, "advice/events", known='[["id", "=", "one"]]')
    assert answer.status_code == 400 and "id is a number key" in answer.json()["message"]
    assert _get(client, "advice/nope", known='[["id", "=", "1"]]').status_code == 404
    assert _get(client, "advice/orders", known="nonsense").status_code == 400


def test_cloudwatch_refused_leaves_the_writes_cost_out(client, monkeypatch):
    def refuse(*_: object, **__: object) -> None:
        raise ClientError({"Error": {"Code": "AccessDenied", "Message": "no"}}, "GetMetricData")

    monkeypatch.setattr(DynamoDBAnalyzer, "table_metrics", refuse)
    assert _advice(client, "orders", [["customer", "=", "C7"]])["index"]["writes_monthly"] is None


def _table(**settings: object) -> TableInfo:
    return TableInfo("t", partition_key="pk", sort_key="sk", attribute_types={"pk": "S", "sk": "S"},
                     billing_mode="PAY_PER_REQUEST", **settings)


def _need(*known: tuple, **options: object) -> Need:
    return Need(tuple(Known(*each) for each in known), **options)


def test_an_index_that_cant_answer_says_why():
    info = _table(indexes=[
        IndexInfo("keys-only", "global", "status", projection="KEYS_ONLY"),
        IndexInfo("building", "global", "status", backfilling=True),
        IndexInfo("without", "global", "status", "gone"),
        IndexInfo("ranged", "global", "total")])
    ways, refused = ways_to_ask(info, _need(("status", "=", "paid"), ("total", ">", "3"), ("gone", "not_exists")))
    assert ways == []
    assert {each.index: each.why for each in refused} == {
        "": "it needs an exact pk, which you don't have", "keys-only": "it doesn't copy total, so it can't check it",
        "building": "it isn't ready yet", "without": "every item in it has a gone",
        "ranged": "it needs one exact total, not a range or a part of it"}


def test_what_dynamodb_leaves_to_the_program_is_said():
    [way], _ = ways_to_ask(_table(), _need(("pk", "=", "a"), ("sk", "contains", "x"), order_by="created"))
    assert [each.attribute for each in way.in_code] == ["sk"] and not way.filters and not way.is_ordered
    assert "sort in your code" in way.notes[0] and "check it in your code" in way.notes[1]


def test_few_items_with_an_attribute_isnt_a_hot_key():
    items = [{"pk": str(at), "sk": "s", **({"mail": f"{at}@x"} if at < 5 else {})} for at in range(100)]
    idea, _ = design_index(_table(), _need(("mail", "=", "1@x")), items, DYNAMODB_PRICES)
    assert idea.notes == []


def test_an_index_never_sorts_by_what_should_be_missing():
    items = [{"pk": str(at), "sk": "s", "mail": "a", "gone": "x"} for at in range(30)]
    need = _need(("mail", "=", "a"), ("gone", "not_exists"), order_by="gone")
    assert design_index(_table(), need, items, DYNAMODB_PRICES)[0].sort_key == ""


def test_an_index_never_sorts_by_what_its_items_dont_have():
    profiles = [{"pk": str(at), "sk": "PROFILE", "mail": f"{at}@x"} for at in range(10)]
    orders = [{"pk": str(at), "sk": f"ORDER#{at}", "created": "2026-01-01"} for at in range(90)]
    need = _need(("mail", "=", "1@x"), order_by="created")
    idea, _ = design_index(_table(item_count=100, size_bytes=1000), need, profiles + orders, DYNAMODB_PRICES)
    assert (idea.partition_key, idea.sort_key, idea.items) == ("mail", "", 10)


def test_a_size_of_zero_isnt_a_free_scan():
    info = _table(size_bytes=0, item_count=1000)
    assert scan_units(info) is None
    sized = with_sampled_size(info, [{"pk": "a", "sk": "b" * 1000}])
    assert scan_units(sized) == pytest.approx(1000 * 1005 / 4096 / 2, rel=0.01)


def test_no_index_helps_a_range_or_a_nested_attribute():
    items = [{"pk": "a", "sk": str(at), "address": {"city": "Pune"}, "total": at} for at in range(30)]
    assert "exactly" in design_index(_table(), _need(("total", ">", "3")), items, DYNAMODB_PRICES)[1]
    assert "nested" in design_index(_table(), _need(("address.city", "=", "Pune")), items, DYNAMODB_PRICES)[1]


def test_an_index_costs_its_share_of_the_table():
    info = _table(item_count=1_000_000, size_bytes=2 * 1024**3)
    items = [{"pk": str(at), "sk": "s", **({"mail": f"{at}@x"} if at % 2 else {})} for at in range(100)]
    metrics = TableMetrics("t", 24, 300, write_units=100_000.0)
    idea, _ = design_index(info, _need(("mail", "=", "1@x")), items, DYNAMODB_PRICES, metrics)
    assert idea.items == 500_000 and idea.storage_monthly == pytest.approx(0.25)
    assert idea.writes_monthly == pytest.approx(50_000 * 0.625 / 1e6 * 730 / 24)
    assert idea.build_cost == pytest.approx(500_000 * 3 * 0.625 / 1e6)
    assert advice_verdict(info, None, idea).tone == "warn"
    assert advice_verdict(_table(size_bytes=1000), None, idea).tone == ""


def test_numbers_and_bytes_keep_their_type_in_a_key():
    from aws_analyzer.dynamodb import get_snippets

    python, shell, javascript = (each.code for each in get_snippets("t", {"n": 2**60 + 1, "b": b"\x00\x01"}))
    assert '"n": 1152921504606846977, "b": b\'\\x00\\x01\'' in python
    assert json.dumps({"n": to_dynamo(2**60 + 1), "b": {"B": "AAE="}}) in shell
    assert "{ \"n\": 1.5 }" in get_snippets("t", {"n": Decimal("1.5")})[2].code
    assert '"n": 1152921504606846977n' in javascript and "region" not in javascript
