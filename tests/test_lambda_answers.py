"""
What Nim answers beside a function's verdict (lambda_functions/analysis/answers.py), pure: why it fails, from its
causes, and whether that's serious, from what calls it and what happened to the failed events.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from aws_analyzer.lambda_functions.analysis.answers import callers_answer, fates_answer, why_answer
from aws_analyzer.lambda_functions.analysis.causes import cause_cases
from aws_analyzer.lambda_functions.analysis.fates import event_fates
from aws_analyzer.lambda_functions.models import (
    AsyncConfig, AsyncCounts, ErrorGroup, ErrorReport, Function, FunctionDetail, FunctionMetrics, QueueState, Trigger,
)

UNTIL = datetime(2026, 12, 20, 12, tzinfo=timezone.utc)
SINCE = UNTIL - timedelta(days=7)
QUEUE_ARN = "arn:aws:sqs:us-east-1:123456789012:orders"
FN = Function("etl", arn="arn:aws:lambda:us-east-1:123456789012:function:etl", region="us-east-1", timeout=30)
BUCKET = Trigger("S3 bucket", "acme-uploads", via="resource policy")
API = Trigger("API Gateway", "shop-api", via="resource policy")
QUEUE = Trigger("SQS queue", "orders", arn=QUEUE_ARN)
STREAM = Trigger("Kinesis stream", "clicks")
TRACE = 'KeyError: \'id\'\n  File "/var/task/etl.py", line 23, in handler'


def _detail(*triggers: Trigger, **sections) -> FunctionDetail:
    sections.setdefault("async_config", AsyncConfig())
    return FunctionDetail(FN, triggers=list(triggers), **sections)


def _group(kind: str, count: int, last: datetime, example: str = "") -> ErrorGroup:
    return ErrorGroup(kind, kind, count, SINCE, last, example or kind)


def _report(*groups: ErrorGroup, **fields) -> ErrorReport:
    found = sum(group.count for group in groups)
    return ErrorReport(FN, "/aws/lambda/etl", SINCE, UNTIL, groups=list(groups), errors_found=found, **fields)


def _why(report: ErrorReport):
    return why_answer(report, cause_cases(report))


def test_an_event_nothing_keeps_is_lost_and_the_answer_gives_the_command():
    answer = callers_answer(_detail(BUCKET))
    assert answer.tone == "bad" and "lost for good" in answer.headline
    assert "tries it 3 times" in answer.points[0] and "stays in the bucket" in answer.points[0]
    assert "aws lambda put-function-event-invoke-config" in answer.points[1]


@pytest.mark.parametrize("detail", [
    _detail(BUCKET, async_config=AsyncConfig(retries=0, on_failure="arn:aws:sqs:us-east-1:1:failed")),
    FunctionDetail(Function("etl", dead_letter="arn:aws:sqs:us-east-1:1:failed"), triggers=[BUCKET]),
])
def test_an_event_something_keeps_is_not_lost(detail):
    answer = callers_answer(detail)
    assert answer.headline.startswith("Nothing is lost") and "sends it to failed" in answer.points[0]


def test_settings_that_couldnt_be_read_are_not_taken_for_nothing_keeping_it():
    answer = callers_answer(_detail(BUCKET, async_config=None))
    assert "may be lost" in answer.headline and "couldn't be read" in answer.points[0]


def test_a_queue_answers_by_its_dead_letter_queue():
    kept = QueueState("orders", QUEUE_ARN, dead_letter_arn=f"{QUEUE_ARN}-dlq", max_receives=5)
    answer = callers_answer(_detail(QUEUE, queues={QUEUE_ARN: kept}))
    assert "After 5 reads it moves to orders-dlq" in answer.points[0] and answer.tone == "warn"

    answer = callers_answer(_detail(QUEUE, queues={QUEUE_ARN: QueueState("orders", QUEUE_ARN)}))
    assert answer.tone == "bad" and "deletes it after 4 days" in answer.points[0]


def test_the_worst_caller_answers_and_the_others_follow():
    answer = callers_answer(_detail(API, STREAM, BUCKET, errors={"triggers": "AccessDenied"}))
    assert answer.tone == "bad" and "lost for good" in answer.headline
    said = " ".join(answer.points)
    assert "shop-api waits for the answer" in said and "clicks in order" in said
    assert "Not everything that calls it could be read" in answer.points[-1]


def test_with_no_known_caller_there_is_no_answer():
    assert callers_answer(_detail()) is None
    assert callers_answer(_detail(QUEUE)) is None
    assert callers_answer(_detail(Trigger("Kinesis stream", "clicks", state="Disabled"))) is None


def test_what_happened_to_the_events_says_whether_it_was_serious():
    lost = event_fates(FN, [BUCKET], async_config=AsyncConfig(), counts=AsyncCounts(received=9, dropped=4))
    answer = fates_answer(FN, lost)
    assert answer.headline == "Yes: some events are lost for good." and "4 events" in answer.points[0]
    assert answer.points[1].startswith("Keep the next ones in a queue")

    failed = AsyncConfig(on_failure="arn:aws:sqs:us-east-1:1:failed")
    kept = event_fates(FN, [BUCKET], async_config=failed, counts=AsyncCounts(received=9, dropped=4))
    answer = fates_answer(FN, kept)
    assert answer.headline.startswith("Nothing is lost") and "Once it's fixed" in answer.points[1]

    none_lost = event_fates(FN, [BUCKET], async_config=AsyncConfig(), counts=AsyncCounts(received=9))
    assert fates_answer(FN, none_lost).tone == "ok"
    assert fates_answer(FN, event_fates(FN, [API])) is None and fates_answer(FN, []) is None


def test_why_names_the_cause_its_share_its_line_and_the_fix():
    answer = _why(_report(_group("KeyError", 9, UNTIL, TRACE), _group("Timeout", 3, UNTIL)))
    assert answer.tone == "bad" and "a key the data didn't have" in answer.headline
    assert answer.points[0].startswith("9 of the 12 errors in its logs say so")
    assert answer.points[1] == "It fails at line 23 of etl.py, in handler."
    assert "1 other cause: errors('etl')" in answer.points[-1]


def test_why_says_when_it_stopped_when_nothing_failed_and_when_the_logs_dont_say():
    stopped = _why(_report(_group("KeyError", 1, SINCE + timedelta(hours=1))))
    assert stopped.headline.startswith("It has stopped.") and stopped.tone == "ok"
    assert stopped.points[0].startswith("The one error")

    assert _why(_report()).headline == "Nothing failed in the last 7 days."
    metrics = FunctionMetrics("etl", 7, invocations=50, errors=6)
    silent = _why(_report(metrics=metrics))
    assert silent.headline == "Its logs don't say why." and "6 failed calls" in silent.points[0]
