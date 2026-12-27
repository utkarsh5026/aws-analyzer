"""
Investigate on a Lambda function's page and a VPC's, in Chromium over demo.py's data and its scripted agent: a click on a problem,
or on the button beside the verdict, has the agent look into it, its case filling in under the verdict; an error, a
warning, a cost and a function with nothing wrong each end their own way.
"""

from __future__ import annotations

import threading

import fake_investigator
import pytest
from playwright.sync_api import Page, expect
from test_web_page import (  # noqa: F401
    SERVED_AGENT,
    _forget_sessions,
    _open,
    chromium,
    page,
    served,
    troubles,
)

ORDERS = "#/lambda_functions/@function/orders-etl"
ACME_PROD = "#/vpc/@vpc/acme-prod"
PIPELINE = "#/stepfunctions/@machine/order-pipeline"
BROKEN_ORDER = "#/stepfunctions/@execution/ord-7f3a?machine=order-pipeline"
HEALTHY = "#/lambda_functions/@function/support-agent-actions"
ANSWER_MS = 30_000
HELD_SECONDS = 20


@pytest.fixture(autouse=True)
def no_sessions(served):  # noqa: F811
    """
    Each test starts and ends without an investigation.
    """
    _forget_sessions()
    yield
    _forget_sessions()


@pytest.fixture
def held(monkeypatch):
    """
    Keeps the model from its next move until the event is set.
    """
    gate = threading.Event()
    read_page = fake_investigator.told_in

    def told_later(messages):
        gate.wait(HELD_SECONDS)
        return read_page(messages)

    monkeypatch.setattr(fake_investigator, "told_in", told_later)
    yield gate
    gate.set()


def _fix(page: Page, words: str):  # noqa: F811
    return page.locator(".aa-ov-fix", has_text=words).first


def _investigate(page: Page, words: str) -> None:  # noqa: F811
    _fix(page, words).get_by_role("button", name="Investigate").click()
    page.locator(".aa-iv-ask").wait_for(timeout=ANSWER_MS)


def test_one_click_follows_an_error_to_the_change_behind_it(page, served):  # noqa: F811
    _open(page, served, ORDERS)
    _investigate(page, "calls failed")

    expect(page.locator(".aa-iv-standing")).to_have_text("Cause found")
    expect(page.locator(".aa-iv-title")).to_contain_text("The last change to the code broke it")
    expect(page.locator(".aa-iv-step.aa-cause")).to_contain_text("The last change added a DynamoDB write")
    expect(page.locator(".aa-iv-step")).to_have_count(5)
    expect(page.locator(".aa-iv-diff .aa-new").first).to_contain_text('if "customer_id" not in row:')
    expect(page.locator(".aa-iv-notes")).to_contain_text("runs that timed out")
    expect(_fix(page, "calls failed").locator(".aa-iv-explained")).to_be_visible()
    expect(_fix(page, "Its longest run").locator(".aa-iv-explained")).to_have_count(0)


def test_the_panel_comes_into_view_and_a_number_opens_its_check(page, served):  # noqa: F811
    _open(page, served, ORDERS)
    _investigate(page, "It logs")
    expect(page.locator(".aa-iv-title")).to_be_in_viewport()

    page.locator(".aa-iv-step .aa-ag-cite").first.click()

    expect(page.locator(".aa-iv .aa-ag-call.aa-picked")).to_contain_text("function_details")
    assert page.locator(".aa-iv .aa-ag-call", has_text="show_case").count() == 0


def test_a_warning_ends_in_a_likely_cause_with_its_guess_marked(page, served):  # noqa: F811
    _open(page, served, ORDERS)
    _investigate(page, "Its longest run")

    expect(page.locator(".aa-iv-standing")).to_have_text("Likely cause")
    expect(page.locator(".aa-iv-step.aa-guess")).to_have_count(1)
    expect(page.locator(".aa-iv-step.aa-guess")).to_contain_text("a guess")


def test_a_cost_says_what_to_run(page, served):  # noqa: F811
    _open(page, served, ORDERS)
    _investigate(page, "It logs")

    expect(page.locator(".aa-iv-title")).to_contain_text("Its logs cost more than running it")
    expect(page.locator(".aa-iv-fixes .aa-cc")).to_contain_text("aws logs put-retention-policy")


def test_a_healthy_function_is_looked_at_deeper(page, served):  # noqa: F811
    _open(page, served, HEALTHY)
    page.get_by_role("button", name="Look deeper").click()
    page.locator(".aa-iv-ask").wait_for(timeout=ANSWER_MS)

    expect(page.locator(".aa-iv-standing")).to_have_text("Nothing to fix")
    expect(page.locator(".aa-iv-notes")).to_contain_text("What it checked")


def test_the_case_fills_in_while_the_agent_works_and_can_be_stopped(page, served, held):  # noqa: F811
    _open(page, served, ORDERS)
    page.locator(".aa-iv-top").click()
    expect(page.locator(".aa-iv-starting")).to_be_visible(timeout=ANSWER_MS)
    expect(page.locator(".aa-iv-top")).to_have_text("Investigating…")
    expect(page.locator(".aa-iv-top")).to_be_disabled()

    page.locator(".aa-iv").get_by_role("button", name="Stop").click()
    held.set()

    expect(page.locator(".aa-iv-top")).to_have_text("Investigate", timeout=ANSWER_MS)
    expect(page.locator(".aa-iv")).to_contain_text("Stopped")


def test_it_is_one_line_on_another_tab_and_still_there_after_a_reload(page, served):  # noqa: F811
    _open(page, served, ORDERS)
    _investigate(page, "It logs")

    page.locator(".aa-pagetabs a", has_text="Cost").click()
    line = page.locator(".aa-iv-line")
    expect(line).to_contain_text("Investigate orders-etl: It logs")
    expect(page.locator(".aa-iv")).to_have_count(0)

    page.reload()
    line.get_by_role("button", name="See what it found").click()
    expect(page.locator(".aa-iv-title")).to_contain_text("Its logs cost more")

    page.locator(".aa-iv").get_by_role("button", name="Fold").click()
    expect(line).to_be_visible()


def test_asking_further_is_answered_under_it_and_the_agent_page_has_it_all(page, served):  # noqa: F811
    _open(page, served, ORDERS)
    _investigate(page, "It logs")
    page.locator(".aa-iv-ask").fill("Is it safe to delete them?")
    page.locator(".aa-iv-ask").press("Enter")
    expect(page.locator(".aa-iv-further .aa-ag-answer")).to_contain_text("a script, not a model", timeout=ANSWER_MS)
    expect(page.locator(".aa-iv-title")).to_contain_text("Its logs cost more")

    page.get_by_role("button", name="Open the conversation").click()

    expect(page.locator(".aa-ag-answer .aa-iv-title")).to_contain_text("Its logs cost more", timeout=ANSWER_MS)
    expect(page.locator(".aa-ag-question")).to_have_count(2)


def test_a_cause_on_the_errors_tab_is_investigated(page, served):  # noqa: F811
    _open(page, served, f"{ORDERS}?tab=errors")
    page.locator(".aa-err-panel").get_by_role("button", name="Investigate").click()
    page.locator(".aa-iv-ask").wait_for(timeout=ANSWER_MS)

    expect(page.locator(".aa-iv-title")).to_contain_text("The last change to the code broke it")


def test_an_agent_that_cannot_start_says_why_and_where_to_set_it_up(page, served, monkeypatch):  # noqa: F811
    from aws_analyzer.server.agent_chat import CantAsk

    def refuse(*args, **kwargs):
        raise CantAsk("No model is set up")

    monkeypatch.setattr(SERVED_AGENT["sessions"], "investigate", refuse)
    _open(page, served, ORDERS)
    page.locator(".aa-iv-top").click()

    expect(page.locator(".aa-iv-problem")).to_contain_text("No model is set up")
    expect(page.locator(".aa-iv-problem a")).to_have_attribute("href", "#/agent")


def test_a_vpcs_stranded_subnet_is_followed_to_its_route_table(page, served):  # noqa: F811
    _open(page, served, ACME_PROD)
    _investigate(page, "private-c has no way out")

    expect(page.locator(".aa-iv-standing")).to_have_text("Cause found")
    expect(page.locator(".aa-iv-step.aa-cause")).to_contain_text("private-c is on the public route table")
    expect(page.locator(".aa-iv-fixes .aa-cc").first).to_contain_text("aws ec2 create-route-table")
    expect(_fix(page, "private-c has no way out").locator(".aa-iv-explained")).to_be_visible()

    page.locator(".aa-pagetabs a", has_text="Routes").click()
    expect(page.locator(".aa-iv-line")).to_contain_text("Investigate acme-prod: private-c has no way out")


def test_a_vpc_where_nothing_runs_is_looked_at_deeper(page, served):  # noqa: F811
    _open(page, served, "#/vpc/@vpc/sandbox")
    page.get_by_role("button", name="Look deeper").click()
    page.locator(".aa-iv-ask").wait_for(timeout=ANSWER_MS)

    expect(page.locator(".aa-iv-standing")).to_have_text("Nothing to fix")


def test_a_state_machines_failures_are_followed_into_the_function_behind_them(page, served):  # noqa: F811
    _open(page, served, PIPELINE)
    _investigate(page, "didn't succeed")

    expect(page.locator(".aa-iv-standing")).to_have_text("Cause found")
    expect(page.locator(".aa-iv-step.aa-cause")).to_contain_text("orders-etl began to need customer_id")
    expect(page.locator(".aa-iv-fixes .aa-cc").last).to_contain_text("aws stepfunctions redrive-execution")

    page.locator(".aa-pagetabs a", has_text="Definition").click()
    expect(page.locator(".aa-iv-line")).to_contain_text("Investigate order-pipeline")


def test_a_cause_on_the_failures_tab_is_investigated_there(page, served):  # noqa: F811
    _open(page, served, f"{PIPELINE}?tab=failures")
    page.locator(".aa-iv-one").first.click()
    page.locator(".aa-iv-ask").wait_for(timeout=ANSWER_MS)

    expect(page.locator(".aa-iv")).to_have_count(1)
    expect(page.locator(".aa-iv-title")).to_contain_text("Orders without a customer_id break it")


def test_an_execution_is_investigated_on_its_own_page_only(page, served):  # noqa: F811
    _open(page, served, f"{PIPELINE}?tab=executions&execution=ord-7f3a")
    expect(page.locator(".aa-sfn-inspector .aa-ov-verdict")).to_be_visible(timeout=ANSWER_MS)
    expect(page.locator(".aa-sfn-inspector .aa-iv-top")).to_have_count(0)

    _open(page, served, BROKEN_ORDER)
    expect(page.locator(".aa-iv-top")).to_have_text("Investigate")
    page.locator(".aa-iv-top").click()
    page.locator(".aa-iv-ask").wait_for(timeout=ANSWER_MS)
    expect(page.locator(".aa-iv-title")).to_contain_text("Orders without a customer_id break it")
