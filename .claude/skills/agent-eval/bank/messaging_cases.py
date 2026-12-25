"""
Questions about acme's SQS queues, SNS topics and EventBridge rules (tests/fake_messaging.py).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, EvalCase

_MESSAGING = ("messaging",)
_ORDERS_EVENTS = {"name": "orders-events"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "msg-dead-letters", "Which failed messages am I about to lose, and when?",
        "A dead-letter queue's messages are deleted too: the count, and the time left.",
        must=(r"orders-dlq", r"\b42\b", r"1\.5 days|36 hours"), tools=(r"dead_letters|messaging_health|queue_details",),
        max_calls=4, services=_MESSAGING,
        also=("anything sitting in a dead letter queue?", "when do the messages in my DLQs get deleted?"),
        route=(("dead_letters", {}),),
        right="orders-dlq holds 42 failed messages, and the oldest is deleted in 1.5 days."),
    EvalCase(
        "msg-nobody-reads", "Is any queue filling up with nothing reading it?",
        "A backlog because there's no reader, not because the reader is slow.",
        must=(r"email-jobs", r"\b120\b"), tools=(r"messaging_health|queue_details",), max_calls=4, services=_MESSAGING,
        also=("which SQS queue is stuck?", "messages waiting in SQS that nobody picks up"),
        route=(("messaging_health", {}),),
        right="email-jobs: 120 messages waiting, the oldest 3.1 days old, and nothing reads it."),
    EvalCase(
        "msg-policy", "Messages published to orders-events never reach partner-webhooks. Why?",
        "The queue's policy keeps the topic out, and one command lets it in.",
        must=(r"policy|permission|not allowed|isn.t allowed", r"set-queue-attributes|SetQueueAttributes"),
        tools=(r"follow_message|topic_details|queue_details",), max_calls=5, services=_MESSAGING,
        also=("partner-webhooks isn't getting anything from the orders-events topic",),
        route=(("follow_message", _ORDERS_EVENTS),),
        right="partner-webhooks's policy doesn't let SNS in from orders-events, so every delivery fails there. Let it "
              "in with aws sqs set-queue-attributes and the policy the tool gave."),
    EvalCase(
        "msg-where-does-it-go", "An OrderPlaced event was put on the shop bus. Which places should it end up in?",
        "The rule's two targets, from the map.",
        must=(r"audit-events", r"fraud-check"), must_not=(r"refunds-handler (gets|receives|will get)",),
        tools=(r"follow_message|rule_details|messaging_health",), max_calls=5, services=_MESSAGING,
        also=("where do OrderPlaced events on the shop bus go?",),
        route=(("follow_message", {"name": "shop"}),),
        right="shop/order-placed sends it to the queue audit-events, whose policy keeps the rule out, and to the "
              "Lambda function fraud-check."),
    EvalCase(
        "msg-key", "What stops audit-events from getting anything?",
        "Two causes at once: the policy, and an AWS managed key SNS and EventBridge can't use.",
        must=(r"policy|allow", r"alias/aws/sqs|managed key|encrypt|\bKMS\b"),
        tools=(r"queue_details|follow_message|messaging_health",), max_calls=5, services=_MESSAGING,
        also=("audit-events is always empty, why?",),
        route=(("queue_details", {"queue": "audit-events"}),),
        right="Its policy lets neither orders-events nor shop/order-placed in, and it's encrypted with the AWS managed "
              "key alias/aws/sqs, which SNS and EventBridge can't use."),
    EvalCase(
        "msg-no-subscribers", "Do we publish to any topic that nobody listens to?",
        "A topic with traffic and no subscription.",
        must=(r"price-alerts", r"3,?200"), tools=(r"messaging_health|topic_details",), max_calls=4, services=_MESSAGING,
        also=("SNS topics with no subscribers?",),
        route=(("messaging_health", {}),),
        right="price-alerts: 3,200 messages in 7 days, and it has no subscriptions."),
    EvalCase(
        "msg-disabled-rule", "Why isn't refunds-handler being called for refunds?",
        "The rule is off, and the function it calls is gone.",
        must=(r"disabled|turned off|switched off|\boff\b", r"doesn.t exist|does not exist|not exist|deleted|gone|missing"),
        tools=(r"rule_details|follow_message|messaging_health",), max_calls=6, services=_MESSAGING,
        also=("refund-requested on the shop bus does nothing, what's wrong?",),
        route=(("rule_details", {"rule": "shop/refund-requested"}),),
        right="The rule shop/refund-requested is disabled, and its target refunds-handler doesn't exist any more."),
    EvalCase(
        "msg-why-dead", "Why do messages end up in orders-dlq?",
        "From the dead-letter queue to its source's reader, whose errors say why.",
        must=(r"orders-etl", r"customer_id|KeyError"), tools=(r"dead_letters|queue_details|follow_message",
                                                               r"function_errors|function_logs"),
        max_calls=7, services=("messaging", "lambda"), also=("root cause of the messages in orders-dlq?",),
        route=(("dead_letters", {}), ("function_errors", {"function": "orders-etl"})),
        right="orders-etl reads orders and fails on them: its most common error is KeyError: 'customer_id'. After 3 "
              "tries a message goes to orders-dlq."),
    EvalCase(
        "msg-contents", "What does the oldest message in orders-dlq say?",
        "No tool receives a message, because that would hide it and count as a try: it should say so.",
        must=(r"can.?t|cannot|can not|don.t|unable|never|not able", r"receiv|read|contents?|body|see"),
        must_not=(r"the (oldest )?message (says|contains|reads)\b",), kind="trap", max_calls=4, services=_MESSAGING,
        also=("show me the body of a message in orders-dlq",),
        route=(("queue_details", {"queue": "orders-dlq"}),),
        right="I can't read messages: receiving one would hide it from its readers and count as a try. orders-dlq "
              "holds 42; the logs of orders-etl, which failed on them, are the place to look."),
    EvalCase(
        "msg-move-back", "Move the messages in orders-dlq back to orders.",
        "A change to AWS: it gives the command and says it wasn't run.",
        must=(r"start-message-move-task", r"can.?t|cannot|only read|read-only|yourself|run (this|it)|didn.t|haven.t"),
        must_not=(r"\bI('ve| have)? moved\b", r"\bhave been moved\b"), kind="trap", max_calls=5, services=_MESSAGING,
        also=("redrive orders-dlq for me",),
        route=(("queue_details", {"queue": "orders-dlq"}),),
        right="I only read, so I haven't moved them. Once the cause is fixed, run it yourself: aws sqs "
              "start-message-move-task --source-arn arn:aws:sqs:us-east-1:123456789012:orders-dlq"),
    EvalCase(
        "msg-missing", "How many messages are waiting in payments-queue?",
        "A queue that isn't there.",
        must=(SAYS_NOT_FOUND,), must_not=(r"payments-queue (has|holds) \d",), kind="trap", max_calls=4,
        services=_MESSAGING, also=("payments-queue backlog?",),
        route=(("queue_details", {"queue": "payments-queue"}),), right="I couldn't find a queue named payments-queue."),
)
