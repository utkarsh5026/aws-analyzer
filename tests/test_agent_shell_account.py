"""
The agent's shell over acme's demo account: functions' code and windows of their logs, searched, counted and joined.
"""

from __future__ import annotations

import pytest
from agent_world import demo_agent_tools


def squeezed(text: str) -> list[str]:
    """
    Lines without uniq -c's padding.
    """
    return [" ".join(line.split()) for line in text.rstrip("\n").split("\n")]


@pytest.fixture(scope="module")
def shell():
    """
    The shell tool of an agent on the demo account's Lambda functions.
    """
    with demo_agent_tools("lambda") as tools:
        yield tools["shell"]


def test_functions_code_is_searched_and_counted_together(shell):
    found = shell("grep -rn environ /lambda | cut -d/ -f3 | sort | uniq -c")
    assert squeezed(found["output"]) == ["2 orders-etl", "5 support-agent-actions"]
    assert found["complete"] is True and "library file" in found["notes"][0]


def test_a_function_s_own_files_and_its_libraries(shell):
    listed = shell("ls -l /lambda/ORDERS-ETL")
    assert "etl.py  the handler's file" in listed["output"] and ".env  (secret)" in listed["output"]
    secret = shell("cat /lambda/orders-etl/.env")
    assert secret["complete"] is False and "never read" in secret["error"]
    assert shell("wc -l /lambda/orders-etl/boto3/__init__.py")["complete"] is True


def test_logs_are_counted_by_cause_status_and_hour(shell):
    causes = shell("grep -h ERROR /logs/orders-etl/24h/lines.log | cut -d' ' -f3-5 | sort | uniq -c | sort -rn")
    assert squeezed(causes["output"])[0] == "8 [ERROR] KeyError: 'customer_id'"
    statuses = shell("jq -r .status /logs/Orders-ETL/24h/runs.jsonl | sort | uniq -c")
    assert {line.split()[1] for line in squeezed(statuses["output"])} == {"failed", "ok", "timeout"}
    assert statuses["complete"] is True
    ended = shell("grep -c 'REPORT RequestId' /logs/orders-etl/24h/lines.log")["output"]
    assert int(ended) == sum(int(line.split()[0]) for line in squeezed(statuses["output"]))


@pytest.mark.parametrize("command,says", [
    ("cat /lambda/ordrs-etl/etl.py", "Did you mean 'orders-etl'"), ("cat /lambda/orders-etl/elt.py", "etl.py"),
    ("cat /logs/ordrs-etl/24h/lines.log", "Did you mean 'orders-etl'"), ("ls /logs/orders-etl/whenever", "name a window"),
    ("ls /lamda", "lambda"), ("grep -r x /logs", "name a window"), ("cat /lambda", "folder")])
def test_a_place_that_isnt_there_says_what_is(shell, command, says):
    answer = shell(command)
    assert answer["complete"] is False and says in answer["error"], answer


def test_a_window_of_logs_past_the_limit_is_refused(shell):
    refused = shell("wc -l /logs/orders-etl/90d/lines.log")
    assert refused["complete"] is False and "7-day limit" in refused["message"]
