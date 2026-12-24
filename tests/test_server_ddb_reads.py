"""
The reads a table's page has besides its items a page at a time: a sample spread across the table, a PartiQL SELECT
(src/aws_analyzer/server/ddb_sql.py) and the reads of many items as jobs (src/aws_analyzer/server/ddb_reads.py), on
test_server_ddb_pages' orders table in moto.
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from test_server_ddb_pages import TOKEN, TOKEN_HEADER, _items
from test_server_ddb_pages import client as client

from aws_analyzer.dynamodb import DynamoDBAnalyzer
from aws_analyzer.server import ddb_reads
from aws_analyzer.server.jobs import Job

HEADERS = {TOKEN_HEADER: TOKEN}
ITEMS = 61


def _sql(client: TestClient, statement: str, **params: object) -> dict:
    answer = client.get("/api/dynamodb/partiql/orders", params={"statement": statement, **params}, headers=HEADERS)
    return {"status_code": answer.status_code, **answer.json()}


def _read(client: TestClient, **asked: object) -> dict:
    """
    A read's events by kind, once it's done.
    """
    started = client.post("/api/dynamodb/reads", json={"table": "orders", **asked}, headers=HEADERS)
    assert started.status_code == 200, started.text
    events = client.get(f"/api/jobs/{started.json()['id']}/events", params={"token": TOKEN}, headers=HEADERS).text
    lines = [line.split(": ", 1)[1] for line in events.splitlines() if line.startswith(("event: ", "data: "))]
    return {kind: json.loads(data) for kind, data in zip(lines[::2], lines[1::2])}


def test_a_sample_is_spread_across_the_table_and_has_no_next_page(client):
    page = _items(client, spread="true")
    assert page["operation"] == "sample" and page["next"] == ""
    assert page["call"].startswith("ui.sample('orders'")
    assert all(row["key"] for row in page["rows"]) and page["scanned"] == len(page["rows"])


def test_a_select_finds_items_that_open(client):
    page = _sql(client, 'SELECT * FROM "orders" WHERE pk = ?', values='["USER#2"]')
    assert page["operation"] == "sql" and len(page["rows"]) == 1
    assert page["call"] == "ui.sql('SELECT * FROM \"orders\" WHERE pk = ?', 'USER#2')"
    opened = client.get("/api/dynamodb/item/orders", params={"key": page["rows"][0]["key"]}, headers=HEADERS)
    assert opened.status_code == 200


def test_rows_without_the_whole_key_dont_open(client):
    page = _sql(client, 'SELECT status FROM "orders" WHERE pk = ?', values='["USER#1"]')
    assert page["rows"] and not any(row["key"] for row in page["rows"])


@pytest.mark.parametrize("statement", [
    'DELETE FROM "orders" WHERE pk = \'USER#1\'', 'UPDATE "orders" SET a = 1', "INSERT INTO \"orders\" VALUE {'pk': 'x'}",
    "EXISTS(SELECT * FROM \"orders\")", " ",
])
def test_nothing_but_a_select_is_sent(client, statement, monkeypatch):
    monkeypatch.setattr(DynamoDBAnalyzer, "sql", lambda *_, **__: pytest.fail("the statement was sent"))
    refused = _sql(client, statement)
    assert refused["status_code"] == 400 and "Only a SELECT" in refused["message"]


def test_values_that_cant_be_read_say_so(client):
    assert "JSON list" in _sql(client, 'SELECT * FROM "orders"', values="USER#1")["message"]


def test_a_count_reads_every_item_and_a_filter_counts_what_matches(client):
    found = _read(client, kind="count")["found"]
    assert found["matched"] == found["scanned"] == ITEMS and found["is_whole"] and not found["is_stopped"]
    assert found["read_units"] > 0 and found["cost"] > 0
    failed = _read(client, kind="count", where='[["status", "=", "failed"]]')["found"]
    assert failed["matched"] == 3 and failed["scanned"] == ITEMS


def test_values_are_counted_commonest_first_with_whats_missing(client):
    found = _read(client, kind="values", attribute="status")["found"]
    assert [(value["text"], value["items"]) for value in found["values"]] == [("paid", 57), ("failed", 3)]
    assert found["missing"] == 1 and found["distinct"] == 2


def test_the_largest_items_come_with_the_key_that_opens_them(client):
    found = _read(client, kind="largest")["found"]
    assert found["largest"][0]["name"] == "USER#2 / PROFILE"
    assert json.loads(found["largest"][0]["key"]) == {"pk": {"S": "USER#2"}, "sk": {"S": "PROFILE"}}
    partial = _read(client, kind="largest", limit=10)["found"]
    assert partial["scanned"] == 10 and not partial["is_whole"]


def test_what_cant_be_read_is_said_before_or_in_a_note(client):
    for asked in ({"kind": "everything"}, {"kind": "values"}, {"kind": "count", "limit": 0},
                  {"kind": "count", "where": "nonsense"}):
        refused = client.post("/api/dynamodb/reads", json={"table": "orders", **asked}, headers=HEADERS)
        assert refused.status_code == 400 and refused.json()["message"]
    events = _read(client, kind="count", table="gone")
    assert "ResourceNotFoundException" in events["note"]["text"] and events["done"]["state"] == "failed"


@pytest.mark.parametrize("kind", ddb_reads.READ_KINDS)
def test_a_stopped_read_keeps_what_it_found_so_far(client, kind):
    job = Job("dynamodb", kind, "read", {}, shown=False)
    job.stop.set()
    asked = ddb_reads.ReadAsked(kind=kind, table="orders", attribute="status")
    found = ddb_reads.read_table(DynamoDBAnalyzer(region="us-east-1"), asked, job)
    assert found.is_stopped and not found.is_whole


def test_reads_arent_listed_with_the_commands_run(client):
    _read(client, kind="count")
    assert client.get("/api/jobs", headers=HEADERS).json() in ([], {"jobs": []})
