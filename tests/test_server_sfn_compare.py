"""
One Step Functions execution beside another as data (src/aws_analyzer/server/sfn_compare.py and its route), on
fake_stepfunctions' workflows: beside the last that succeeded before it, beside one picked by name, an Express one from
its log group, and what comes back when nothing succeeded or the other one isn't there.
"""

from __future__ import annotations

from fastapi.testclient import TestClient
from test_server_sfn_executions import TOKEN, _listed, client  # noqa: F401

from aws_analyzer.server.app import TOKEN_HEADER


def _compare(client: TestClient, machine: str, ref: str, **params: object):  # noqa: F811
    query = {"machine": machine, "ref": ref, **params}
    return client.get("/api/stepfunctions/compare", params=query, headers={TOKEN_HEADER: TOKEN})


def test_a_failed_execution_is_put_beside_the_last_that_succeeded_before_it(client):  # noqa: F811
    answer = _compare(client, "order-pipeline", "ord-7f3a").json()
    assert (answer["this"]["name"], answer["other"]["name"]) == ("ord-7f3a", "ord-cfae")
    assert answer["verdict"]["tone"] == "bad" and "customer_id" in answer["verdict"]["headline"]
    steps = {step["state"]: step for step in answer["steps"]}
    assert steps["LoadOrders"]["kind"] == "failed" and steps["LoadOrders"]["this"]["error"] == "KeyError"
    assert steps["NotifyCustomer"]["this"] is None and steps["NotifyCustomer"]["other"]["count"] == 1
    assert answer["inputs"] == [{"path": "customer_id", "kind": "missing", "this": "", "other": '"C-4471"'}]
    assert "Find what sent this input" in answer["findings"][0]["message"]
    others = [execution["name"] for execution in answer["others"]]
    assert "ord-7f3a" not in others and {"ord-cfae", "ord-77e0"} <= set(others)


def test_another_one_can_be_picked_by_name(client):  # noqa: F811
    answer = _compare(client, "order-pipeline", "ord-25a8", other="ord-7f3a").json()
    assert answer["other"]["name"] == "ord-7f3a"
    assert answer["verdict"]["headline"].startswith("LoadOrders went through here")


def test_an_express_execution_is_read_from_its_logs(client):  # noqa: F811
    failed = _listed(client, "image-resize-express")["rsz-0099"]
    answer = _compare(client, "image-resize-express", failed["arn"], started=failed["start"]).json()
    assert answer["other"]["status"] == "SUCCEEDED"
    assert answer["verdict"]["headline"].startswith("Resize failed here")


def test_nothing_that_succeeded_is_a_plain_answer_not_an_error(client):  # noqa: F811
    answer = _compare(client, "refund-approvals", "refund-42")
    assert answer.status_code == 200
    found = answer.json()
    assert found["other"] is None and found["steps"] == [] and found["others"] == []
    assert found["verdict"]["headline"].startswith("No execution succeeded in the last 30 days")


def test_what_cant_be_compared_says_why(client):  # noqa: F811
    same = _compare(client, "order-pipeline", "ord-7f3a", other="ord-7f3a")
    assert same.status_code == 400 and "same execution" in same.json()["message"]
    assert _compare(client, "order-pipeline", "").status_code == 400
    assert _compare(client, "order-pipeline", "ord-7f3a", days=400).status_code == 400
    missing = _compare(client, "order-pipeline", "ord-7f3a", other="nope")
    assert missing.status_code == 404 and "Executions tab" in missing.json()["message"]
