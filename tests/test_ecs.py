"""
ECS's core over acme's two clusters (tests/fake_ecs.py: every request and answer checked against the service model): what
each service's tasks do, why they stopped, what it costs, what to fix and what's said about it, and a task's last lines.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from aws_analyzer._kit.errors import _Hint
from aws_analyzer.ecs import ECS_PRICES, ECSAnalyzer, explain_stop, parse_service_ref, service_overview, smaller_size
from aws_analyzer.ecs.models import EcsTask, TaskContainer
from fake_ecs import acme, clients

NOW = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def world():
    return acme(datetime.now(timezone.utc))


@pytest.fixture
def core(world):
    return ECSAnalyzer(region="us-east-1", clients=clients(world))


def _stopped(reason: str, *, code: str = "", exit_code: int | None = None, said: str = "", group: str = "x") -> EcsTask:
    return EcsTask(
        id="abc", arn="arn:aws:ecs:us-east-1:1:task/prod/abc", cluster="prod", definition="app:1", group=group,
        status="STOPPED", started=NOW - timedelta(minutes=4), stopped=NOW, stop_code=code, stop_reason=reason,
        containers=[TaskContainer(name="app", status="STOPPED", exit_code=exit_code, reason=said)],
    )


@pytest.mark.parametrize(("text", "cluster", "service"), [
    ("prod/checkout-api", "prod", "checkout-api"),
    ("checkout-api", "default", "checkout-api"),
    ("arn:aws:ecs:us-east-1:123456789012:service/prod/checkout-api", "prod", "checkout-api"),
    ("arn:aws:ecs:us-east-1:123456789012:service/checkout-api", "default", "checkout-api"),
])
def test_a_service_is_named_forgivingly(text, cluster, service):
    ref = parse_service_ref(text)
    assert (ref.cluster, ref.service) == (cluster, service)


@pytest.mark.parametrize(("task", "title", "is_failure"), [
    (_stopped("Essential container in task exited", exit_code=137, said="OutOfMemoryError: Container killed"),
     "Ran out of memory", True),
    (_stopped("CannotPullContainerError: manifest not found", code="TaskFailedToStart"), "Couldn't pull the image", True),
    (_stopped("Essential container in task exited", exit_code=1), "Crashed (exit code 1)", True),
    (_stopped("Essential container in task exited", exit_code=0), "Finished", False),
    (_stopped("Scaling activity initiated by (deployment ecs-svc/1)", code="ServiceSchedulerInitiated"), None, False),
])
def test_why_a_task_stopped_in_plain_words(task, title, is_failure):
    stop = explain_stop(task)
    assert title is None or stop.title == title
    assert stop.is_failure is is_failure


def test_the_regions_services_and_the_tasks_no_service_keeps(core):
    found = core.services()
    assert found.clusters == ["prod", "staging"] and len(found.services) == 7 and not found.errors
    assert {task.definition_label for task in found.lone_tasks} == {"nightly-import:14", "db-migrate:2"}
    checkout = next(facts for facts in found.services if facts.service.ref == "prod/checkout-api")
    assert (checkout.service.running, checkout.service.desired, len(checkout.stopped)) == (2, 4, 6)


@pytest.mark.parametrize(("ref", "tone", "headline"), [
    ("prod/checkout-api", "bad", "Only 2 of 4 tasks running: its tasks ran out of memory"),
    ("prod/search-indexer", "bad", "It's down: ECS finds no room for its tasks"),
    ("staging/checkout-api", "bad", "It's up, but its last deployment failed: its tasks couldn't pull the image"),
    ("prod/email-sender", "warn", "Its one task is up, with 2 things worth fixing"),
    ("prod/payments-worker", "ok", "All 3 tasks are up and nothing is failing"),
    ("prod/monthly-reports", "", "It's scaled to zero"),
])
def test_each_service_in_one_sentence(core, ref, tone, headline):
    verdict = service_overview(core.service(ref), core.prices).verdict
    assert (verdict.tone, verdict.headline) == (tone, headline)


def test_fargates_cost_and_the_smaller_size_that_would_do(core):
    overview = service_overview(core.service("prod/storefront-web"), core.prices)
    hourly = 2 * ECS_PRICES["vcpu_hour"] + 8 * ECS_PRICES["gb_hour"]
    assert overview.numbers.monthly == pytest.approx(6 * hourly * 730, rel=0.01)
    assert any(message.startswith("A smaller task would do: 0.5 vCPU") for _level, message in overview.findings)
    assert service_overview(core.service("prod/search-indexer"), core.prices).numbers.monthly is None
    assert smaller_size(core.service("prod/checkout-api"), core.prices) is None


def test_prices_given_change_no_other_analyzers(core, world):
    dear = ECSAnalyzer(region="us-east-1", clients=clients(world), prices={"vcpu_hour": 1.0})
    assert dear.prices["vcpu_hour"] == 1.0 and core.prices["vcpu_hour"] == ECS_PRICES["vcpu_hour"] < 1


def test_a_tasks_last_lines_and_why_there_are_none(core):
    dead = core.service("prod/checkout-api").stopped[0]
    log = core.task_log("prod", dead.id)
    assert log.lines[-1][1].startswith("INFO  price cache holds") and not log.missing
    quiet = core.service("prod/email-sender").tasks[0]
    assert not core.task_log("prod", quiet.id).lines and core.task_log("prod", quiet.id).missing


def test_an_unknown_service_says_so(core):
    with pytest.raises(_Hint):
        core.service("prod/checkout-apo")


def test_the_values_of_environment_variables_are_dropped_where_theyre_read(core):
    facts = core.service("prod/email-sender")
    assert "SMTP_PASSWORD" in facts.definition.containers[0].env_names
    assert "never-shown-anywhere" not in repr(facts)
