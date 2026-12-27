"""
The agent never trips on how a name is typed: every service's tools, asked over the demo account, find a thing in any
case and answer a typo with the real name, never with another thing's numbers.
"""

from __future__ import annotations

import json

import pytest
from agent_world import demo_agent_tools

NAMED = [
    ("lambda", "function_details", "orders-etl", "ordrs-etl"),
    ("lambda", "function_errors", "orders-etl", "orders-etll"),
    ("lambda", "function_logs", "orders-etl", "order-etl"),
    ("lambda", "function_performance", "report-api", "reprot-api"),
    ("lambda", "function_code", "support-agent-actions", "support-agnet-actions"),
    ("lambda", "function_source", "orders-etl", "ordres-etl"),
    ("lambda", "caller_limits", "orders-etl", "orders-elt"),
    ("dynamodb", "table_details", "sessions", "sesions"),
    ("dynamodb", "table_shape", "sessions", "sessionss"),
    ("stepfunctions", "state_machine_details", "order-pipeline", "order-pipelin"),
    ("stepfunctions", "state_machine_failures", "order-pipeline", "order-pipelne"),
    ("stepfunctions", "list_executions", "order-pipeline", "ordr-pipeline"),
    ("apigateway", "api_details", "orders-api", "ordrs-api"),
    ("apigateway", "api_errors", "orders-api", "orders-apy"),
    ("opensearch", "store_indexes", "vectors-prod", "vectors-prd"),
    ("opensearch", "index_details", "vectors-prod/legacy-faq", "vectors-prod/legcy-faq"),
    ("opensearch", "check_vectors", "vectors-prod/legacy-faq", "vectors-prod/legacy-fqa"),
    ("bedrock_kb", "kb_health", "sales-playbooks", "sales-playbok"),
    ("bedrock_kb", "kb_syncs", "support-docs", "suport-docs"),
    ("sagemaker", "training_job", "churn-xgb-0517", "chrun-xgb-0517"),
    ("sagemaker", "pipeline_run", "churn-pipeline", "chrn-pipeline"),
    ("messaging", "queue_details", "orders-dlq", "ordrs-dlq"),
    ("messaging", "follow_message", "orders-dlq", "orders-dql"),
    ("vpc", "vpc_details", "acme-prod", "acme-prd"),
    ("vpc", "vpc_security", "acme-prod", "amce-prod"),
    ("cloudwatch", "compare_metric", "lambda:orders-etl", "lambda:ordrs-etl"),
]
_VARIES = ("ref", "window", "since", "until", "now", "reads", "next", "as_of", "seconds", "resource")


def _services(service: str) -> tuple[str, ...]:
    return ("lambda", "cloudwatch") if service == "cloudwatch" else (service,)


@pytest.fixture(scope="module", params=list(dict.fromkeys(service for service, *_ in NAMED)))
def asked(request):
    """
    One service of the demo account, and the agent's tools over it.
    """
    with demo_agent_tools(*_services(request.param)) as tools:
        yield request.param, tools


def _kind_and_upper(name: str) -> str:
    """
    A name in capitals, its kind left as it is: 'lambda:orders-etl' -> 'lambda:ORDERS-ETL'.
    """
    kind, colon, rest = name.rpartition(":")
    return f"{kind}{colon}{rest.upper()}"


def _without_what_varies(result: dict) -> dict:
    return {key: value for key, value in result.items() if key not in _VARIES}


def _cases_of(service: str) -> list[tuple[str, str, str]]:
    return [(tool, real, typo) for each, tool, real, typo in NAMED if each == service]


def test_a_name_in_capitals_gives_the_same_answer(asked):
    service, tools = asked
    for tool, real, _ in _cases_of(service):
        right, shouted = tools[tool](real), tools[tool](_kind_and_upper(real))
        assert "error" not in right, (tool, right)
        assert "error" not in shouted, (tool, shouted)
        assert set(_without_what_varies(shouted)) == set(_without_what_varies(right)), tool
        named = real.rsplit("/", 1)[-1].rsplit(":", 1)[-1]
        assert named in json.dumps(shouted, default=str), f"{tool} answers under the real name"


def test_a_typo_is_answered_with_the_real_name_and_no_numbers(asked):
    service, tools = asked
    for tool, real, typo in _cases_of(service):
        answer = tools[tool](typo)
        named = real.rsplit("/", 1)[-1].rsplit(":", 1)[-1]
        assert answer.get("error") and answer["complete"] is False, (tool, answer)
        assert named in json.dumps(answer), f"{tool} says which name it's close to: {answer}"
