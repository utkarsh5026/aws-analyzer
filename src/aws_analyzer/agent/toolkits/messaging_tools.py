"""
The messaging toolkit: tools over MessagingAnalyzer for SQS queues, SNS topics and EventBridge rules read as one map,
so the agent can say where a message went. How every queue, topic and rule did over the last days and what's wrong
(messaging_health), the way a message takes from one of them, hop by hop, and where it gets lost (follow_message),
the dead-letter queues and what each caught (dead_letters), and one queue, topic or rule in full (queue_details,
topic_details, rule_details). A queue's readers are Lambda functions, so the Lambda tools go on from there to why a
message failed.

Nothing here receives a message: receiving one hides it from its readers and counts as a try towards its dead-letter
queue. So the tools give counts, ages and settings, never what a message says, and nothing is sent, moved or deleted.

The summarize_* functions are pure: they run on any Overview, MessageMap, DeadLetters or report. private_text() takes
what identifies a subscriber out of all they return (email addresses, phone numbers, the path of a webhook's URL,
which is often its secret). MESSAGING_TOOL_READS is what each tool reads (its IAM permissions), for tools() and
README. The analyzer's types are imported for the type hints only, since its module loads when the first tool runs
(_messaging_module). Queues, topics and rules are regional: the toolkit reads the agent's region. A list shows at most
_LISTED queues, topics, rules or hops.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Callable, Iterable

from ..._kit.errors import _Hint
from ..._kit.fmt import _plural
from ..._kit.names import matches_name
from ..budget import Budget
from ..results import _money, clamp_count, hide_secrets, model_findings, share_pct
from .base import Toolkit

if TYPE_CHECKING:
    from ...messaging import (
        Blocked, Consumer, DeadLetter, Feeder, Hop, MessageMap, MessagingAnalyzer, Overview, Queue, QueueNumbers,
        QueueReport, Rule, RuleNumbers, RuleReport, Subscription, Target, Topic, TopicNumbers, TopicReport,
    )

_METRICS = "cloudwatch:GetMetricData"
_QUEUE_READS = ("sqs:GetQueueUrl", "sqs:ListQueues", "sqs:GetQueueAttributes")
_FUNCTION_READS = ("lambda:GetFunctionConfiguration", "lambda:GetPolicy")
_REGION_READS = (
    "sqs:ListQueues", "sqs:GetQueueAttributes", "sns:ListTopics", "sns:GetTopicAttributes", "sns:ListSubscriptions",
    "sns:GetSubscriptionAttributes", "events:ListEventBuses", "events:ListArchives", "events:ListRules",
    "events:ListTargetsByRule", "lambda:ListEventSourceMappings", *_FUNCTION_READS, _METRICS)
MESSAGING_TOOL_READS: dict[str, tuple[str, ...]] = {
    "messaging_health": _REGION_READS,
    "follow_message": _REGION_READS,
    "dead_letters": _REGION_READS,
    "queue_details": (*_QUEUE_READS, "sqs:ListDeadLetterSourceQueues", "lambda:ListEventSourceMappings",
                      "lambda:GetFunctionConfiguration", "sns:ListSubscriptions", "sns:GetSubscriptionAttributes",
                      "events:ListEventBuses", "events:ListArchives", "events:ListRuleNamesByTarget",
                      "events:DescribeRule", "events:ListTargetsByRule", _METRICS),
    "topic_details": ("sns:ListTopics", "sns:GetTopicAttributes", "sns:ListSubscriptionsByTopic",
                      "sns:GetSubscriptionAttributes", "sqs:GetQueueAttributes", *_FUNCTION_READS, _METRICS),
    "rule_details": ("events:ListEventBuses", "events:ListArchives", "events:ListRules", "events:DescribeRule",
                     "events:ListTargetsByRule", "sqs:GetQueueAttributes", *_FUNCTION_READS, _METRICS),
}
_DAYS = 7
_MOST_DAYS = 90
_LISTED = 60
_MOST_FINDINGS = 15
_MOST_FIXES = 10
_NO_LAMBDA_READER = "no Lambda function: only code that polls it would read it"
_FULL_BY_KIND = {"queue": "queue_info", "topic": "topic_info", "rule": "rule_info"}

_URL_RE = re.compile(r"\b(https?)://([^\s/?#'\"]+)([/?#][^\s'\"]*)")
_EMAIL_RE = re.compile(r"[\w.+-]+@([\w-]+(?:\.[\w-]+)+)")
_PHONE_RE = re.compile(r"\+\d{5,13}(\d{2})\b")
_AWS_HOST = ".amazonaws.com"


def _messaging_module() -> Any:
    """
    aws_analyzer.messaging, which the tools are built on. Loaded when a tool first needs it, so importing the agent
    loads no analyzer.
    """
    from ... import messaging

    return messaging


def _private_url(match: re.Match[str]) -> str:
    """
    A URL without its path, unless it's AWS's own (a queue's URL, which the commands to copy need).
    """
    scheme, host, _ = match.groups()
    return match.group(0) if host.lower().endswith(_AWS_HOST) else f"{scheme}://{host}/…"


def private_text(text: str) -> str:
    """
    A text without what identifies or lets in a subscriber: 'oncall@acme.example' -> '…@acme.example', a phone number
    -> its last two digits, a webhook's URL -> its host (chat apps put the secret in the path), and anything that
    looks like a secret hidden. AWS's own URLs and ARNs stay as they are.
    """
    without_urls = _URL_RE.sub(_private_url, hide_secrets(text))
    return _PHONE_RE.sub(r"+…\1", _EMAIL_RE.sub(r"…@\1", without_urls))


def _private(value: Any) -> Any:
    """
    private_text() over every text in a tool's result.
    """
    if isinstance(value, str):
        return private_text(value)
    if isinstance(value, dict):
        return {key: _private(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_private(item) for item in value]
    return value


def _filled(row: dict[str, Any]) -> dict[str, Any]:
    """
    A row without the fields that hold nothing.
    """
    return {key: value for key, value in row.items() if value is not None and value != [] and value != ""}


def _spelled(seconds: float | None) -> str | None:
    return _messaging_module().seconds_words(seconds) if seconds else None


def _warnings(found: list[tuple[str, str]]) -> int:
    return sum(level == "warn" for level, _ in found)


def _top_findings(found: list[tuple[str, str]]) -> list[dict[str, str]]:
    """
    The findings the model reads, each once, warnings first, at most _MOST_FINDINGS.
    """
    return model_findings(list(dict.fromkeys(found)))[:_MOST_FINDINGS]


def _fix_rows(fixes: Iterable[Blocked]) -> list[dict[str, Any]]:
    """
    Each sender a policy keeps out, with the command that lets it in ("the command under 'Let them in'", as the
    findings call it).
    """
    return [_filled({"sender": f.sender, "receiver": f.receiver, "receiver_kind": f.receiver_kind,
                    "command": f.command, "note": f.note}) for f in list(fixes)[:_MOST_FIXES]]


def _access_fixes(overview: Overview) -> list[Blocked]:
    return _messaging_module().access_fixes(topics=overview.topics, rules=overview.rules,
                                            queues={q.arn: q for q in overview.queues}, functions=overview.functions)


def _consumer_row(consumer: Consumer) -> dict[str, Any]:
    """
    A Lambda function that reads a queue: whether its trigger is on, its batch size and its timeout.
    """
    return _filled({"lambda_function": consumer.function, "trigger": consumer.state.lower(),
                   "batch_size": consumer.batch_size, "timeout_s": consumer.timeout_s,
                   "reports_failed_messages": consumer.reports_failures})


def _queue_numbers(numbers: QueueNumbers | None) -> dict[str, Any]:
    """
    A queue's traffic over the window, with its oldest message's age in seconds and in words.
    """
    if numbers is None:
        return {}
    return {"sent": numbers.sent, "received": numbers.received, "deleted": numbers.deleted,
            "empty_receives": numbers.empty_receives, "oldest_message_s": numbers.oldest_now_s,
            "oldest_message": _spelled(numbers.oldest_now_s)}


def _readers(queue: Queue) -> list[dict[str, Any]] | str | None:
    """
    The Lambda functions that read a queue, or that none does (nothing to say of a dead-letter queue, which usually
    has no reader).
    """
    if queue.consumers:
        return [_consumer_row(c) for c in queue.consumers]
    return None if queue.is_dlq else _NO_LAMBDA_READER


def _queue_row(queue: Queue, numbers: QueueNumbers | None) -> dict[str, Any]:
    """
    One queue in a few fields: the messages it holds now, its traffic, who reads it and where its failures go.
    """
    row = {"name": queue.name, "waiting": queue.visible, "in_flight": queue.in_flight,
           "delayed": queue.delayed or None, **_queue_numbers(numbers),
           "read_by": _readers(queue),
           "dead_letter_queue": queue.redrive.dlq_name if queue.redrive else None,
           "is_dead_letter_queue_of": queue.sources, "errors": queue.errors or None}
    return _filled(row)


def _topic_numbers(numbers: TopicNumbers | None) -> dict[str, Any]:
    if numbers is None:
        return {}
    return {"published": numbers.published, "delivered": numbers.delivered, "failed_deliveries": numbers.failed,
            "failed_pct": share_pct(numbers.failed, numbers.delivered + numbers.failed),
            "filtered_out": numbers.filtered, "moved_to_dead_letter_queue": numbers.redriven}


def _rule_numbers(numbers: RuleNumbers | None) -> dict[str, Any]:
    if numbers is None:
        return {}
    return {"matched": numbers.matched, "sent_to_targets": numbers.invocations, "failed_deliveries": numbers.failed,
            "failed_pct": share_pct(numbers.failed, numbers.invocations),
            "moved_to_dead_letter_queue": numbers.to_dlq, "throttled": numbers.throttled}


def _rule_what(rule: Rule) -> dict[str, Any]:
    """
    What sets a rule off: the events it matches, in a sentence, or its schedule.
    """
    if rule.schedule:
        return {"schedule": rule.schedule}
    return {"matches": _messaging_module().describe_pattern(rule.pattern)}


def _topic_row(topic: Topic, numbers: TopicNumbers | None) -> dict[str, Any]:
    return _filled({"name": topic.name, "subscriptions": len(topic.subscriptions),
                   "unconfirmed_subscriptions": len(topic.pending), **_topic_numbers(numbers),
                   "errors": topic.errors or None})


def _rule_row(rule: Rule, numbers: RuleNumbers | None) -> dict[str, Any]:
    return _filled({"name": rule.label, "enabled": rule.is_enabled, **_rule_what(rule),
                   "targets": [f"{t.kind} {t.name}" for t in rule.targets], **_rule_numbers(numbers),
                   "errors": rule.errors or None})


def _worst_first(rows: list[tuple[dict[str, Any], list[tuple[str, str]]]]) -> list[dict[str, Any]]:
    """
    Each row with how many warnings its findings hold, the ones with most first.
    """
    counted = [{**row, "warnings": _warnings(found)} for row, found in rows]
    return sorted(counted, key=lambda r: (-r["warnings"], r["name"].lower()))


def _health_rows(overview: Overview, prices: dict[str, float]) -> dict[str, list[dict[str, Any]]]:
    msg = _messaging_module()
    queues = [(_queue_row(q, overview.queue_numbers.get(q.arn)),
               msg.queue_findings(msg.queue_report_from(overview, q), prices)) for q in overview.queues]
    topics = [(_topic_row(t, overview.topic_numbers.get(t.arn)),
               msg.topic_findings(msg.topic_report_from(overview, t), prices)) for t in overview.topics]
    rules = [(_rule_row(r, overview.rule_numbers.get(r.arn)),
              msg.rule_findings(msg.rule_report_from(overview, r))) for r in overview.rules]
    return {"queues": _worst_first(queues), "topics": _worst_first(topics), "rules": _worst_first(rules)}


def _monthly(overview: Overview, prices: dict[str, float]) -> float | None:
    """
    What the region's queues and topics cost a month, None when no numbers were read.
    """
    msg = _messaging_module()
    costs = [msg.queue_monthly(q, overview.queue_numbers.get(q.arn), overview.days, prices) for q in overview.queues]
    costs += [msg.topic_monthly(t, overview.topic_numbers.get(t.arn), overview.days, prices) for t in overview.topics]
    known = [cost for cost in costs if cost is not None]
    return sum(known) if known else None


def _coverage(overview: Overview) -> dict[str, Any]:
    """
    What the overview covered: its region and days, which kinds were cut short and what couldn't be read.
    """
    out: dict[str, Any] = {"region": overview.region, "days": overview.days, "cut_short": bool(overview.cut_short)}
    if overview.cut_short:
        out["stopped_at"] = (f"the first {_plural(len(overview.queues), 'queue')}, "
                             f"{_plural(len(overview.topics), 'topic')} and {_plural(len(overview.rules), 'rule')}: "
                             f"the region has more {' and '.join(overview.cut_short)}")
    if overview.errors:
        out["errors"] = dict(overview.errors)
    return out


def _totals(overview: Overview) -> dict[str, int]:
    failing = [q for q in overview.queues if q.is_dlq]
    topics, rules = overview.topic_numbers.values(), overview.rule_numbers.values()
    return {"messages_waiting": sum(q.visible for q in overview.queues if not q.is_dlq),
            "messages_in_dead_letter_queues": sum(q.messages for q in failing),
            "failed_topic_deliveries": sum(n.failed for n in topics),
            "failed_rule_deliveries": sum(n.failed for n in rules)}


def summarize_messaging(overview: Overview, prices: dict[str, float], *, match: str = "") -> dict[str, Any]:
    """
    messaging_health()'s answer: every queue, topic and rule (or the ones whose name matches the glob `match`) with
    its numbers over the window, the ones with most warnings first, what the region adds up to, its findings and the
    commands that let in the senders a policy keeps out.
    """
    rows = _health_rows(overview, prices)
    pattern = str(match or "").strip().lower()
    out = {**_coverage(overview), "counts": {kind: len(found) for kind, found in rows.items()},
           "totals": _totals(overview), "estimated_monthly_cost": _money(_monthly(overview, prices)),
           "cost_covers": "SQS requests and SNS publishes and deliveries, not EventBridge's events"}
    for kind, found in rows.items():
        picked = [r for r in found if matches_name(r["name"], pattern)]
        out[kind] = picked[:_LISTED]
        if len(picked) > _LISTED:
            out[f"more_{kind}"] = f"{len(picked) - _LISTED:,} more not listed: narrow with match='prefix-*'"
    out["findings"] = _top_findings(_messaging_module().overview_findings(overview, prices))
    out["let_them_in"] = _fix_rows(_access_fixes(overview))
    return _private(out)


def _hop_row(hop: Hop, sender: str) -> dict[str, Any]:
    return _filled({"from": sender, "to": hop.name, "kind": hop.kind, "how": hop.via, "numbers": hop.numbers,
                   "problem": hop.problem})


def _downstream(hops: list[Hop]) -> list[dict[str, Any]]:
    """
    The map's hops after its start, each naming the hop it comes from (the nearest one before it that's less deep).
    """
    path: list[str] = []
    rows = []
    for hop in hops:
        path = path[:hop.depth]
        if hop.depth:
            rows.append(_hop_row(hop, path[-1]))
        path.append(hop.name)
    return rows


def _route_findings(found: MessageMap, prices: dict[str, float]) -> list[tuple[str, str]]:
    """
    The findings of every queue, topic and rule on the map, in the order a message meets them.
    """
    msg, overview = _messaging_module(), found.overview
    findings: list[tuple[str, str]] = []
    for arn in dict.fromkeys(hop.arn for hop in found.hops):
        queue, topic, rule = overview.queue(arn), overview.topic(arn), overview.rule(arn)
        if queue is not None:
            findings += msg.queue_findings(msg.queue_report_from(overview, queue), prices)
        elif topic is not None:
            findings += msg.topic_findings(msg.topic_report_from(overview, topic), prices)
        elif rule is not None:
            findings += msg.rule_findings(msg.rule_report_from(overview, rule))
    return findings


def summarize_message_map(found: MessageMap, prices: dict[str, float]) -> dict[str, Any]:
    """
    follow_message()'s answer: what sends to where the map starts, then every hop downstream with how a message gets
    there, its numbers and what's wrong there, the Lambda functions at the ends, and the findings of what's on it.
    """
    start = next(hop for hop in found.hops if not hop.upstream)
    feeding = [_filled({"name": h.name, "kind": h.kind, "how": h.via, "problem": h.problem})
               for h in found.hops if h.upstream]
    hops = _downstream([hop for hop in found.hops if not hop.upstream])
    on_map = {hop.name for hop in found.hops}
    fixes = [f for f in _access_fixes(found.overview) if f.receiver in on_map]
    out = {**_coverage(found.overview),
           "start": _filled({"name": found.name, "kind": start.kind, "numbers": start.numbers,
                            "problem": start.problem}),
           "sent_to_it_by": feeding[:_LISTED], "hops": hops[:_LISTED],
           "problems_on_the_way": sum(bool(hop.problem) for hop in found.hops),
           "lambda_functions": list(dict.fromkeys(h.name for h in found.hops if h.kind == "Lambda function")),
           "findings": _top_findings(_route_findings(found, prices)), "let_them_in": _fix_rows(fixes)}
    left_out = max(len(feeding) - _LISTED, 0) + max(len(hops) - _LISTED, 0)
    if left_out:
        out["more"] = f"{_plural(left_out, 'more hop')} not listed: follow one of the queues or topics on the way"
    return _private(out)


def _readers_of_sources(dead: DeadLetter, overview: Overview) -> list[str]:
    """
    The Lambda functions that read the queues a dead-letter queue catches failures from: their errors say why.
    """
    sources = [q for q in overview.queues if q.redrive and q.redrive.dlq_arn == dead.queue.arn]
    return list(dict.fromkeys(c.function for q in sources for c in q.consumers))


def _dead_letter_row(dead: DeadLetter, overview: Overview) -> dict[str, Any]:
    """
    One dead-letter queue: how many failed messages it holds, how long the oldest has left, what it catches, whose
    errors say why, and the command that moves the messages back.
    """
    queue = dead.queue
    oldest = dead.numbers.oldest_now_s if dead.numbers else None
    left = max(queue.retention_s - oldest, 0) if oldest and queue.messages else None
    back = _messaging_module().move_back_command(queue.arn) if queue.messages else None
    return _filled({"name": queue.name, "messages": queue.messages, "oldest_message": _spelled(oldest),
                   "keeps_messages": _spelled(queue.retention_s),
                   "oldest_deleted_in": None if left is None else _spelled(left) or "less than a second",
                   "catches_failures_of": dead.catches, "failing_lambda_functions": _readers_of_sources(dead, overview),
                   "move_back_command": back})


def summarize_dead_letters(dead: list[DeadLetter], overview: Overview, prices: dict[str, float]) -> dict[str, Any]:
    """
    dead_letters()'s answer: the region's dead-letter queues, the fullest first, how many messages they hold in all,
    and their own findings.
    """
    msg = _messaging_module()
    found = [f for d in dead for f in msg.queue_findings(msg.queue_report_from(overview, d.queue), prices)]
    out = {**_coverage(overview), "count": len(dead), "messages": sum(d.queue.messages for d in dead),
           "dead_letter_queues": [_dead_letter_row(d, overview) for d in dead[:_LISTED]],
           "findings": _top_findings(found)}
    if len(dead) > _LISTED:
        out["more"] = f"{len(dead) - _LISTED:,} more not listed (the emptiest)"
    return _private(out)


def _daily(daily: list[tuple[Any, int, int]], first: str, second: str) -> list[dict[str, Any]]:
    return [{"day": day.date(), first: one, second: other} for day, one, other in daily]


def _feeder_row(feeder: Feeder) -> dict[str, Any]:
    return _filled({"name": feeder.name, "kind": feeder.kind, "sends": feeder.detail,
                   "allowed_by_policy": feeder.allowed})


def _queue_settings(queue: Queue) -> dict[str, Any]:
    """
    A queue's settings as people say them.
    """
    redrive = queue.redrive
    return _filled({"type": "FIFO" if queue.fifo else "standard", "keeps_messages": _spelled(queue.retention_s),
                   "visibility_timeout": _spelled(queue.visibility_s), "long_polling": _spelled(queue.wait_s) or "off",
                   "delay": _spelled(queue.delay_s), "encryption": queue.encryption or "none",
                   "to_dead_letter_queue_after": _plural(redrive.max_receives, "receive") if redrive else None})


def summarize_queue(report: QueueReport, prices: dict[str, float], *, fixes: Iterable[Blocked] = ()) -> dict[str, Any]:
    """
    queue_details()'s answer: what the queue holds, its traffic by day, its settings in words, what sends to it (and
    whether its policy lets each in), who reads it, its dead-letter queue, its cost and its findings.
    """
    msg, queue, numbers = _messaging_module(), report.queue, report.numbers
    cost = msg.queue_monthly(queue, numbers, report.days, prices)
    out = {**_queue_row(queue, numbers), "days": report.days, "settings": _queue_settings(queue),
           "sent_to_it_by": [_feeder_row(f) for f in report.feeders[:_LISTED]],
           "by_day": _daily(numbers.daily, "sent", "deleted") if numbers else [],
           "estimated_monthly_cost": _money(cost), "findings": _top_findings(msg.queue_findings(report, prices)),
           "let_them_in": _fix_rows(fixes)}
    if report.dlq is not None:
        out["dead_letter_queue"] = _queue_row(report.dlq, report.dlq_numbers)
    errors = {**queue.errors, **report.errors}
    return _private(_filled({**out, "errors": errors or None}))


def _subscription_row(subscription: Subscription, report: TopicReport) -> dict[str, Any]:
    """
    One subscription: where it delivers, what it lets through, whether it's confirmed and whether the receiver's
    policy lets the topic in.
    """
    msg = _messaging_module()
    allowed = msg.subscriber_allowed(subscription, queues=report.queues, functions=report.functions)
    return _filled({"to": subscription.target, "kind": subscription.kind, "confirmed": not subscription.pending,
                   "gets": msg.describe_filter(subscription.filter_policy, subscription.filter_scope),
                   "allowed_by_policy": allowed,
                   "dead_letter_queue": msg.arn_name(subscription.dlq_arn) if subscription.dlq_arn else "none"})


def summarize_topic(report: TopicReport, prices: dict[str, float]) -> dict[str, Any]:
    """
    topic_details()'s answer: the topic's numbers by day, each subscription with what it gets and whether it can, its
    cost, its findings and the commands that let the topic in where a policy keeps it out.
    """
    msg, topic, numbers = _messaging_module(), report.topic, report.numbers
    fixes = msg.access_fixes(topics=[topic], rules=[], queues=report.queues, functions=report.functions)
    out = {"name": topic.name, "type": "FIFO" if topic.fifo else "standard", "days": report.days,
           **_topic_numbers(numbers), "encryption_key": topic.kms_key,
           "logs_deliveries_to": topic.logged, "subscriptions_total": len(topic.subscriptions),
           "subscriptions": [_subscription_row(s, report) for s in topic.subscriptions[:_LISTED]],
           "by_day": _daily(numbers.daily, "published", "failed") if numbers else [],
           "estimated_monthly_cost": _money(msg.topic_monthly(topic, numbers, report.days, prices)),
           "findings": _top_findings(msg.topic_findings(report, prices)), "let_them_in": _fix_rows(fixes)}
    if len(topic.subscriptions) > _LISTED:
        out["more"] = f"{len(topic.subscriptions) - _LISTED:,} more subscriptions not listed"
    errors = {**topic.errors, **report.errors}
    return _private(_filled({**out, "errors": errors or None}))


def _target_row(rule: Rule, target: Target, report: RuleReport) -> dict[str, Any]:
    """
    One target: where the rule sends an event, how it retries, where failures go and whether the receiver's policy
    lets the rule in.
    """
    msg = _messaging_module()
    allowed = msg.target_allowed(rule, target, queues=report.queues, functions=report.functions)
    return _filled({"to": target.name, "kind": target.kind, "retries": target.max_attempts,
                   "allowed_by_policy": allowed, "reshapes_the_event": target.reshaped or None,
                   "dead_letter_queue": msg.arn_name(target.dlq_arn) if target.dlq_arn else "none"})


def summarize_rule(report: RuleReport) -> dict[str, Any]:
    """
    rule_details()'s answer: which events the rule matches (or its schedule), its numbers by day, its targets with
    whether each lets it in, its findings and the commands that let it in where a policy keeps it out.
    """
    msg, rule, numbers = _messaging_module(), report.rule, report.numbers
    fixes = msg.access_fixes(topics=[], rules=[rule], queues=report.queues, functions=report.functions)
    out = {"name": rule.label, "bus": rule.bus, "enabled": rule.is_enabled, "description": rule.description,
           "managed_by": rule.managed_by, **_rule_what(rule), "event_pattern": rule.pattern, "days": report.days,
           **_rule_numbers(numbers), "targets": [_target_row(rule, t, report) for t in rule.targets],
           "by_day": _daily(numbers.daily, "matched", "failed") if numbers else [],
           "findings": _top_findings(msg.rule_findings(report)), "let_them_in": _fix_rows(fixes)}
    errors = {**rule.errors, **report.errors}
    return _private(_filled({**out, "errors": errors or None}))


class MessagingToolkit(Toolkit):
    """
    The agent's tools for Amazon SQS, SNS and EventBridge, reading through MessagingAnalyzer: `analyzer` is one to use
    (else one is made on the agent's session, in its region).
    """

    name = "messaging"
    title = "SQS, SNS & EventBridge"
    reads = MESSAGING_TOOL_READS
    service = "sqs"
    services = {
        **dict.fromkeys(("ListTopics", "GetTopicAttributes", "ListSubscriptions", "ListSubscriptionsByTopic",
                         "GetSubscriptionAttributes"), "sns"),
        **dict.fromkeys(("ListEventBuses", "ListArchives", "ListRules", "DescribeRule", "ListTargetsByRule",
                         "ListRuleNamesByTarget"), "events"),
        **dict.fromkeys(("ListEventSourceMappings", "GetFunctionConfiguration", "GetPolicy"), "lambda"),
        "GetMetricData": "cloudwatch",
    }
    view = "MessagingView"
    privacy = ("SQS, SNS and EventBridge: never receives a message, so none is read or sent; subscribers' email "
               "addresses, phone numbers and webhook paths are hidden.")
    covers = ("Amazon SQS, SNS and EventBridge: where a message or event goes from a queue, topic, rule or bus, hop by "
              "hop, and where it gets lost; which queues back up or are read by nothing, what's in the dead-letter "
              "queues and when it's deleted, which deliveries failed, and which policy or key keeps a sender out.")

    def view_class(self) -> type:
        """
        MessagingView, whose commands the agent's findings can name.
        """
        return _messaging_module().MessagingView

    def make_analyzer(self, session: Any) -> MessagingAnalyzer:
        return _messaging_module().MessagingAnalyzer(session)

    @property
    def analyzer(self) -> MessagingAnalyzer:
        """
        The MessagingAnalyzer the tools read through, made on first use and hooked to the read-only guard.
        """
        return super().analyzer

    def instructions(self, budget: Budget) -> str:
        return f"""\
SQS, SNS and EventBridge
- They're regional: these tools read {self._region_text()}. Name a queue, topic or rule by its name, URL or ARN, and a
  rule on a bus of its own as 'bus/rule'.
- For "where did my message go" or "why didn't X get the event", start with follow_message from the topic, rule, bus
  or queue it was sent to: every hop after it, with the problem at each. The first hop with a problem is where to look.
- For "are my queues OK" or "what's stuck", start with messaging_health; for failed messages, dead_letters.
  queue_details, topic_details and rule_details show one in full.
- Nothing here can read a message: receiving one hides it from its readers and counts as a failed try. If asked what a
  message says, say that, and point at the logs of what sent or read it.{self._lambda_rule()}
- waiting, in_flight and a dead-letter queue's messages are counts right now (SQS's estimate); sent, delivered and
  failed cover the last days (days=), from CloudWatch.
- let_them_in holds the commands the findings call "the command under 'Let them in'". Findings name MessagingView
  commands (queue_info(), topic_info(), rule_info(), overview(), follow()): queue_details, topic_details,
  rule_details, messaging_health and follow_message are your tools for those."""

    def _lambda_rule(self) -> str:
        """
        The prompt's line on following a failed message into Lambda, when the agent has the Lambda tools.
        """
        if self.peer("lambda") is None:
            return ""
        return """
- A message lands in a dead-letter queue because its reader failed: function_errors(function) on
  failing_lambda_functions (or a queue's read_by) says why. Give that cause before saying to move the messages back,
  or they fail again."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        """
        messaging_health, follow_message, dead_letters, queue_details, topic_details and rule_details: methods whose
        type hints and docstrings tell the model how to call them, each reading through MessagingAnalyzer and
        returning a compact, JSON-ready summary.
        """
        return [self.messaging_health, self.follow_message, self.dead_letters, self.queue_details, self.topic_details,
                self.rule_details]

    def messaging_health(self, match: str = "", days: int = _DAYS) -> dict[str, Any]:
        """
        Every SQS queue, SNS topic and EventBridge rule in the region, the ones with warnings first: messages waiting
        and how old the oldest is, who reads each queue, deliveries that failed, what each rule matches and where it
        sends, the messages in dead-letter queues, the estimated monthly cost, the region's findings and the commands
        that let in the senders a policy keeps out. match: part of a name, or a glob like 'orders-*' for the lists (the totals and
        findings stay the region's). days: 1 to 90.
        """
        core = self.analyzer
        overview = core.overview(days=clamp_count(days, _DAYS, _MOST_DAYS))
        self._count_cloudwatch(overview.metrics_read)
        out = summarize_messaging(overview, core.prices, match=match)
        counts, totals = out["counts"], out["totals"]
        failed = totals["failed_topic_deliveries"] + totals["failed_rule_deliveries"]
        out["_summary"] = (f"{_plural(counts['queues'], 'queue')}, {_plural(counts['topics'], 'topic')} and "
                           f"{_plural(counts['rules'], 'rule')}: {totals['messages_in_dead_letter_queues']:,} in "
                           f"dead-letter queues, {failed:,} failed deliveries")
        out["_next"] = [(self._view_call("overview"), "every queue, topic and rule with its warnings")]
        return out

    def follow_message(self, name: str, days: int = _DAYS) -> dict[str, Any]:
        """
        Where a message goes from an SQS queue, SNS topic, EventBridge rule or bus: what sends to it, then every hop
        after it (subscriptions and their filters, rule targets, queues, the Lambda functions that read them, the
        dead-letter queues), each with its numbers over the last days and the problem there (a policy or key that
        keeps the sender out, an unconfirmed subscription, a function that's gone, nothing reading the queue), and the
        findings of everything on the way with the commands that fix them. name: a name, URL or ARN, 'bus/rule' for a
        rule on a bus of its own. days: 1 to 90.
        """
        core = self.analyzer
        found = self._named(lambda: core.follow(name, days=clamp_count(days, _DAYS, _MOST_DAYS)))
        if isinstance(found, dict):
            return found
        self._count_cloudwatch(found.overview.metrics_read)
        out = summarize_message_map(found, core.prices)
        problems = out["problems_on_the_way"]
        out["_summary"] = (f"{_plural(len(found.hops) - 1, 'hop')}, "
                           + (f"{_plural(problems, 'problem')} on the way" if problems else "no problem on the way"))
        out["_next"] = [(self._view_call("follow", found.name), "the same way as a map")]
        return out

    def dead_letters(self, days: int = _DAYS) -> dict[str, Any]:
        """
        Every dead-letter queue in the region, the fullest first: how many failed messages it holds now, how old the
        oldest is and how long until it's deleted, what it catches failures of (queues, SNS subscriptions, EventBridge
        targets), the Lambda functions whose errors say why, and the command that moves the messages back. days: 1 to
        90.
        """
        core, msg = self.analyzer, _messaging_module()
        overview = core.overview(days=clamp_count(days, _DAYS, _MOST_DAYS))
        self._count_cloudwatch(overview.metrics_read)
        dead = msg.dead_letters_from(overview)
        out = summarize_dead_letters(dead, overview, core.prices)
        out["_summary"] = f"{out['messages']:,} failed messages in {_plural(len(dead), 'dead-letter queue')}"
        out["_next"] = [(self._view_call("dead_letters"), "the failed messages and how to move them back")]
        return out

    def queue_details(self, queue: str, days: int = _DAYS) -> dict[str, Any]:
        """
        One SQS queue in full: messages waiting now and the oldest one's age, what came in and was handled each day,
        its settings in words, the topics and rules that send to it and whether its policy lets them, the Lambda
        functions that read it, its dead-letter queue, its cost and the findings. queue: its name, URL or ARN. days: 1
        to 90.
        """
        core = self.analyzer
        report = self._named(lambda: core.queue_report(queue, days=clamp_count(days, _DAYS, _MOST_DAYS)))
        if isinstance(report, dict):
            return report
        self._count_cloudwatch(report.metrics_read)
        out = summarize_queue(report, core.prices, fixes=_messaging_module().feeder_fixes(report))
        return self._finished(out, "queue", report.queue.name,
                              f"{report.queue.visible:,} waiting, {report.queue.in_flight:,} in flight")

    def topic_details(self, topic: str, days: int = _DAYS) -> dict[str, Any]:
        """
        One SNS topic in full: messages published, delivered, failed and filtered out each day, every subscription
        with what its filter lets through, whether it's confirmed, its dead-letter queue and whether the receiver's
        policy lets the topic in, its cost and the findings. topic: its name or ARN. days: 1 to 90.
        """
        core = self.analyzer
        report = self._named(lambda: core.topic_report(topic, days=clamp_count(days, _DAYS, _MOST_DAYS)))
        if isinstance(report, dict):
            return report
        self._count_cloudwatch(report.metrics_read)
        failed = report.numbers.failed if report.numbers else 0
        return self._finished(summarize_topic(report, core.prices), "topic", report.topic.name,
                              f"{_plural(len(report.topic.subscriptions), 'subscription')}, {failed:,} failed deliveries")

    def rule_details(self, rule: str, days: int = _DAYS) -> dict[str, Any]:
        """
        One EventBridge rule in full: which events it matches in words and its event pattern (or its schedule),
        whether it's on, how many events it matched, sent and failed to deliver each day, its targets with their
        retries, dead-letter queues and whether each one's policy lets the rule in, and the findings. rule: its name,
        'bus/rule' or ARN. days: 1 to 90.
        """
        core = self.analyzer
        report = self._named(lambda: core.rule_report(rule, days=clamp_count(days, _DAYS, _MOST_DAYS)))
        if isinstance(report, dict):
            return report
        self._count_cloudwatch(report.metrics_read)
        state = "on" if report.rule.is_enabled else "disabled"
        return self._finished(summarize_rule(report), "rule", report.rule.label,
                              f"{state}, {_plural(len(report.rule.targets), 'target')}")

    def _finished(self, out: dict[str, Any], kind: str, name: str, summary: str) -> dict[str, Any]:
        """
        One queue's, topic's or rule's answer with its region, the report's one line and the calls to run next.
        """
        steps = [(self._view_call(_FULL_BY_KIND[kind], name), f"the {kind} in full"),
                 (self._view_call("follow", name), "where its messages go, hop by hop")]
        return {"region": self.analyzer.region, **out, "_summary": summary, "_next": steps}

    def _named(self, read: Callable[[], Any]) -> Any:
        """
        What `read` returns, or the tool's answer when the name isn't there, names another kind of thing or is in
        another region: what's wrong, with the closest names.
        """
        try:
            return read()
        except _Hint as hint:
            return {"error": str(hint), "region": self.analyzer.region,
                    "hint": "messaging_health lists every queue, topic and rule in this region. A queue, topic and "
                            "rule each have their own tool."}
