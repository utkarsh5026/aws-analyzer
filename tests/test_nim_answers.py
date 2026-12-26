"""
What Nim answers beside the verdict of a state machine, an API, a queue, topic or rule, a Glue job, an ECS service, a
DynamoDB table and a knowledge base (each service's answers.py), pure: why something is wrong, whether it's serious, and
that a thing with nothing wrong is asked nothing. Lambda's are in test_lambda_answers.py.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from aws_analyzer._kit.answers import QuickAnswer
from aws_analyzer.apigateway.analysis.access_log import group_errors
from aws_analyzer.apigateway.analysis.failure_answers import failing_answers
from aws_analyzer.apigateway.models import Api, ApiNumbers, Call, CallPage, Integration, Route, Stage
from aws_analyzer.apigateway.models import ErrorReport as ApiErrorReport
from aws_analyzer.bedrock_kb.analysis.answers import missing_answer, wrong_answer
from aws_analyzer.bedrock_kb.models import FileInventory, KBFile, KnowledgeBaseInfo
from aws_analyzer.dynamodb import answers as table_answers
from aws_analyzer.dynamodb.models import IndexInfo, IndexMetrics, TableInfo, TableMetrics
from aws_analyzer.ecs.analysis import answers as service_answers
from aws_analyzer.ecs.models import Deployment, EcsService, EcsTask, ServiceEvent, ServiceFacts
from aws_analyzer.glue.analysis import answers as job_answers
from aws_analyzer.glue.models import GlueJob, GlueRun, GlueTrigger, JobFacts
from aws_analyzer.glue.prices import GLUE_PRICES
from aws_analyzer.messaging.analysis.answers import thing_answers
from aws_analyzer.messaging.models import (
    Bus, Consumer, Overview, Queue, QueueNumbers, Redrive, Rule, RuleNumbers, Subscription, Target, Topic, TopicNumbers,
)
from aws_analyzer.stepfunctions.analysis.answers import failed_answer, serious_answer, why_answer
from aws_analyzer.stepfunctions.analysis.failure_cases import failure_cases
from aws_analyzer.stepfunctions.models import Execution, FailureGroup, FailureReport, MachineNumbers, StateMachine

NOW = datetime(2026, 12, 20, 12, tzinfo=timezone.utc)
SQS = "arn:aws:sqs:us-east-1:123456789012:"
SNS = "arn:aws:sns:us-east-1:123456789012:"
RULES = "arn:aws:events:us-east-1:123456789012:rule/"


def _said(answer: QuickAnswer | None) -> str:
    assert answer is not None
    return " ".join([answer.headline, *answer.points])


def _machine(kind: str = "STANDARD") -> StateMachine:
    return StateMachine("arn:aws:states:us-east-1:123456789012:stateMachine:orders", "orders", type=kind)


def _failures(error: str = "KeyError", *, days_ago: int = 0, kind: str = "STANDARD") -> FailureReport:
    start = NOW - timedelta(days=days_ago, hours=1)
    executions = [Execution(f"arn:run-{n}", f"run-{n}", "orders", "FAILED", start=start,
                            stop=start + timedelta(seconds=3)) for n in range(2)]
    group = FailureGroup("Load", error, "'id'", len(executions), executions[0], executions=executions)
    return FailureReport(_machine(kind), NOW - timedelta(days=30), failed=executions, groups=[group], read=2)


def test_a_state_machine_says_where_it_stops_and_how_to_pick_it_up():
    report = _failures()
    cases = failure_cases(report, NOW)
    why = why_answer(report, cases, days=7)
    assert why.headline == "Load fails with KeyError." and why.tone == "bad"
    assert "The error says: 'id'" in why.points and "All 2 failures read are this" in _said(why)
    serious = failed_answer(report, cases)
    assert "All 2 read can still be redriven" in _said(serious)
    assert "aws stepfunctions redrive-execution --execution-arn arn:run-0" in _said(serious)


def test_an_execution_that_cant_be_redriven_isnt_offered_a_redrive():
    old = _failures(days_ago=20)
    assert "too late" in failed_answer(old, failure_cases(old, NOW)).headline
    express = _failures(kind="EXPRESS")
    assert "can't be redriven" in _said(failed_answer(express, failure_cases(express, NOW)))
    assert "redriven" in _said(serious_answer(_machine())) and serious_answer(_machine("EXPRESS")).tone == "bad"


def test_stopping_an_execution_on_purpose_isnt_serious():
    report = _failures("aborted")
    assert failed_answer(report, failure_cases(report, NOW)).tone == "ok"


def test_failures_that_left_no_record_arent_explained():
    report = FailureReport(_machine(), NOW, numbers=MachineNumbers(7, started=9, failed=4))
    assert why_answer(report, [], days=7).headline == "Nothing says why."
    nothing = FailureReport(_machine(), NOW, numbers=MachineNumbers(7, started=9))
    assert why_answer(nothing, [], days=7).tone == "ok" and failed_answer(nothing, []) is None


def _api(*calls: Call, has_log: bool = True) -> ApiErrorReport:
    stage = Stage("prod", access_log_group="/aws/apigateway/shop" if has_log else "")
    route = Route("POST", "/orders", integration=Integration("AWS_PROXY", function="orders-etl"))
    api = Api("a1", "shop", "HTTP", region="us-east-1", stages=[stage], routes=[route])
    page = CallPage(api, stage, NOW - timedelta(hours=24), NOW, list(calls)) if has_log else None
    return ApiErrorReport(api, stage, NOW - timedelta(hours=24), page=page, groups=group_errors(list(calls)))


def _call(status: int, minutes: int = 5, method: str = "POST") -> Call:
    return Call(NOW - timedelta(minutes=minutes), method=method, path="/orders", route=f"{method} /orders",
                status=status)


BUSY = ApiNumbers(7, requests=100, errors_5xx=20)


def test_a_timed_out_call_may_have_done_its_work():
    why, serious = failing_answers(_api(_call(504)), BUSY)
    assert why.headline == "POST /orders runs out of time." and "It's the only call that failed" in _said(why)
    assert "may have been done" in serious.headline and "same work twice" in _said(serious)
    assert "same work twice" not in _said(failing_answers(_api(_call(504, method="GET")), BUSY)[1])


def test_a_server_error_answers_before_more_frequent_refusals():
    why, serious = failing_answers(_api(_call(502), _call(401), _call(401)), BUSY)
    assert "bad answer from orders-etl" in why.headline and "1 other way" in _said(why)
    assert serious.tone == "bad" and "its run says how far it got" in _said(serious)


def test_refused_calls_arent_the_apis_fault():
    assert "it refused these calls" in failing_answers(_api(_call(401)), None)[1].headline
    assert "slow down" in failing_answers(_api(_call(429)), None)[1].headline


def test_an_api_without_an_access_log_says_how_to_keep_one():
    why, serious = failing_answers(_api(has_log=False), BUSY)
    assert "access log is off" in why.headline and "aws apigatewayv2 update-stage" in _said(why)
    assert serious.tone == "bad"
    assert failing_answers(_api(has_log=False), ApiNumbers(7, requests=100)) == []
    assert "Nothing failed in the last 24 hours" in failing_answers(_api(), BUSY)[0].headline


def _queue(name: str, **settings) -> Queue:
    return Queue(name, f"https://sqs.us-east-1.amazonaws.com/123456789012/{name}", SQS + name, **settings)


def _region(**parts) -> Overview:
    return Overview("us-east-1", 7, **parts)


def _asked(overview: Overview, thing) -> dict[str, QuickAnswer]:
    return {answer.question: answer for answer in thing_answers(overview, thing)}


def test_a_dead_letter_queue_says_who_failed_and_how_to_send_its_messages_back():
    dead = _queue("orders-dlq", visible=4, sources=["orders"], retention_s=345_600)
    source = _queue("orders", visibility_s=30, redrive=Redrive(dead.arn, 3),
                    consumers=[Consumer("arn:aws:lambda:us-east-1:123456789012:function:etl", state="Enabled",
                                        timeout_s=60)])
    region = _region(queues=[dead, source], queue_numbers={dead.arn: QueueNumbers(oldest_now_s=86_400)})
    asked = _asked(region, dead)
    why = _said(asked["Why did they fail?"])
    assert "etl took each one from orders 3 times" in why and "may take 1 minute" in why
    serious = _said(asked["Is it serious?"])
    assert "deleted in 3 days" in serious and f"start-message-move-task --source-arn {dead.arn}" in serious
    assert _asked(region, source) == {}


def _topic(queue: Queue, dlq_arn: str = "") -> Topic:
    return Topic("events", SNS + "events",
                 subscriptions=[Subscription(SNS + "events:1", SNS + "events", "sqs", queue.arn, dlq_arn=dlq_arn)])


def test_a_sender_kept_out_loses_what_it_sends_unless_something_catches_it():
    closed = _queue("audit", policy={"Statement": []})
    region = _region(queues=[closed], topics=[_topic(closed)])
    for thing in (closed, region.topics[0]):
        asked = _asked(region, thing)
        assert "aws sqs set-queue-attributes" in _said(next(iter(asked.values())))
        assert asked["Is anything lost?"].tone == "bad" and "<dlq-arn>" in _said(asked["Is anything lost?"])
    kept = _region(queues=[closed], topics=[_topic(closed, SQS + "failed")])
    assert "It goes to failed" in _said(_asked(kept, kept.topics[0])["Is anything lost?"])


def test_deliveries_that_fail_for_no_known_reason_say_where_the_reason_is():
    webhook = Subscription(SNS + "events:1", SNS + "events", "https", "https://partner.example/hook")
    topic = Topic("events", SNS + "events", subscriptions=[webhook])
    region = _region(topics=[topic], topic_numbers={topic.arn: TopicNumbers(published=9, failed=2)})
    assert "HTTPFailureFeedbackRoleArn" in _said(_asked(region, topic)["Why is it failing?"])


def test_an_archive_keeps_what_a_rule_couldnt_deliver():
    target = Target("t1", "arn:aws:lambda:us-east-1:123456789012:function:etl")
    rule = Rule("placed", "shop", RULES + "shop/placed", pattern={"source": ["shop"]}, targets=[target])
    numbers = {rule.arn: RuleNumbers(matched=5, failed=5)}
    bare = _region(rules=[rule], buses=[Bus("shop")], rule_numbers=numbers)
    assert _asked(bare, rule)["Is anything lost?"].tone == "bad"
    archived = _region(rules=[rule], buses=[Bus("shop", archives=["shop-all"])], rule_numbers=numbers)
    assert "shop-all" in _said(_asked(archived, rule)["Is anything lost?"])


@pytest.mark.parametrize("numbers, question, headline", [
    (None, "Why aren't they read?", "Nothing reads it."),
    (QueueNumbers(sent=100, received=90, deleted=20), "Why is it falling behind?",
     "Its reader finishes fewer messages than arrive."),
])
def test_a_backlog_says_why_it_waits_and_that_nothing_is_lost_yet(numbers, question, headline):
    queue = _queue("jobs", visible=80)
    region = _region(queues=[queue], queue_numbers={queue.arn: numbers} if numbers else {})
    asked = _asked(region, queue)
    assert asked[question].headline == headline
    assert asked["Is anything lost?"].headline.startswith("Not yet")


def test_a_reader_or_rule_thats_off_says_how_to_turn_it_on():
    off = _queue("jobs", visible=3, consumers=[Consumer("arn:aws:lambda:us-east-1:1:function:etl", "u-1", "Disabled")])
    assert "--uuid u-1 --enabled" in _said(_asked(_region(queues=[off]), off)["Why aren't they read?"])
    nightly = Rule("nightly", "default", RULES + "nightly", "DISABLED", schedule="rate(1 day)", targets=[Target("t", SQS + "a")])
    asked = _asked(_region(rules=[nightly]), nightly)
    assert "aws events enable-rule" in _said(asked["Why does nothing arrive?"])
    assert "never happen" in asked["Is anything lost?"].headline


def _job(*states: str, **settings) -> JobFacts:
    """
    A job with a run a day, the newest first, in these states.
    """
    runs = [GlueRun(f"jr_{n}", "etl", state, started=NOW - timedelta(days=n), seconds=600, dpu_seconds=6000,
                    error="AnalysisException: Failed Line Number: 41; cannot resolve column `discount`"
                    if state == "FAILED" else "") for n, state in enumerate(states)]
    return JobFacts(GlueJob("etl", "glueetl"), "us-east-1", runs=runs, since=NOW - timedelta(days=7), until=NOW,
                    has_runs_read=True, **settings)


def test_a_failing_job_says_why_and_what_stays_out_of_date():
    trigger = GlueTrigger("nightly", "SCHEDULED", "ACTIVATED", schedule="cron(15 2 * * ? *)")
    facts = _job("FAILED", "FAILED", "SUCCEEDED", triggers=[trigger])
    why = job_answers.why_answer(facts)
    assert "discount" in why.headline and "line 41" in _said(why) and "same as when it last worked" in _said(why)
    serious = job_answers.serious_answer(facts, GLUE_PRICES, NOW)
    assert "It last worked 2d ago." in serious.headline
    assert "2 runs failed in a row" in _said(serious) and "every day at 02:15" in _said(serious)
    assert "Glue bills failed runs too" in _said(serious)


def test_a_job_that_never_worked_or_works_now():
    never = job_answers.serious_answer(_job("FAILED"), GLUE_PRICES, NOW)
    assert "none of the runs read worked" in never.headline and "No trigger in Glue" in _said(never)
    works = _job("SUCCEEDED", "FAILED")
    assert job_answers.why_answer(works) is None and job_answers.serious_answer(works, GLUE_PRICES, NOW) is None


def _service(running: int, *, stopped: int = 0, rollout: str = "COMPLETED", events: tuple[str, ...] = (),
             target_groups: int = 0) -> ServiceFacts:
    deployment = Deployment("d1", "PRIMARY", "web:2", 2, running, 0, 0, rollout, "tasks failed to start", NOW, NOW)
    service = EcsService("web", "prod", "arn:web", "ACTIVE", 2, running, 0, "FARGATE", "web:2",
                         deployments=[deployment], target_groups=target_groups,
                         events=[ServiceEvent(str(n), NOW, text) for n, text in enumerate(events)])
    tasks = [EcsTask(f"t{n}", f"arn:t{n}", "prod", "service:web", "web:2", "STOPPED", stopped=NOW,
                     stop_code="TaskFailedToStart", stop_reason="CannotPullContainerError: image web:2 not found")
             for n in range(stopped)]
    return ServiceFacts(service, "us-east-1", stopped=tasks)


def test_a_service_thats_down_says_why_and_who_notices():
    facts = _service(0, stopped=3, target_groups=1)
    why, serious = service_answers.why_answer(facts), service_answers.serious_answer(facts)
    assert why.headline.startswith("Couldn't pull the image.") and "All 3 tasks" in _said(why)
    assert "Its log" not in _said(why)
    assert serious.headline == "Yes: nothing is running." and "503" in _said(serious)


def test_a_service_short_of_tasks_still_works_in_part():
    facts = _service(1, events=("(service web) was unable to place a task because no container instance met all of its "
                                "requirements.",))
    assert "no room" in service_answers.why_answer(facts).headline
    assert service_answers.serious_answer(facts).headline == "Partly: 1 of 2 tasks still work."


def test_a_failed_deployment_leaves_the_version_before_running():
    facts = _service(2, rollout="FAILED")
    assert "ECS says: tasks failed to start." in _said(service_answers.why_answer(facts))
    assert service_answers.serious_answer(facts).tone == "warn"


@pytest.mark.parametrize("facts", [_service(2), _service(0, rollout="IN_PROGRESS")])
def test_a_service_thats_fine_or_rolling_out_is_asked_nothing(facts):
    assert service_answers.why_answer(facts) is None and service_answers.serious_answer(facts) is None


def _table(**settings) -> TableInfo:
    return TableInfo("orders", "ACTIVE", partition_key="pk",
                     indexes=[IndexInfo("by-day", "GSI", "day", read_capacity=5, write_capacity=5)], **settings)


def _usage(**numbers) -> TableMetrics:
    return TableMetrics("orders", 24, 300, **numbers)


def test_a_throttled_table_says_whether_it_was_its_capacity_or_a_hot_key():
    provisioned = _table(read_capacity=10, write_capacity=10)
    full = table_answers.why_answer(provisioned, _usage(write_throttles=9, peak_writes=9.5))
    assert "more writes than its capacity" in full.headline and "In its busiest 5 minutes" in _said(full)
    roomy = table_answers.why_answer(provisioned, _usage(read_throttles=9, peak_reads=1.0))
    assert roomy.headline.startswith("Probably one partition key") and "value_counts('orders', 'pk')" in _said(roomy)
    on_demand = table_answers.why_answer(_table(billing_mode="PAY_PER_REQUEST"), _usage(read_throttles=9))
    assert "on-demand" in _said(on_demand)


def test_a_throttled_index_answers_for_the_table():
    usage = _usage(indexes=[IndexMetrics("by-day", write_throttles=30)], write_throttles=1)
    why = table_answers.why_answer(_table(read_capacity=10, write_capacity=10), usage)
    assert why.headline == "The index by-day ran out of room, not the table."
    assert "UnprocessedItems" in _said(table_answers.serious_answer(usage))
    assert "UnprocessedItems" not in _said(table_answers.serious_answer(_usage(read_throttles=1)))


@pytest.mark.parametrize("metrics", [None, TableMetrics("orders", 24, 300)])
def test_a_table_that_wasnt_throttled_is_asked_nothing(metrics):
    assert table_answers.why_answer(_table(), metrics) is None and table_answers.serious_answer(metrics) is None


def _file(name: str, state: str, status: str = "", **settings) -> KBFile:
    return KBFile(f"s3://docs/{name}", "DS1", state, f"why {name}.", status, **settings)


def _kb(*files: KBFile) -> tuple[KnowledgeBaseInfo, FileInventory, str]:
    return KnowledgeBaseInfo("KB1", "docs"), FileInventory("KB1", "docs", list(files), {"DS1": "docs"}), "us-east-1"


FINE = _file("ok.md", "indexed", "INDEXED")


def test_missing_files_say_why_and_which_sync_adds_them():
    asked = _kb(FINE, _file("a.pdf", "failed", "FAILED", reason="encrypted"), _file("b.md", "new"), _file("c.md", "new"))
    missing = missing_answer(*asked)
    assert missing.headline == "3 of its 4 files aren't fully in the index." and missing.tone == "bad"
    assert "a.pdf: why a.pdf. Save it without a password." in missing.points
    assert "b.md, and 1 more like it: why b.md." in missing.points
    assert "A sync adds the new ones: aws bedrock-agent start-ingestion-job" in _said(missing)
    assert "Incomplete" in wrong_answer(*asked).headline


def test_files_that_changed_or_went_make_answers_wrong():
    asked = _kb(_file("old.md", "changed", "INDEXED"), _file("gone.md", "deleted", "INDEXED"))
    assert missing_answer(*asked) is None
    wrong = wrong_answer(*asked)
    assert wrong.tone == "bad" and "old copy of old.md" in _said(wrong) and "quote gone.md" in _said(wrong)


def test_a_knowledge_base_with_nothing_in_it_or_nothing_wrong():
    empty = _kb(_file("a.md", "new"))
    assert "Nothing is in the index" in missing_answer(*empty).headline
    assert "nothing to answer from" in wrong_answer(*empty).headline
    assert missing_answer(*_kb(FINE)) is None and wrong_answer(*_kb(FINE)) is None
