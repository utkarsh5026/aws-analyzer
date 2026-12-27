"""
The calculator piece (agent/page_kit/calculator.py): its numbers come from function_details' results, never from the
model, and its sums agree with the monthly cost Lambda's own analysis works out.
"""

from __future__ import annotations

import json
import re
from html import unescape

import pytest
from test_agent import aws, make, says, scripted, seeded, tool  # noqa: F401

from aws_analyzer.agent.answers import ToolCall
from aws_analyzer.agent.page_kit import PieceError, pieces_html, pieces_words
from aws_analyzer.agent.page_kit.calculator import MEMORY_STOPS, FunctionUse, monthly_cost
from aws_analyzer.agent.page_sources import with_sources

PRICES = {"million_calls": 0.20, "million_gb_seconds": 16.6667, "log_gb": 0.50}
USE = FunctionUse("orders-etl", 1024, 35130, 140236.7, 30864.5, PRICES, kept=0.73)


def details(name: str = "orders-etl", *, calls: int = 35130, logged_mb: float | None = 30864.5, **more) -> ToolCall:
    use = {"calls": calls, "run_seconds": 140236.7, "logged_mb": logged_mb, "prices_usd": PRICES}
    return ToolCall("function_details", {"function": name}, result={
        "function": {"name": name, "memory_mb": 1024}, "monthly_use": use, "monthly_cost_usd": {"log_storage": 0.73}, **more})


def drawn(*names: str, **settings) -> str:
    asked = [{"piece": "calculator", "title": "Try it", "functions": list(names)}]
    return pieces_html(with_sources(asked, [details(name, **settings) for name in names]))


def test_the_sums_scale_what_was_measured_and_always_add_up():
    now = monthly_cost(USE)
    assert (now.running, now.logs, now.kept, now.total) == (2.35, 15.07, 0.73, 18.15)
    assert monthly_cost(USE, logs=0.1).logs == 1.51 and monthly_cost(USE, logs=0.1).running == now.running
    assert monthly_cost(USE, calls=10).running == 23.44 and monthly_cost(USE, calls=10).kept == now.kept
    assert monthly_cost(USE, memory_mb=512).running == 1.18
    ready = FunctionUse("a", 1024, 1, 0, None, PRICES, ready=10)
    assert monthly_cost(ready, calls=100).running == 10 and monthly_cost(ready, memory_mb=2048).running == 20


def test_the_numbers_are_filled_in_and_the_models_own_are_dropped():
    asked = {"piece": "calculator", "functions": "orders-etl", "source": {"functions": [{"name": "made up"}]}}
    filled, = with_sources([asked], [details(calls=1), details()])
    assert filled["source"]["functions"][0]["calls"] == 35130 and "made up" not in pieces_html([filled])
    assert pieces_words([filled]) == "orders-etl"
    assert with_sources([filled], [], kept=[filled]) == [filled]


@pytest.mark.parametrize(("functions", "calls", "wrong"), [
    (["orders-etl"], [], "read orders-etl with function_details first"),
    ([], [details()], "names of 1 to 4 functions"),
    (["orders-etl"], [details(calls=0)], "no calls in the last 30 days"),
    (["orders-etl"], [details(monthly_use=None)], "no calls in the last 30 days"),
])
def test_what_cant_be_worked_out_says_what_to_do(functions, calls, wrong):
    with pytest.raises(PieceError, match=wrong):
        with_sources([{"piece": "calculator", "functions": functions}], calls)


def test_a_calculator_nothing_filled_in_is_refused():
    with pytest.raises(PieceError, match="function_details"):
        pieces_html([{"piece": "calculator", "functions": ["orders-etl"]}])


def test_every_try_is_written_out_for_paper():
    rows = re.findall(r"<tr><th>([^<]+)</th>.*?<td>([^<]*)</td></tr>", drawn("orders-etl"))
    assert rows[0] == ("As it is now", "$18.15") and [name for name, _ in rows][1:] == [
        "A tenth of the logs", "10 times the calls", "512 MB of memory"]
    assert "A tenth of the logs" not in drawn("orders-etl", logged_mb=None)
    both = drawn("orders-etl", "report-api")
    assert "report-api: 10 times the calls" in both and "a month for all 2" in both


def test_the_memory_slider_can_stand_at_what_the_function_has():
    odd = FunctionUse("<b>odd", 1000, 10, 5, 100, PRICES)
    html = pieces_html([{"piece": "calculator", "source": {"functions": [vars(odd)]}}])
    facts = json.loads(unescape(re.search(r'data-aa-calc="([^"]*)"', html)[1]))
    assert facts["uses"][0]["sizes"] == sorted([*MEMORY_STOPS, 1000]) and "<b>odd" not in html


@pytest.mark.usefixtures("seeded")
def test_function_details_gives_what_the_calculator_needs_and_they_agree():
    core = make(scripted(says("Hi")))
    result = tool(core, "function_details")("etl-nightly")
    piece, = with_sources([{"piece": "calculator", "functions": ["etl-nightly"]}],
                          [ToolCall("function_details", {}, result=result)])
    worked = monthly_cost(FunctionUse(**piece["source"]["functions"][0]))
    assert result["monthly_use"]["calls"] > 0 and result["monthly_use"]["prices_usd"]["million_gb_seconds"] == 16.667
    assert worked.total == pytest.approx(result["monthly_cost_usd"]["total"], abs=0.011)
