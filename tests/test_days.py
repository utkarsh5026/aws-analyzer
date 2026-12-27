"""
Windows of whole UTC days (_kit/days.py), then every page that reads one, for days that are over: on the made-up
account in a process of its own, as test_demo.py does.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from aws_analyzer._kit import days as daysmod
from aws_analyzer._kit.days import (day_end, days_covered, hours_window, is_past, last_days, listed_window, over_days,
                                    read_until)
from aws_analyzer.server.list_windows import ListWindow, WindowReads

ROOT = Path(__file__).resolve().parents[1]
CHECK_SECONDS = 180
NOW = datetime(2026, 12, 1, 15, 20, tzinfo=timezone.utc)
NOV_9 = date(2026, 11, 9)
PAST_DAYS = 5

PAGES = {
    "vpc": "vpc/vpcs/acme-prod",
    "messaging": "messaging/overview",
    "queue": "messaging/thing?kind=queue&name=orders",
    "api": "apigateway/apis/orders-api",
    "api changes": "apigateway/api-checks/changes/orders-api",
    "state machine": "stepfunctions/machines/order-fulfilment",
    "executions": "stepfunctions/executions/order-fulfilment",
    "failures": "stepfunctions/failures/order-fulfilment",
    "function": "lambda_functions/functions/orders-etl",
    "ecs": "ecs/service?ref=prod/checkout-api",
    "redshift": "redshift/warehouse?ref=cluster/orders-dw",
    "rds": "rds/database?ref=cluster/checkout",
    "endpoints": "sagemaker_env/endpoints",
    "table": "dynamodb/tables/orders",
    "syncs": "bedrock_kb/kbs/support-docs/syncs",
    "every function": "lambda_functions/functions?step=numbers",
    "every state machine": "stepfunctions/machines?step=numbers",
    "every API": "apigateway/apis?step=numbers",
    "every VPC": "vpc/vpcs?step=traffic",
    "every table": "dynamodb/tables?step=numbers",
    "every ECS service": "ecs/services?step=usage",
    "every warehouse": "redshift/warehouses?step=usage",
    "every database": "rds/databases?step=usage",
    "every Glue job": "glue/jobs?step=runs",
    "every log group": "cloudwatch_logs/groups?step=activity",
}
LISTS = ["table", "syncs", *(name for name in PAGES if name.startswith("every "))]
TOO_MANY_DAYS = 400

SERVED = '''
import json, sys
from starlette.testclient import TestClient
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.demo import demo_account
from aws_analyzer.server.runner import ReportRunner, Settings

asked = json.loads(sys.argv[1])
with demo_account() as scene:
    runner = ReportRunner(Settings(region="us-east-1"), views=scene.views)
    client = TestClient(create_app(runner, "t", agent=scene.agent), headers={TOKEN_HEADER: "t"})
    found = {}
    for name, address in asked.items():
        answer = client.get("api/" + address)
        found[name] = [answer.status_code, answer.json()]
print("FOUND" + json.dumps(found))
'''


@pytest.fixture(autouse=True)
def the_first_of_december(monkeypatch):
    monkeypatch.setattr(daysmod, "_utcnow", lambda: NOW)


def _asking(address: str, *, days: int, until: date) -> str:
    return f"{address}{'&' if '?' in address else '?'}days={days}&until={until}"


@pytest.fixture(scope="module")
def last_past_day() -> date:
    return datetime.now(timezone.utc).date() - timedelta(days=3)


@pytest.fixture(scope="module")
def answers(last_past_day) -> dict:
    """
    What every page answered for five days that ended three days ago, and for a day that hasn't come.
    """
    asked = {name: _asking(address, days=PAST_DAYS, until=last_past_day) for name, address in PAGES.items()}
    tomorrow = last_past_day + timedelta(days=5)
    asked |= {f"{name}, too soon": _asking(address, days=1, until=tomorrow) for name, address in PAGES.items()}
    asked |= {f"{name}, too long": _asking(PAGES[name], days=TOO_MANY_DAYS, until=last_past_day) for name in LISTS}
    env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
    ran = subprocess.run([sys.executable, "-c", SERVED, json.dumps(asked)], env=env, capture_output=True, text=True,
                         timeout=CHECK_SECONDS)
    assert ran.returncode == 0, ran.stderr[-3000:]
    return json.loads(ran.stdout.partition("FOUND")[2])


def test_a_window_is_whole_days_up_to_its_last():
    midnight = datetime(2026, 11, 10, tzinfo=timezone.utc)
    assert day_end(NOV_9) == midnight
    assert hours_window(7, NOV_9) == (midnight - timedelta(days=7), midnight)
    assert listed_window(7, NOV_9) == (midnight - timedelta(days=7), midnight)


def test_a_window_up_to_now_stops_at_now():
    assert not is_past(None) and not is_past(NOW.date())
    assert day_end() == day_end(NOW.date()) == datetime(2026, 12, 2, tzinfo=timezone.utc)
    assert hours_window(1)[1] == hours_window(1, NOW.date())[1] == datetime(2026, 12, 1, 16, tzinfo=timezone.utc)
    assert listed_window(7) == (NOW - timedelta(days=7), None)
    assert listed_window(1, NOW.date()) == (datetime(2026, 12, 1, tzinfo=timezone.utc), None)


def test_todays_part_counts_as_a_part_in_a_months_estimate():
    assert days_covered(7) == days_covered(7, NOV_9) == 7
    assert days_covered(1, NOW.date()) == pytest.approx(15.33 / 24, abs=0.01)


def test_a_window_in_words():
    assert last_days(7) == last_days(7, NOW.date()) == "the last 7 days"
    assert last_days(1) == "the last day"
    assert last_days(7, NOV_9) == over_days(7, NOV_9) == "the 7 days to Nov 9"
    assert last_days(1, NOV_9) == "the day of Nov 9"
    assert last_days(3, date(2025, 12, 30)) == "the 3 days to Dec 30, 2025"


def test_a_last_day_is_read_or_says_why_it_cant_be():
    assert read_until("") is None
    assert read_until("2026-11-09") == NOV_9
    for text, why in (("last week", "last day to read"), ("2026-12-02", "hasn't come yet"), ("2024-01-01", "too far")):
        with pytest.raises(ValueError, match=why):
            read_until(text)
    with pytest.raises(ValueError, match="90 days"):
        read_until("2026-08-01", keeps=90)


@pytest.mark.parametrize("name", PAGES)
def test_a_page_reads_days_that_are_over(answers, last_past_day, name):
    status, page = answers[name]
    assert status == 200, page
    assert (page["sync_days" if name == "syncs" else "days"], page["until"]) == (PAST_DAYS, str(last_past_day))


@pytest.mark.parametrize("name", PAGES)
def test_a_day_that_hasnt_come_is_refused_in_words(answers, name):
    status, said = answers[f"{name}, too soon"]
    assert status == 400 and "hasn't come yet" in said["message"]


@pytest.mark.parametrize("name", LISTS)
def test_more_days_than_a_list_reads_are_refused_in_words(answers, name):
    status, said = answers[f"{name}, too long"]
    assert status == 400 and "days= is 1 to" in said["message"]


def test_the_syncs_of_days_that_are_over_leave_out_the_newer_ones(answers, last_past_day):
    page = answers["syncs"][1]
    assert page["newest_sync"]
    assert all(sync["started"][:10] <= str(last_past_day) for sync in page["history"])


def test_a_list_keeps_what_it_read_for_each_window():
    reads = WindowReads(kept_for=60)
    kept = [reads.keep(ListWindow(days), SimpleNamespace(seconds_at=time.monotonic())) for days in range(1, 9)]
    assert reads.fresh(ListWindow(8)) is kept[-1]
    assert reads.fresh(ListWindow(8, NOV_9)) is None and reads.fresh(ListWindow(1)) is None
    reads.keep(ListWindow(8), SimpleNamespace(seconds_at=time.monotonic() - 61))
    assert reads.fresh(ListWindow(8)) is None


@pytest.mark.parametrize("name", ["vpc", "api", "function", "state machine", "redshift", "rds"])
def test_nothing_after_the_last_day_is_counted(answers, last_past_day, name):
    def moments(value):
        if isinstance(value, dict):
            for key, inner in value.items():
                yield from [inner] if key == "day" and isinstance(inner, str) else moments(inner)
        elif isinstance(value, list):
            for inner in value:
                yield from moments(inner)

    first = last_past_day - timedelta(days=PAST_DAYS - 1)
    assert all(str(first) <= day[:10] <= str(last_past_day) for day in moments(answers[name][1]))
