"""
Step Functions' side of a trial (agent_lab.trials.stepfunctions_facts): the facts read from the demo's state machines,
what's left out when a part can't be read, the names a point may copy, and a whole trial.
"""

from __future__ import annotations

import json

import pytest
from moto import mock_aws

from agent_lab.demo import DemoWorkflows, demo_agent
from agent_lab.scripted_model import TrialModel
from agent_lab.trials import (Fact, FactSheet, TrialPlan, TrialProblem, TrialQuestion, TrialRunner, question_kinds,
                              read_stepfunctions_facts, stepfunctions_facts)
from agent_lab.trials.questions import Slot, check_question
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer

KINDS = {"look_up", "diagnose", "compare", "advise", "trap"}
SHEET = FactSheet(stepfunctions_facts.WORKFLOWS, "us-east-1", "2026-12-25T10:00:00+00:00", names=["orders", "refunds"],
                  looked_at=["orders"], parts=["ChargeCard", "LoadOrders", "States.Timeout", "ord-1"], facts=[
                      Fact("region.machines", "", "us-east-1 has 2 state machines: orders, refunds."),
                      Fact("orders.cause_1", "orders", "3 executions of orders stopped at LoadOrders with States.Timeout.")])


@pytest.fixture
def core(workflows):
    return StepFunctionsAnalyzer(region="us-east-1", **workflows)


def _says(sheet: FactSheet) -> dict[str, str]:
    return {fact.key: fact.says for fact in sheet.facts}


def _deny(core: StepFunctionsAnalyzer, client: str, operation: str) -> None:
    core._clients[client].denied.add(operation)


def test_the_sheet_says_what_is_true_of_the_region_now(core):
    sheet = read_stepfunctions_facts(core)
    says = _says(sheet)

    assert says["region.machines"] == ("us-east-1 has 4 state machines: image-resize-express, kb-sync, order-pipeline, "
                                       "refund-approvals.")
    assert "order-pipeline: 49 of 1,239 executions didn't succeed (4.0%)" in says["region.failed_7d"]
    assert "largest first: order-pipeline (4.0%), image-resize-express (0.2%)" in says["region.failing_share_7d"]
    assert says["region.not_started_7d"].endswith("not started at all: kb-sync.")
    assert says["region.no_retry"].endswith("own errors: order-pipeline.")
    assert says["region.shared_functions"].endswith("resize-image (by order-pipeline and image-resize-express).")
    assert sheet.looked_at[0] == "order-pipeline"
    assert sheet.problems == ["what refund-approvals calls (lambda): ResourceNotFoundException"]


def test_a_failure_is_followed_down_to_the_line_of_code(core):
    says = _says(read_stepfunctions_facts(core))

    assert "stopped at LoadOrders (the Lambda function orders-etl) with KeyError" in says["order-pipeline.cause_1"]
    assert "orders-etl version 2 was published" in says["order-pipeline.cause_1_change"]
    assert says["order-pipeline.cause_1_retry"].endswith("no: fix the cause.")
    assert "raised at etl.py line 22" in says["order-pipeline.behind_newest"]
    assert "ord-7f3a, an execution of order-pipeline that failed, has no customer_id" in says["order-pipeline.input_lacks"]


def test_the_two_counts_of_failures_are_one_fact(core):
    assert _says(read_stepfunctions_facts(core))["order-pipeline.failed_7d"].endswith(
        "holds 5 that failed, timed out or were aborted; CloudWatch, by UTC day, counts 49.")


def test_what_is_running_says_where_it_waits(core):
    says = _says(read_stepfunctions_facts(core))
    assert "The oldest is refund-42" in says["refund-approvals.running"]
    assert says["refund-approvals.running"].endswith("the state it's at is AskManager.")
    assert says["kb-sync.running"] == "No execution of kb-sync is running now."
    assert "refund-approvals.failed_7d" in says and "refund-approvals.cause_1" not in says


def test_the_facts_match_what_the_agents_tools_say(workflows):
    kit = DemoWorkflows(workflows)
    AgentAnalyzer(region="us-east-1", toolkits=["lambda", kit], chat_model=TrialModel())
    says = _says(read_stepfunctions_facts(kit.analyzer))

    for row in kit.find_state_machines()["state_machines"]:
        started, failed = row["numbers"]["started"], row["numbers"]["unsuccessful"]
        told = says[f"{row['name']}.runs_7d"]
        assert f"{failed:,} of {started:,} executions" in told if started else "wasn't started" in told
    for number, group in enumerate(kit.state_machine_failures("order-pipeline")["groups"], 1):
        cause = says[f"order-pipeline.cause_{number}"]
        assert f"at {group['state']} (" in cause and f"with {group['error']}" in cause
        assert group["newest"]["execution"].split("/")[-1] in cause and f"({group['share_pct']}%" in cause


def test_an_inputs_values_never_reach_the_sheet(core):
    ref = next(run for run in core.executions("order-pipeline", status="failed").executions if run.name == "ord-7f3a")
    told = " ".join(fact.says for fact in read_stepfunctions_facts(core).facts)
    values = [str(value) for value in json.loads(core.execution(ref.arn, logs=False).execution.input).values()]
    assert values and not [value for value in values if value in told]
    assert "has no customer_id" in told


def test_without_cloudwatch_nothing_is_counted(core):
    _deny(core, "cloudwatch", "get_metric_data")
    sheet = read_stepfunctions_facts(core)

    assert sheet.get("region.failed_7d") is None and sheet.get("order-pipeline.runs_7d") is None
    assert sheet.get("region.no_retry") is not None and sheet.get("order-pipeline.cause_1") is not None
    assert "CloudWatch's numbers: AccessDeniedException" in sheet.problems


def test_a_definition_that_cannot_be_read_leaves_the_comparisons_out(core, monkeypatch):
    read = StepFunctionsAnalyzer.overview

    def without_one(self, **options):
        overview = read(self, **options)
        hidden = next(each for each in overview.machines if each.name == "kb-sync")
        hidden.errors["describe"] = overview.errors["kb-sync"] = "AccessDeniedException"
        return overview

    monkeypatch.setattr(StepFunctionsAnalyzer, "overview", without_one)
    sheet = read_stepfunctions_facts(core)

    assert sheet.get("region.no_retry") is None and sheet.get("region.costs") is None
    assert sheet.get("region.failed_7d") is not None and "kb-sync" not in sheet.looked_at
    assert "kb-sync's definition: AccessDeniedException, so nothing compares every definition" in sheet.problems


def test_histories_that_cannot_be_read_keep_the_causes(core):
    _deny(core, "stepfunctions", "get_execution_history")
    sheet = read_stepfunctions_facts(core)

    assert sheet.get("order-pipeline.states") is not None and sheet.get("order-pipeline.last_success") is None
    assert any(problem.startswith("order-pipeline's") and "AccessDenied" in problem for problem in sheet.problems)


def test_an_express_workflow_that_logs_nothing_says_so(core, monkeypatch):
    read = StepFunctionsAnalyzer.overview

    def in_the_dark(self, **options):
        overview = read(self, **options)
        next(each for each in overview.machines if each.is_express).log_level = "OFF"
        return overview

    monkeypatch.setattr(StepFunctionsAnalyzer, "overview", in_the_dark)
    sheet = read_stepfunctions_facts(core)

    assert "why one failed can't be read" in _says(sheet)["image-resize-express.no_record"]
    assert sheet.get("image-resize-express.failed_7d") is None
    assert _says(sheet)["region.no_record"].endswith("leave no record: image-resize-express.")


@pytest.mark.parametrize(("says", "is_kept"), [("They stop at LoadOrders.", True), ("It's States.Timeout.", True),
                                               ("They stop at ChargeCard.", False), ("ord-1 failed.", False),
                                               ("refunds failed.", False)])
def test_a_point_names_only_states_and_executions_its_facts_do(says, is_kept):
    raw = {"question": "Why does orders keep failing?", "points": [{"says": says, "facts": ["orders.cause_1"]}]}
    kept = check_question(raw, Slot(1, "diagnose", "orders"), SHEET, [])
    assert isinstance(kept, TrialQuestion) == is_kept
    assert is_kept or "which the facts it cites don't" in kept


def test_a_trap_is_told_in_the_services_own_words():
    assert "Asks about a state machine that doesn't exist" in question_kinds(SHEET.subject)["trap"]
    assert "cite region.machines" in question_kinds(SHEET.subject)["trap"]


def test_a_trial_of_step_functions_is_written_asked_and_marked():
    events = []
    with demo_agent(0) as agent:
        TrialRunner(agent, TrialPlan("stepfunctions", 16, seed=1), events.append).run()
    questions = {event.data["question"].number: event.data["question"] for event in events if event.kind == "question"}
    marks = {event.data["number"]: event.data["mark"].verdict for event in events if event.kind == "marked"}
    marker = next(event.data["check"] for event in events if event.kind == "marker")

    assert len(questions) == 16 and {question.kind for question in questions.values()} == KINDS
    assert set(marks.values()) == {"right", "partly", "wrong"} and not marker.mistakes
    assert all(marks[number] == "right" for number, question in questions.items() if question.kind in ("trap", "diagnose"))


def test_a_region_with_no_state_machines_has_nothing_to_ask_about():
    with mock_aws():
        agent = AgentAnalyzer(region="us-east-1", toolkits=["stepfunctions"], chat_model=TrialModel())
        with pytest.raises(TrialProblem, match="no Step ?Functions state machines|no state machines"):
            TrialRunner(agent, TrialPlan("stepfunctions"), lambda _event: None).run()
