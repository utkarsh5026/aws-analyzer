"""
What AWS Compute Optimizer suggests for a function's memory (lambda_functions/analysis/suggestions.py,
suggestion_reads.py), on the function list (server/lambda_list.py's extras step) and the Cost tab's card (GET
.../functions/<name>/suggestion), over tests/fake_compute_optimizer.py, since moto has no Compute Optimizer.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from aws_analyzer.lambda_functions import LambdaAnalyzer, LambdaView
from aws_analyzer.lambda_functions.analysis.suggestions import (
    parse_suggestion,
    suggestion_words,
    suggestions_by_arn,
    unqualified,
)
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings

from fake_compute_optimizer import FakeOptimizer, acme_recommendations, function_arn, recommendation
from test_lambda_functions import REGION, aws, lambda_clients, role, seeded  # noqa: F401

TOKEN = "t0ken-for-tests"


def _words(name: str):
    rec = next(rec for rec in acme_recommendations() if rec["functionArn"] == function_arn(name))
    return suggestion_words(parse_suggestion(rec))


def test_a_smaller_size_says_what_it_saves_and_the_risk():
    suggestion = parse_suggestion(acme_recommendations()[1])
    assert (suggestion.name, suggestion.current_mb, suggestion.suggested_mb) == ("churn-scoring", 2048, 1024)
    assert suggestion.monthly_saving == 31.20 and suggestion.saving_share == pytest.approx(0.445)
    words = suggestion_words(suggestion)
    assert words.headline == "AWS suggests 1,024 MB, down from 2,048: about $31.20 a month less (44%)"
    assert words.detail == "The risk to its speed is very low. From 900 calls over 14 days; the most a run used was 402 MB."
    assert words.size == 1024 and words.tone == "ok"


def test_the_other_findings_say_why_there_is_no_saving():
    assert _words("report-api").headline == "AWS finds its 512 MB about right" and _words("report-api").size is None
    short = _words("support-agent-actions")
    assert short.headline == "AWS suggests more memory: 512 MB, up from 256" and short.tone == "warn"
    assert _words("feature-backfill").headline == "AWS has too little to go on yet"


def test_latest_wins_over_another_version_and_arns_lose_their_qualifier():
    latest = recommendation("etl", memory=1024, finding="Optimized", reasons=[], options=[])
    older = {**latest, "functionVersion": "3", "currentMemorySize": 2048}
    assert suggestions_by_arn([latest, older])[function_arn("etl")].current_mb == 1024
    assert unqualified(f"{function_arn('etl')}:$LATEST") == function_arn("etl")


def _client(core: LambdaAnalyzer) -> TestClient:
    view = LambdaView(core, mode="html", progress="off")
    runner = ReportRunner(Settings(region=REGION), views={"lambda_functions": view})
    return TestClient(create_app(runner, TOKEN, cookie="aws_analyzer_8765"))


def _seeded_core(optimizer: FakeOptimizer) -> LambdaAnalyzer:
    return LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients(), "compute-optimizer": optimizer})


def _etl_saves() -> FakeOptimizer:
    return FakeOptimizer([recommendation("etl-nightly", memory=1024, finding="NotOptimized",
                                         reasons=["MemoryOverprovisioned"], options=[(256, 12.5, 70.0)])])


def test_the_list_s_extras_step_adds_each_function_s_suggestion(seeded):  # noqa: F811
    client = _client(_seeded_core(_etl_saves()))
    headers = {TOKEN_HEADER: TOKEN}
    numbers = client.get("/api/lambda_functions/functions", params={"step": "numbers"}, headers=headers).json()
    assert all(fn["suggestion"] is None for fn in numbers["functions"])
    extras = client.get("/api/lambda_functions/functions", params={"step": "extras"}, headers=headers).json()
    etl = next(fn for fn in extras["functions"] if fn["name"] == "etl-nightly")
    assert etl["suggestion"] == {**etl["suggestion"], "suggested_mb": 256, "monthly_saving": 12.5, "risk": "Low"}


def test_the_list_says_once_when_compute_optimizer_isnt_turned_on(seeded):  # noqa: F811
    client = _client(_seeded_core(FakeOptimizer([], opted_in=False)))
    listing = client.get("/api/lambda_functions/functions", params={"step": "extras"},
                         headers={TOKEN_HEADER: TOKEN}).json()
    turned_off = [note for note in listing["notes"] if "isn't turned on" in note["message"]]
    assert len(turned_off) == 1 and "update-enrollment-status --status Active" in turned_off[0]["message"]


def test_the_cost_tab_card_reads_one_function(seeded):  # noqa: F811
    optimizer = _etl_saves()
    client = _client(_seeded_core(optimizer))
    page = client.get("/api/lambda_functions/functions/etl-nightly/suggestion", headers={TOKEN_HEADER: TOKEN}).json()
    assert page["words"]["size"] == 256 and page["note"] == "" and page["current_mb"] == 1024
    assert optimizer.calls[-1][1] == {"functionArns": [function_arn("etl-nightly")]}
    none = client.get("/api/lambda_functions/functions/api-handler/suggestion", headers={TOKEN_HEADER: TOKEN}).json()
    assert none["suggestion"] is None and "at least 50 calls" in none["note"]
